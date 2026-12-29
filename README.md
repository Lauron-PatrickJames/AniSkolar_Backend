# AniSkolar Backend

Backend API for AniSkolar, the DLSU-D scholarship portal. Built with
Express 5 and MongoDB (Mongoose 9), deployed on Render
(`aniskolar-api.onrender.com`, see `render.yaml`).

## What it does

- **Applications:** students apply for scholarships with their documents;
  offices review, approve, reject or ask for revisions. Every status change
  is kept in the application's history.
- **Approval chain:** the AdSO's own scholarships go Associate → Head →
  Director (`utils/approvalChain.js`). Scholars the AdSO adds by hand enter
  the chain at the adder's role.
- **Scholarships without an application:** members-only offices (SDO, ROTC,
  Vicissitude, Heraldo Filipino) and the Academic Scholarship (from the
  Registrar's list) add their scholars directly, one at a time or by
  uploading a list (up to 500 rows).
- **Renewals:** scholars renew each term; a scholarship that isn't renewed
  ends (`endReason: 'Not Renewed'`), and with it renewals and duty hours.
- **Duty hours (SFAG):** scholars log duties in the office the AdSO assigns;
  that office's head confirms or flags them, and unconfirmed duties are
  removed after 48 hours unless the head is on leave (`utils/dutyExpiry.js`).
  Credited events, attendance sheets and the head's evaluation are here too.
- **Messages:** student ↔ office conversations with attachments, unsend
  within 24 hours, and automatic welcome, away and FAQ replies
  (`utils/autoReplies.js`).
- **Announcements:** published in AniSkolar, emailed to students and
  cross-posted to the AdSO Facebook Page (see below).
- **Emails:** Azure Communication Services, sent through an outbox with rate
  limits (`utils/outbox.js`); reminders and summaries on the Automation page.
- **Reports:** Excel exports, statistics, the FSE report, and ZIPs of
  application documents.
- **Trash:** deleted records can be restored for 30 days (`utils/trash.js`).

## Auth

- Clerk signs everyone in: students with Microsoft SSO (school email),
  staff with Clerk accounts. The backend checks the Clerk session with
  `@clerk/express`.
- Students are stored in MongoDB and linked by `clerkId`.
- Students must agree to the Data Privacy Act notice first; the version and
  date are saved in `Student.privacyConsents` (`data/privacyNotice.js`).
- Staff are set up in Clerk public metadata (see "Offices and roles").
- Mutating requests from browsers must come from `FRONTEND_ORIGINS`, and
  `/api` is rate limited (`middleware/rateLimit.js`).

## API routes

Mounted in `server.js`:

| Route | What it's for |
|---|---|
| `GET /`, `/api/health` | Health checks (Render pings `/`) |
| `/api/students` | Student profile, held scholarships; the AdSO's student list |
| `/api/applications` | Applying, reviewing, approval chain, direct awards, exports, documents |
| `/api/application-drafts` | Saved-for-later application drafts |
| `/api/scholarships` | Scholarship details and status (reading is public; editing is per office) |
| `/api/renewals` | Renewal periods, scholars' renewals and the office's decisions |
| `/api/duty-hours` | Scholars' duty logs, offices and slots, events and attendance, head confirmations |
| `/api/office` | Office heads: their scholars' duties, evaluations, leave |
| `/api/messages` | Conversations, attachments, automatic replies |
| `/api/reply-templates` | Saved quick replies for staff |
| `/api/announcements`, `/api/admin/announcements` | Announcements (public feed at `/api/announcements/feed`; managing is AdSO-only) |
| `/api/automation` | Scheduled reminders and summaries |
| `/api/fse` | FSE report |
| `/api/documents` | ZIP downloads of application documents |
| `/api/trash` | Deleted records and restoring them |

## Requirements

- Node.js 24 (`engines` in `package.json`)
- npm
- MongoDB Atlas (or a local MongoDB)
- A Clerk project
- Optional: Azure Storage account (files), Azure Communication Services
  (email), Sentry, a Facebook Page

## Setup

```bash
cd AniSkolar_Backend
npm install
```

Copy `.env.example` to `.env` (never commit it) and fill in the settings.
`.env.example` explains each one.

| Setting | Needed | What it's for |
|---|---|---|
| `MONGODB_URI` | Yes | MongoDB connection string |
| `MONGODB_DB` | No | Another database on the same cluster (e.g. for testing) |
| `PORT` | No | Default `5000` |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Yes | Clerk keys |
| `FRONTEND_ORIGINS` | Yes | Allowed frontend origins, comma-separated (e.g. `http://localhost:3000`) |
| `APP_URL` | No | Frontend address used in email links |
| `AZURE_STORAGE_CONNECTION_STRING`, `AZURE_STORAGE_CONTAINER` | Production | File storage (see "File storage") |
| `ACS_EMAIL_CONNECTION_STRING`, `ACS_EMAIL_SENDER` | No | Email; leave empty to turn emails off |
| `EMAIL_REPLY_TO`, `EMAIL_SIGNATURE` | No | Where replies go; signature under emails (lines separated by `\|`) |
| `ADSO_NOTIFY_EMAIL` | No | Where the AdSO is emailed about new student messages |
| `ANNOUNCEMENT_EMAIL_BATCHES_PER_MINUTE`, `EMAIL_SENDS_PER_MINUTE` | No | Email rate limits |
| `FB_PAGE_ID`, `FB_PAGE_ACCESS_TOKEN`, `FB_GRAPH_VERSION` | No | Facebook cross-posting (see below) |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT` | No | Error reporting; leave empty locally |
| `SFAG_OPEN_ALL_YEAR` | No | Demos and testing only: open the SFAG outside June and July. Leave empty in production |

## File storage

Uploaded documents, attendance sheets, message attachments and announcement
images go to **Azure Blob Storage** when `AZURE_STORAGE_CONNECTION_STRING`
is set, in a private container (`AZURE_STORAGE_CONTAINER`, default
`aniskolar-files`, created on first use). Production uses Azure.

Without it (local development) files are stored in MongoDB GridFS instead.
Either way, files are only served through the API's access checks
(`utils/gridfs.js`): a student gets only their own files, staff only files
their office handles. Reads try Azure first, then GridFS.

Moving existing files from MongoDB to Azure (same ids, so nothing else changes):

```bash
node scripts/move-files-to-azure.js                       # dry run
node scripts/move-files-to-azure.js --apply               # copy and verify
node scripts/move-files-to-azure.js --apply --delete-from-mongodb   # then free MongoDB
```

## Run

```bash
npm run dev      # restarts by itself when a file changes (use this while developing)
npm start        # plain node server.js, as on Render
```

Backend default URL:

```text
http://localhost:5000
```

## Tests

```bash
npm test         # node --test test/
```

About 250 tests in `test/`. They mock Mongoose and Clerk
(`test/helpers.js`), so they need no database or network.

## Project Structure

```text
AniSkolar_Backend/
├── data/          # scholarships, offices, programs, requirements, office forms
├── middleware/    # auth (students, admins, office heads), uploads, rate limits
├── models/        # Mongoose models
├── routes/        # API routes (see "API routes")
├── scripts/       # one-off maintenance scripts (file move, name fixes, demo seed)
├── services/      # Facebook Graph API
├── test/          # node --test
├── utils/         # approval chain, renewals, duty hours, emails, storage, …
├── instrument.js  # Sentry setup (loaded first)
├── render.yaml    # Render Blueprint
└── server.js
```

## Offices and roles

Each scholarship in `data/scholarships.js` belongs to an office, listed in
`data/offices.js`:

- the **AdSO** (Admissions and Scholarship Office), stored as `LSO` (its code
  before the rename);
- partner offices: **POLCA** and the **Alumni Office**;
- members-only offices: **SDO**, **ROTC**, **Vicissitude**, **Heraldo
  Filipino**;
- student governments: the **USG** and the college student governments.

Every staff account needs `role` and `office` in its Clerk public metadata.
An admin without an office, or with an unknown one, is refused (403).

| Clerk public metadata | Sees |
|---|---|
| `{ "role": "admin", "office": "ADSO" }` | The AdSO: its own scholarships, plus every other office's approved scholars (read-only) |
| `{ "role": "admin", "office": "ADSO", "adsoRole": "associate" }` | The same, at a step of the approval chain: `associate`, `head` or `director` |
| `{ "role": "admin", "office": "POLCA" }` (or `SDO`, `USG`, …) | Only that office's scholarships and applications |

When a POLCA or Alumni admin **approves** an application, it's sent to the
AdSO automatically. Applications the office hasn't approved stay with the
office. The office's decision stands, but the AdSO can override it; the
dashboard labels overrides, and once the AdSO overrides, the office can no
longer change that application's status or note.

**Office heads** (heads of the offices where SFAG scholars render duty) need
no metadata: the AdSO lists each duty office and its head's email in Duty
hours → Offices, and that account gets the office head portal
(`middleware/requireOfficeHead.js`).

After deploying to an old database, tag existing applications with their
office once:

```bash
node backfillApplicationOffice.js --dry-run
node backfillApplicationOffice.js
```

## Facebook Page integration (announcements)

AniSkolar is the source of truth for announcements; it pushes them to the AdSO Facebook Page and never reads posts back.

- **Create:** an announcement published with **Also post to Facebook** on (the default) is posted to the Page. A text-only post uses `POST /{page-id}/feed`. A post with one image uses `POST /{page-id}/photos`. With several images (up to 10), each is uploaded unpublished to `/{page-id}/photos`, then attached to one `POST /{page-id}/feed` post via `attached_media`.
- **Edit:** a text edit updates the post (`POST /{post-id}`). Adding, removing or reordering images deletes the post and creates a new one, because Facebook can't swap a photo post's images. Unpublishing, or turning the toggle off, deletes the post.
- **Delete:** deleting an announcement deletes its post (`DELETE /{post-id}`). If Facebook refuses, the announcement is still deleted and the admin is told to remove the post on the Page.
- **Failures:** the announcement is always saved to MongoDB first. If Facebook fails, the record is kept with `fbStatus: 'failed'` and `fbError`. The admin list shows a **Retry** button, which calls `POST /api/admin/announcements/:id/facebook/retry` (also available at `/api/announcements/:id/facebook/retry`). An expired or invalid token (Graph error 190) produces a message saying the Page token needs renewing.
- **Code:** every Graph API call goes through `services/facebook.js` (`publishPost`, `updatePost`, `deletePost`). The routes are in `routes/announcements.js` and are AdSO-only.

### SETUP

1. **Create the Meta app.**
   - At https://developers.facebook.com/apps, click **Create app**.
   - Pick the use case for managing a Page / business (the "Business" app type).
   - Note the **App ID** and **App Secret** under *App settings → Basic*.
2. **Connect the AdSO Page.** The person generating the token must:
   - have a role on the app (admin, developer or tester), and
   - manage the AdSO Facebook Page with permission to create content.
3. **Get a short-lived user token.**
   - Open the Graph API Explorer (https://developers.facebook.com/tools/explorer).
   - Select the app, choose **Get User Access Token**, and grant `pages_show_list`, `pages_read_engagement` and `pages_manage_posts`.
   - When asked which Pages the app can use, select the AdSO Page.
4. **Exchange it for a long-lived user token:**
   ```
   GET https://graph.facebook.com/{FB_GRAPH_VERSION}/oauth/access_token?grant_type=fb_exchange_token&client_id={APP_ID}&client_secret={APP_SECRET}&fb_exchange_token={SHORT_LIVED_USER_TOKEN}
   ```
5. **Get the long-lived Page token and Page ID:**
   ```
   GET https://graph.facebook.com/{FB_GRAPH_VERSION}/me/accounts?access_token={LONG_LIVED_USER_TOKEN}
   ```
   In the entry for the AdSO Page, `access_token` is the Page access token and `id` is the Page ID.
6. **Check the token** in the Access Token Debugger (https://developers.facebook.com/tools/debug/accesstoken/). It should show the Page, the `pages_manage_posts` scope, and **Expires: Never**.
7. **Set the server environment variables** in `.env` or your host's settings. Never put them in the frontend:
   ```
   FB_PAGE_ID=1234567890
   FB_PAGE_ACCESS_TOKEN=EAAG...
   FB_GRAPH_VERSION=v23.0   # use the current version from Meta's Graph API changelog
   ```
   Restart the server afterwards.

**Development mode vs. App Review.**
- While the app is in *Development* mode, posting works only for people with a role on the app (admin, developer or tester) who also manage the Page. That's enough for the AdSO team if every poster is added to the app.
- Before anyone else can use it, the app needs **App Review** for `pages_manage_posts` (and `pages_read_engagement` / `pages_show_list`), usually with Business Verification, and must be switched to *Live*.

**When the token stops working:**
- The Page token becomes invalid if the person who generated it changes their Facebook password, loses their Page role, or removes the app.
- The admin dashboard will then report that the Page token needs renewing.
- To fix it, repeat steps 3–7, then click **Retry** on any failed announcements.

## Monitoring

Errors are reported to Sentry when `SENTRY_DSN` is set (`instrument.js`).
Personal data is scrubbed from reports before they're sent
(`utils/sentryScrub.js`).
