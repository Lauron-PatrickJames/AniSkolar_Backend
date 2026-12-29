// Onboarding, partial profile updates and profile completion (npm test).
// Real route code through Express; Clerk and the database are stubs.
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { users, clerkUser, query, app, call } = require('./helpers');

const Student = require('../models/Student');
const Application = require('../models/Application');
const ApplicationDraft = require('../models/ApplicationDraft');
const { PRIVACY_NOTICE_VERSION } = require('../data/privacyNotice');
const { computeProfileCompletion } = require('../utils/profileCompletion');

const CORE = { studentNumber: '202399001', programCode: 'BSIT', yearLevel: '2nd Year', gpa: 3.25 };
const PERSONAL = { firstName: 'Juan Miguel', lastName: 'Dela Cruz', middleName: 'Santos', dateOfBirth: new Date('2005-03-01'), placeOfBirth: 'Dasmariñas', nationality: 'Filipino', civilStatus: 'Single' };
const CONTACT = { homeAddress: '12 Rizal St.', province: 'Cavite', cityMunicipality: 'Dasmariñas City', zipCode: '4114', mobileNumber: '09171234567' };

describe('profile completion', () => {
  const section = (c, key) => c.sections.find(s => s.key === key);

  test('a new student with just the core', () => {
    const c = computeProfileCompletion(CORE);
    assert.equal(c.coreComplete, true);
    assert.equal(c.complete, false);
    assert.ok(c.percent > 0 && c.percent < 100);
    assert.deepEqual(section(c, 'academic').missing, ['section']);
    assert.equal(section(c, 'personal').complete, false);
  });

  test('the core needs program, year level and GPA', () => {
    assert.equal(computeProfileCompletion({ studentNumber: '202399001', programCode: 'BSIT', yearLevel: '2nd Year' }).coreComplete, false);
    // 1st years have no GPA yet.
    assert.equal(computeProfileCompletion({ studentNumber: '202399001', programCode: 'BSIT', yearLevel: '1st Year' }).coreComplete, true);
  });

  test('telephone and suffix never count; a guardian only without two living parents', () => {
    const family = { fatherName: 'Jose Dela Cruz', fatherContactNo: '09170000001', motherName: 'Maria Dela Cruz', motherContactNo: '09170000002' };
    const full = computeProfileCompletion({ ...CORE, section: 'BIT21', ...PERSONAL, ...CONTACT, ...family });
    assert.equal(full.complete, true);
    assert.equal(full.percent, 100);
    const fatherDeceased = computeProfileCompletion({ ...CORE, section: 'BIT21', ...PERSONAL, ...CONTACT, ...family, fatherDeceased: true, fatherContactNo: undefined });
    assert.deepEqual(section(fatherDeceased, 'family').missing, ['guardianType']);
    // A deceased parent's name is optional; a parent marked not applicable needs nothing.
    const noName = computeProfileCompletion({ ...CORE, section: 'BIT21', ...PERSONAL, ...CONTACT, ...family, fatherDeceased: true, fatherName: undefined, fatherContactNo: undefined, guardianType: 'mother' });
    assert.equal(section(noName, 'family').missing.length, 0);
    const solo = computeProfileCompletion({ ...CORE, section: 'BIT21', ...PERSONAL, ...CONTACT, ...family, fatherAbsent: true, fatherName: undefined, fatherContactNo: undefined, guardianType: 'mother' });
    assert.equal(section(solo, 'family').missing.length, 0);
  });
});

