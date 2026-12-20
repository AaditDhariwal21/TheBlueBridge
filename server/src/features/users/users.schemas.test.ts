import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { applicationBody, profileBody } from './users.schemas.ts';

/** A complete, valid profile edit (what the account page's form sends). */
const PROFILE = {
  name: 'Meera Sharma',
  maidenName: null,
  city: 'Pune',
  state: 'Maharashtra',
  country: 'IN',
  jodhpurConnections: ['born'],
  connectionOther: null,
  schoolPassYear: 2005,
  schoolName: null,
  collegePassYear: 'NA',
  collegeName: null,
  highestDegree: 'MBA',
  profession: 'Banking',
  occupation: 'Analyst',
  linkedinUrl: null,
  journeyStage: 'working',
  journeyStageOther: null,
  joinReasons: ['network'],
  joinReasonOther: null,
};

function fieldErrors(input: unknown): Record<string, string> {
  const result = profileBody.safeParse(input);
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((i) => [i.path.join('.'), i.message]));
}

describe('profile edits', () => {
  it('accept the application’s answers, normalized as at sign-up', () => {
    const parsed = profileBody.parse({
      ...PROFILE,
      name: '  Meera   Sharma ',
      collegePassYear: 'n/a',
      highestDegree: 'N/A',
      linkedinUrl: 'linkedin.com/in/meera',
      connectionOther: 'left over',
    });
    assert.equal(parsed.name, 'Meera Sharma');
    assert.equal(parsed.collegePassYear, 'NA');
    assert.equal(parsed.highestDegree, 'NA');
    assert.equal(parsed.linkedinUrl, 'https://linkedin.com/in/meera');
    // "Other" text is dropped while "Other" isn't chosen.
    assert.equal(parsed.connectionOther, null);
    assert.equal(parsed.weeklyHours, null);
  });

  it('never take email, phone, role or categories', () => {
    for (const extra of [
      { email: 'new@example.com' },
      { phoneNumber: '+919876543210' },
      { appliedRole: 'ambassador' },
      { role: 'admin' },
      { categoryIds: [] },
    ]) {
      assert.equal(
        profileBody.safeParse({ ...PROFILE, ...extra }).success,
        false,
        Object.keys(extra)[0],
      );
    }
  });

  it('require what sign-up requires', () => {
    const errors = fieldErrors({
      ...PROFILE,
      name: ' ',
      city: '',
      jodhpurConnections: [],
      schoolPassYear: '',
      collegePassYear: '',
      highestDegree: '',
      profession: '',
      occupation: '',
      joinReasons: [],
    });
    for (const field of [
      'name',
      'city',
      'jodhpurConnections',
      'schoolPassYear',
      'collegePassYear',
      'highestDegree',
      'profession',
      'occupation',
      'joinReasons',
    ]) {
      assert.ok(errors[field], field);
    }
  });

  it('need the text that goes with "Other"', () => {
    const errors = fieldErrors({
      ...PROFILE,
      jodhpurConnections: ['other'],
      journeyStage: 'other',
      joinReasons: ['other'],
    });
    assert.deepEqual(Object.keys(errors).sort(), [
      'connectionOther',
      'joinReasonOther',
      'journeyStageOther',
    ]);
  });

  it('keep the same length limits and formats as sign-up', () => {
    const tooLong = fieldErrors({
      ...PROFILE,
      occupation: 'x'.repeat(101),
      schoolName: 'y'.repeat(151),
    });
    assert.ok(tooLong.occupation);
    assert.ok(tooLong.schoolName);
    assert.ok(fieldErrors({ ...PROFILE, linkedinUrl: 'https://evil.example/in/x' }).linkedinUrl);
    assert.ok(fieldErrors({ ...PROFILE, country: 'XX' }).country);
    assert.ok(fieldErrors({ ...PROFILE, schoolPassYear: 1800 }).schoolPassYear);
  });

  it('share their field rules with the application', () => {
    const application = applicationBody.safeParse({
      ...PROFILE,
      occupation: 'x'.repeat(101),
      phoneNumber: '+919876543210',
      appliedRole: 'member',
    });
    assert.equal(application.success, false);
    assert.equal(profileBody.safeParse({ ...PROFILE, occupation: 'x'.repeat(101) }).success, false);
  });
});
