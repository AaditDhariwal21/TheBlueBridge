import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import type { AdminActionDto } from '../../src/features/adminLog/adminLog.service.ts';
import type { MeDto } from '../../src/features/users/users.service.ts';
import type { ErrorBody } from '../../src/middleware/errorHandler.ts';
import { createTestDatabase, skipWithoutDatabase, type TestDatabase } from '../support/database.ts';
import {
  applicationInput,
  categoryId,
  insertBlog,
  insertUser,
  type TestUser,
} from '../support/fixtures.ts';
import { startTestApp, type TestApp } from '../support/testApp.ts';
import { createTokenKit } from '../support/tokens.ts';

/** The whole editable profile: the application without phone, role and categories. */
function profileInput(overrides: object = {}) {
  const notOnProfile = new Set(['phoneNumber', 'appliedRole', 'categoryIds']);
  const profile = Object.fromEntries(
    Object.entries(applicationInput({})).filter(([key]) => !notOnProfile.has(key)),
  );
  return { ...profile, ...overrides };
}

describe('profile editing', { skip: skipWithoutDatabase }, () => {
  let t: TestDatabase;
  let app: TestApp;
  let tokens: Awaited<ReturnType<typeof createTokenKit>>;
  let admin: TestUser;
  let member: TestUser;

  before(async () => {
    t = await createTestDatabase();
    tokens = await createTokenKit();
  });
  after(async () => {
    await t.drop();
  });
  beforeEach(async () => {
    await t.reset();
    admin = await insertUser(t.db, { role: 'admin', name: 'Admin Person' });
    member = await insertUser(t.db, { name: 'Old Name', referredBy: admin });
    app = await startTestApp({ db: t.db, verifyAccessToken: tokens.verifyAccessToken });
  });
  afterEach(async () => {
    await app.close();
  });

  const as = (user: TestUser) => tokens.sign(user.id);
  const save = async (user: TestUser, body: unknown) =>
    app.put<{ user: MeDto } & Partial<ErrorBody>>('/me/profile', body, await as(user));
  async function profileEdits(): Promise<AdminActionDto[]> {
    const res = await app.get<{ entries: AdminActionDto[] }>(
      '/admin/action-logs?action=profile_edited',
      await as(admin),
    );
    assert.equal(res.status, 200);
    return res.body.entries;
  }

  it('saves every application answer at once, live everywhere, and logs one entry', async () => {
    const blogId = await insertBlog(t.db, {
      authorId: member.id,
      categoryIds: [await categoryId(t.db, 'Tech')],
    });
    const res = await save(
      member,
      profileInput({ jodhpurConnections: ['other'], connectionOther: 'Summers with my nani' }),
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const me = res.body.user;
    assert.equal(me.name, 'Aditi Vyas');
    assert.equal(me.occupation, 'Product Manager');
    assert.equal(me.phoneNumber, '+919876543210', 'the phone never changes');
    assert.equal(me.role, 'member');
    assert.equal(me.status, 'approved');
    assert.equal(me.collegePassYear, 'NA');
    assert.equal(me.linkedinUrl, 'https://linkedin.com/in/aditi-vyas');
    assert.deepEqual(
      me.jodhpurConnections.map((o) => o.code),
      ['other'],
    );
    assert.equal(me.connectionOther, 'Summers with my nani');

    // Shown at once wherever she appears: her blogs, the directory.
    const blog = await app.get<{ blog: { author: { name: string; occupation: string } } }>(
      `/blogs/${blogId}`,
    );
    assert.equal(blog.body.blog.author.name, 'Aditi Vyas');
    const profile = await app.get<{ member: { name: string } }>(
      `/members/${member.id}`,
      await as(admin),
    );
    assert.equal(profile.body.member.name, 'Aditi Vyas');

    const [entry, ...rest] = await profileEdits();
    assert.equal(rest.length, 0);
    assert.ok(entry);
    assert.equal(entry.action, 'profile_edited');
    assert.deepEqual(entry.admin, { id: member.id, name: 'Aditi Vyas' });
    assert.deepEqual(entry.target, { type: 'user', id: member.id, label: 'Aditi Vyas' });
    assert.equal(entry.reason, null);
    assert.equal(entry.details, null);

    // Her record in the admin panel lists decisions about her, not her own edits.
    const record = await app.get<{ history: AdminActionDto[] }>(
      `/admin/members/${member.id}`,
      await as(admin),
    );
    assert.ok(record.body.history.every((e) => e.action !== 'profile_edited'));
  });

  it('logs nothing for a save that changes nothing', async () => {
    assert.equal((await save(member, profileInput())).status, 200);
    assert.equal((await save(member, profileInput({ name: 'Aditi  Vyas' }))).status, 200);
    assert.equal((await profileEdits()).length, 1);
    assert.equal((await save(member, profileInput({ city: 'Jodhpur' }))).status, 200);
    assert.equal((await profileEdits()).length, 2);
  });

  it('applies the sign-up rules', async () => {
    const res = await save(
      member,
      profileInput({ name: '', journeyStage: 'other', journeyStageOther: null }),
    );
    assert.equal(res.status, 400);
    assert.ok(res.body.error?.fields?.name);
    assert.ok(res.body.error.fields.journeyStageOther);
    const stale = await save(member, profileInput({ journeyStage: 'astronaut' }));
    assert.ok(stale.body.error?.fields?.journeyStage);
    assert.equal((await profileEdits()).length, 0);
  });

  it('never changes email, phone, role or categories', async () => {
    for (const extra of [
      { email: 'new@example.com' },
      { phoneNumber: '+919999999999' },
      { appliedRole: 'ambassador' },
      { role: 'admin' },
      { status: 'approved' },
      { categoryIds: [] },
    ]) {
      const res = await save(member, profileInput(extra));
      assert.equal(res.status, 400, JSON.stringify(extra));
    }
    const row = await t.db
      .selectFrom('users')
      .select(['phone_number', 'role'])
      .where('user_id', '=', member.id)
      .executeTakeFirstOrThrow();
    assert.deepEqual(row, { phone_number: '+919876543210', role: 'member' });
  });

  it('takes weekly hours from ambassadors only, and leaves their categories alone', async () => {
    const ambassador = await insertUser(t.db, {
      role: 'ambassador',
      categories: ['Tech', 'Legal'],
      referredBy: admin,
    });
    const missing = await save(ambassador, profileInput());
    assert.ok(missing.body.error?.fields?.weeklyHours);
    const ok = await save(ambassador, profileInput({ weeklyHours: '3_5' }));
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.user.weeklyHours?.code, '3_5');
    assert.deepEqual(ok.body.user.categories.map((c) => c.name).sort(), ['Legal', 'Tech']);

    const refused = await save(member, profileInput({ weeklyHours: '3_5' }));
    assert.ok(refused.body.error?.fields?.weeklyHours);
  });

  it('is for approved accounts only: pending and rejected applicants reapply instead', async () => {
    const pending = await insertUser(t.db, { status: 'pending', referredBy: admin });
    const rejected = await insertUser(t.db, { status: 'rejected', referredBy: admin });
    assert.equal((await save(pending, profileInput())).status, 403);
    assert.equal((await save(rejected, profileInput())).status, 403);
    assert.equal((await app.put('/me/profile', profileInput())).status, 401);
    // The reapply flow is untouched.
    const reapply = await app.post('/me/reapply', applicationInput({}), await as(rejected));
    assert.equal(reapply.status, 200, JSON.stringify(reapply.body));
  });

  it('is rate limited per account', async () => {
    let last = 0;
    for (let i = 0; i < 11; i += 1) {
      last = (await save(member, profileInput({ city: `City ${i}` }))).status;
    }
    assert.equal(last, 429);
    assert.equal((await save(admin, profileInput())).status, 200, 'other accounts unaffected');
  });

  it('keeps profile-edit entries about oneself only, in the database too', async () => {
    await assert.rejects(
      t.db
        .insertInto('admin_action_logs')
        .values({
          admin_id: admin.id,
          action: 'profile_edited',
          target_type: 'user',
          target_id: member.id,
          target_label: 'Someone else',
          reason: null,
        })
        .execute(),
      (error: unknown) =>
        (error as { constraint?: string }).constraint === 'admin_action_logs_profile_self_check',
    );
  });
});