describe('onboarding (POST /api/students/complete-profile)', () => {
  const a = app(require('../routes/students'), '/api/students');
  let saved;
  beforeEach(() => {
    saved = undefined;
    users.n1 = clerkUser('newstudent@dlsud.edu.ph');
    Student.findOne = () => query(null);
    Student.findOneAndUpdate = () => query(null);
    ApplicationDraft.updateMany = () => query(null);
    Application.find = () => query([]);
    Student.prototype.save = async function save() { saved = this; return this; };
  });

  test('saves with only the core, and reports what’s left', async () => {
    const res = await call(a, 'POST', '/api/students/complete-profile', { user: 'n1', body: { studentNumber: '202399001', programCode: 'BSIT', yearLevel: '2nd Year', gpa: '3.25', privacyConsentVersion: PRIVACY_NOTICE_VERSION } });
    assert.equal(res.status, 201, res.body.error);
    assert.equal(saved.studentNumber, '202399001');
    assert.equal(res.body.student.completion.coreComplete, true);
    assert.equal(res.body.student.completion.complete, false);
    assert.equal(saved.identityConfirmedAt, undefined, 'identity not confirmed yet');
    assert.equal(saved.privacyConsents[0].version, PRIVACY_NOTICE_VERSION);
    assert.ok(saved.privacyConsents[0].acceptedAt instanceof Date);
    assert.equal(res.body.student.privacyConsentNeeded, false);
  });

  test('stores nothing without agreeing to the current privacy notice', async () => {
    for (const privacyConsentVersion of [undefined, true, '2020-01-01']) {
      const res = await call(a, 'POST', '/api/students/complete-profile', { user: 'n1', body: { studentNumber: '202399001', programCode: 'BSIT', yearLevel: '2nd Year', gpa: '3.25', privacyConsentVersion } });
      assert.equal(res.status, 400);
      assert.match(res.body.error, /privacy notice/);
    }
    assert.equal(saved, undefined);
  });

  test('refuses without the year level', async () => {
    const res = await call(a, 'POST', '/api/students/complete-profile', { user: 'n1', body: { studentNumber: '202399001', programCode: 'BSIT', gpa: '3.25', privacyConsentVersion: PRIVACY_NOTICE_VERSION } });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /year level/);
  });
});

describe('POST /api/students/me/privacy-consent', () => {
  const a = app(require('../routes/students'), '/api/students');
  const URL = '/api/students/me/privacy-consent';
  let doc;
  beforeEach(() => {
    users.u1 = clerkUser('juan@dlsud.edu.ph');
    doc = new Student({ clerkId: 'u1', email: 'juan@dlsud.edu.ph', name: 'Juan Dela Cruz', firstName: 'Juan', lastName: 'Dela Cruz', ...CORE });
    doc.save = async function save() { return this; };
    Student.findOne = () => query(doc);
  });

  test('a student from before the notice is asked, agrees once, and isn’t asked again', async () => {
    assert.equal((await call(a, 'GET', '/api/students/me', { user: 'u1' })).body.student.privacyConsentNeeded, true);
    const res = await call(a, 'POST', URL, { user: 'u1', body: { version: PRIVACY_NOTICE_VERSION } });
    assert.equal(res.status, 200, res.body.error);
    assert.equal(res.body.student.privacyConsentNeeded, false);
    const first = doc.privacyConsents[0].acceptedAt;
    await call(a, 'POST', URL, { user: 'u1', body: { version: PRIVACY_NOTICE_VERSION } });
    assert.equal(doc.privacyConsents.length, 1);
    assert.equal(doc.privacyConsents[0].acceptedAt, first);
  });

  test('an older agreement is kept, and the new notice is asked', async () => {
    doc.privacyConsents.push({ version: '2020-01-01', acceptedAt: new Date('2020-01-01') });
    assert.equal((await call(a, 'GET', '/api/students/me', { user: 'u1' })).body.student.privacyConsentNeeded, true);
    await call(a, 'POST', URL, { user: 'u1', body: { version: PRIVACY_NOTICE_VERSION } });
    assert.deepEqual(doc.privacyConsents.map(c => c.version), ['2020-01-01', PRIVACY_NOTICE_VERSION]);
  });

  test('refuses an old version, and signed-out visitors', async () => {
    assert.equal((await call(a, 'POST', URL, { user: 'u1', body: { version: '2020-01-01' } })).status, 400);
    assert.equal((await call(a, 'POST', URL, { user: 'u1' })).status, 400);
    assert.equal((await call(a, 'POST', URL, { body: { version: PRIVACY_NOTICE_VERSION } })).status, 401);
    assert.equal(doc.privacyConsents.length, 0);
  });

  test('a profile edit can’t set it', async () => {
    await call(a, 'PATCH', '/api/students/me', { user: 'u1', body: { section: 'BIT21', privacyConsents: [{ version: PRIVACY_NOTICE_VERSION, acceptedAt: new Date() }] } });
    assert.equal(doc.privacyConsents.length, 0);
  });
});

describe('PATCH /api/students/me', () => {
  const a = app(require('../routes/students'), '/api/students');
  let doc;
  const student = extra => {
    const s = new Student({ clerkId: 'u1', email: 'juan@dlsud.edu.ph', name: 'Juan Dela Cruz', firstName: 'Juan', lastName: 'Miguel Dela Cruz', ...CORE, ...extra });
    s.save = async function save() { return this; };
    return s;
  };
  beforeEach(() => {
    users.u1 = clerkUser('juan@dlsud.edu.ph');
    Student.findOne = () => query(doc);
  });

  test('one section at a time: contact only', async () => {
    doc = student();
    const res = await call(a, 'PATCH', '/api/students/me', { user: 'u1', body: { homeAddress: '12 Rizal St.', mobileNumber: '0917 123 4567' } });
    assert.equal(res.status, 200, res.body.error);
    assert.equal(doc.homeAddress, '12 Rizal St.');
    assert.equal(doc.mobileNumber, '09171234567');
    assert.ok(res.body.student.completion);
  });

  test('scholarships the student holds: saved, tidied, and "none" is an answer', async () => {
    doc = student();
    const res = await call(a, 'PATCH', '/api/students/me', { user: 'u1', body: { declaredScholarships: [
      { name: '  DOST-SEI   Merit ', funding: 'external' },
      { name: 'dost-sei merit', funding: 'external' },
      { name: 'Academic Scholarship', funding: 'internal' },
    ] } });
    assert.equal(res.status, 200, res.body.error);
    assert.deepEqual(doc.declaredScholarships.map(s => ({ name: s.name, funding: s.funding })), [
      { name: 'DOST-SEI Merit', funding: 'external' },
      { name: 'Academic Scholarship', funding: 'internal' },
    ]);
    assert.ok(doc.declaredScholarshipsAt instanceof Date);

    const none = await call(a, 'PATCH', '/api/students/me', { user: 'u1', body: { declaredScholarships: [] } });
    assert.equal(none.status, 200, none.body.error);
    assert.equal(doc.declaredScholarships.length, 0);
    assert.ok(doc.declaredScholarshipsAt);
  });

  test('scholarships the student holds: a name and who funds it are required', async () => {
    doc = student();
    for (const declaredScholarships of [[{ name: ' ', funding: 'external' }], [{ name: 'CHED Merit' }], 'DOST', Array.from({ length: 11 }, (_, i) => ({ name: `S${i}`, funding: 'external' }))]) {
      const res = await call(a, 'PATCH', '/api/students/me', { user: 'u1', body: { declaredScholarships } });
      assert.equal(res.status, 400, JSON.stringify(declaredScholarships));
    }
    assert.equal(doc.declaredScholarships, undefined);
  });

  test('a new student can correct a name the directory split wrongly', async () => {
    doc = student();
    const res = await call(a, 'PATCH', '/api/students/me', { user: 'u1', body: { firstName: 'Juan Miguel', lastName: 'Dela Cruz' } });
    assert.equal(res.status, 200, res.body.error);
    assert.equal(doc.name, 'Juan Miguel Dela Cruz');
  });

  test('a complete Personal section confirms identity, which then locks', async () => {
    doc = student();
    const body = { ...PERSONAL, dateOfBirth: '2005-03-01' };
    const first = await call(a, 'PATCH', '/api/students/me', { user: 'u1', body });
    assert.equal(first.status, 200, first.body.error);
    assert.ok(doc.identityConfirmedAt, 'confirmed');
    const again = await call(a, 'PATCH', '/api/students/me', { user: 'u1', body: { lastName: 'Cruz' } });
    assert.equal(again.status, 409);
  });
});
