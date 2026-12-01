import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import { sql } from 'kysely';

import type { AdminActionDto } from '../../src/features/adminLog/adminLog.service.ts';
import type { AdminMemberDto } from '../../src/features/members/members.service.ts';
import { promoteMember } from '../../src/features/members/members.service.ts';
import type { MeDto } from '../../src/features/users/users.service.ts';
import type { Viewer } from '../../src/middleware/authenticate.ts';
import {
  createTestDatabase,
  isWaitingOnLock,
  pgError,
  skipWithoutDatabase,
  waitUntil,
  type TestDatabase,
} from '../support/database.ts';
import {
  categoryId,
  insertBlog,
  insertComment,
  insertUser,
  type TestUser,
} from '../support/fixtures.ts';
import { serviceDeps, startTestApp, type TestApp } from '../support/testApp.ts';
import { createTokenKit } from '../support/tokens.ts';

interface LogPage {
  entries: AdminActionDto[];
  nextCursor: string | null;
}

/**
 * Admins promoting members to ambassador and demoting ambassadors to member: who may, what
 * changes in one transaction, what the log keeps, what the member sees, and that the new
 * powers apply on the very next request.
 */
describe('promoting and demoting members', { skip: skipWithoutDatabase }, () => {
  let t: TestDatabase;
  let app: TestApp;
  let tokens: Awaited<ReturnType<typeof createTokenKit>>;
  let tech: string;
  let finance: string;
  let legal: string;
  let health: string;
  let admin: TestUser;
  let otherAdmin: TestUser;
  let member: TestUser;
  let ambassador: TestUser;

  before(async () => {
    t = await createTestDatabase();
    tokens = await createTokenKit();
    tech = await categoryId(t.db, 'Tech');
    finance = await categoryId(t.db, 'Finance');
    legal = await categoryId(t.db, 'Legal');
    health = await categoryId(t.db, 'Health');
  });
  after(async () => {
    await t.drop();
  });
  beforeEach(async () => {
    await t.reset();
    admin = await insertUser(t.db, { role: 'admin', name: 'Root Admin' });
    otherAdmin = await insertUser(t.db, { role: 'admin', name: 'Other Admin', referredBy: admin });
    member = await insertUser(t.db, { name: 'Meera Member', referredBy: admin });
    ambassador = await insertUser(t.db, {
      role: 'ambassador',
      categories: ['Tech', 'Finance'],
      name: 'Anita Ambassador',
      referredBy: admin,
    });
    await t.db
      .updateTable('users')
      .set({
        weekly_hours_id: sql<number>`(select weekly_hours_id from public.weekly_hours_options where code = '3_5')`,
      })
      .where('user_id', '=', ambassador.id)
      .execute();
    app = await startTestApp({ db: t.db, verifyAccessToken: tokens.verifyAccessToken });
  });
  afterEach(async () => {
    await app.close();
  });

  const as = (user: TestUser) => tokens.sign(user.id);
  const promote = async (user: TestUser, body: unknown, by = admin) =>
    app.post<AdminMemberDto>(`/admin/members/${user.id}/promote`, body, await as(by));
  const demote = async (user: TestUser, body: unknown, by = admin) =>
    app.post<AdminMemberDto>(`/admin/members/${user.id}/demote`, body, await as(by));
  const me = async (user: TestUser) =>
    (await app.get<{ user: MeDto }>('/me', await as(user))).body.user;
  const logEntries = async () =>
    (await app.get<LogPage>('/admin/action-logs?limit=50', await as(admin))).body.entries;
  const roleOf = async (user: TestUser) =>
    (
      await t.db
        .selectFrom('users')
        .select('role')
        .where('user_id', '=', user.id)
        .executeTakeFirstOrThrow()
    ).role;
  const categoryCount = async (user: TestUser) =>
    (
      await t.db
        .selectFrom('user_categories')
        .select(sql<number>`count(*)::int`.as('n'))
        .where('user_id', '=', user.id)
        .executeTakeFirstOrThrow()
    ).n;

  it('promotes a member with categories, hours and a note, all in one go', async () => {
    const res = await promote(member, {
      categoryIds: [tech, legal],
      weeklyHours: '6_10',
      note: '  Thank you for   stepping up! ',
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.member.role, 'ambassador');
    assert.deepEqual(
      res.body.member.categories.map((c) => c.name),
      ['Legal', 'Tech'],
    );
    assert.equal(res.body.member.weeklyHours?.code, '6_10');
    assert.equal(res.body.history[0]?.action, 'member_promoted');

    const [entry] = await logEntries();
    assert.equal(entry?.action, 'member_promoted');
    assert.equal(entry.admin.id, admin.id);
    assert.deepEqual(entry.target, { type: 'user', id: member.id, label: 'Meera Member' });
    assert.equal(entry.reason, 'Thank you for stepping up!');
    assert.deepEqual(entry.details, {
      fromRole: 'member',
      toRole: 'ambassador',
      categories: [
        { id: legal, name: 'Legal' },
        { id: tech, name: 'Tech' },
      ],
      weeklyHours: { code: '6_10', label: '6–10 hours' },
    });

    // She sees the new role and the note (with its date) on her own account.
    const mine = await me(member);
    assert.equal(mine.role, 'ambassador');
    assert.equal(mine.roleChangeNote?.note, 'Thank you for stepping up!');
    assert.equal(mine.roleChangeNote.createdAt, entry.createdAt);
  });

  it('demotes an ambassador: categories and hours go, her posts stay', async () => {
    const blogId = await insertBlog(t.db, { authorId: ambassador.id, categoryIds: [tech] });
    await insertComment(t.db, { blogId, authorId: ambassador.id });

    const res = await demote(ambassador, { note: 'Thank you for your time as an ambassador.' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.member.role, 'member');
    assert.deepEqual(res.body.member.categories, []);
    assert.equal(res.body.member.weeklyHours, null);
    assert.equal(await categoryCount(ambassador), 0);

    const [entry] = await logEntries();
    assert.equal(entry?.action, 'ambassador_demoted');
    assert.deepEqual(entry.details, {
      fromRole: 'ambassador',
      toRole: 'member',
      categories: [
        { id: finance, name: 'Finance' },
        { id: tech, name: 'Tech' },
      ],
      weeklyHours: { code: '3_5', label: '3–5 hours' },
    });

    // Her blog and comment are untouched.
    const blog = await t.db
      .selectFrom('blogs')
      .select(['user_id', 'deleted_at'])
      .where('blog_id', '=', blogId)
      .executeTakeFirstOrThrow();
    assert.deepEqual(blog, { user_id: ambassador.id, deleted_at: null });
    const comments = await t.db
      .selectFrom('comments')
      .select('deleted_at')
      .where('user_id', '=', ambassador.id)
      .execute();
    assert.deepEqual(comments, [{ deleted_at: null }]);
  });

  it('shows only the latest role change’s note, and nothing when it had none', async () => {
    assert.equal((await me(member)).roleChangeNote, null);
    await promote(member, { categoryIds: [tech], weeklyHours: '1_2', note: 'Welcome!' });
    assert.equal((await me(member)).roleChangeNote?.note, 'Welcome!');
    await demote(member, undefined);
    assert.equal((await me(member)).roleChangeNote, null);
    // Other people's role changes never show up on her account.
    await demote(ambassador, { note: 'Not for Meera' });
    assert.equal((await me(member)).roleChangeNote, null);
  });

  it('validates the promotion: 1 to 3 known categories, a current hours option, a short note', async () => {
    const valid = { categoryIds: [tech], weeklyHours: '1_2' };
    const invalid: [unknown, string][] = [
      [undefined, '_'],
      [{ ...valid, categoryIds: [] }, 'categoryIds'],
      [{ ...valid, categoryIds: [tech, finance, legal, health] }, 'categoryIds'],
      [{ ...valid, categoryIds: [tech, tech] }, 'categoryIds'],
      [{ ...valid, categoryIds: ['not-a-uuid'] }, 'categoryIds.0'],
      [{ ...valid, categoryIds: [crypto.randomUUID()] }, 'categoryIds'],
      [{ categoryIds: [tech] }, 'weeklyHours'],
      [{ ...valid, weeklyHours: 'lots' }, 'weeklyHours'],
      [{ ...valid, note: 'x'.repeat(501) }, 'note'],
      [{ ...valid, role: 'admin' }, '_'],
    ];
    const token = await as(admin);
    for (const [body, field] of invalid) {
      const res = await app.post(`/admin/members/${member.id}/promote`, body, token);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.ok(res.body.error.fields?.[field], `${JSON.stringify(body)} → ${field}`);
    }
    assert.equal(await roleOf(member), 'member');
    assert.deepEqual(await logEntries(), []);
  });

  it('only goes member → ambassador → member, never for admins, the admin themself or the unapproved', async () => {
    const promotion = { categoryIds: [tech], weeklyHours: '1_2' };
    // Wrong direction: CONFLICT, nothing changes.
    assert.equal((await promote(ambassador, promotion)).status, 409);
    assert.equal((await demote(member, {})).status, 409);
    // Admins, including the acting admin: FORBIDDEN.
    assert.equal((await promote(otherAdmin, promotion)).status, 403);
    assert.equal((await demote(otherAdmin, {})).status, 403);
    assert.equal((await promote(admin, promotion)).status, 403);
    // Not approved: CONFLICT.
    for (const status of ['pending', 'rejected', 'suspended'] as const) {
      const user = await insertUser(t.db, { status });
      assert.equal((await promote(user, promotion)).status, 409, status);
    }
    // Unknown and malformed ids.
    const ghost = { id: crypto.randomUUID() } as TestUser;
    assert.equal((await promote(ghost, promotion)).status, 404);
    assert.equal((await app.post('/admin/members/nope/demote', {}, await as(admin))).status, 404);
    // Members and ambassadors can't reach the endpoints at all.
    assert.equal((await promote(member, promotion, ambassador)).status, 403);
    assert.equal((await demote(ambassador, {}, member)).status, 403);
    assert.equal((await app.post(`/admin/members/${member.id}/promote`, promotion)).status, 401);

    assert.equal(await roleOf(member), 'member');
    assert.equal(await roleOf(ambassador), 'ambassador');
    assert.deepEqual(await logEntries(), []);
  });

  it('refuses a double submit: the second request sees the new role', async () => {
    const promotion = { categoryIds: [tech], weeklyHours: '1_2' };
    const results = await Promise.all([promote(member, promotion), promote(member, promotion)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal(await categoryCount(member), 1);
    assert.equal((await logEntries()).length, 1);
  });

  it('applies the new powers on the next request, and takes them away again', async () => {
    const author = await insertUser(t.db, { name: 'Author' });
    const blogId = await insertBlog(t.db, { authorId: author.id, categoryIds: [tech] });
    const comments = [
      await insertComment(t.db, { blogId, authorId: author.id }),
      await insertComment(t.db, { blogId, authorId: author.id }),
    ];
    const token = await as(member); // the same token throughout: no re-login
    const remove = (commentId: string | undefined) =>
      app.del(`/blogs/${blogId}/comments/${commentId}`, token);

    assert.equal((await remove(comments[0])).status, 403);
    await promote(member, { categoryIds: [tech], weeklyHours: '1_2' });
    assert.equal(
      (await remove(comments[0])).status,
      204,
      'an ambassador for Tech moderates Tech blogs at once',
    );
    await demote(member, {});
    assert.equal((await remove(comments[1])).status, 403, 'the power is gone on the next request');
  });

  it('rolls everything back when a step fails', async () => {
    // A category removed between the check and the write: the insert fails, so the role
    // change and its log entry must not stay either. Simulated with a trigger that refuses
    // the category link.
    await sql`
      create function public.refuse_link() returns trigger language plpgsql as $$
      begin raise exception 'refused' using errcode = 'check_violation'; end; $$;
      create trigger refuse_link before insert on public.user_categories
        for each row execute function public.refuse_link();
    `.execute(t.db);
    try {
      const res = await promote(member, { categoryIds: [tech], weeklyHours: '1_2' });
      assert.equal(res.status, 500);
      assert.equal(await roleOf(member), 'member');
      assert.deepEqual(await logEntries(), []);
    } finally {
      await sql`
        drop trigger refuse_link on public.user_categories;
        drop function public.refuse_link();
      `.execute(t.db);
    }
  });

  it('waits on the member’s row lock, so a change in progress decides the outcome', async () => {
    const viewer: Viewer = { id: admin.id, role: 'admin', status: 'approved', email: admin.email };
    const other = await t.pool.connect();
    try {
      // Another admin's promotion, in progress: it holds the member's row.
      await other.query('begin');
      await other.query(`select 1 from public.users where user_id = $1 for no key update`, [
        member.id,
      ]);
      await other.query(
        `update public.users set role = 'ambassador',
           weekly_hours_id = (select weekly_hours_id from public.weekly_hours_options where code = '1_2')
         where user_id = $1`,
        [member.id],
      );
      await other.query(`insert into public.user_categories (user_id, cat_id) values ($1, $2)`, [
        member.id,
        tech,
      ]);

      let settled = false;
      const racing = promoteMember(serviceDeps(t.db), viewer, member.id, {
        categoryIds: [finance],
        weeklyHours: '6_10',
        note: null,
      }).finally(() => {
        settled = true;
      });
      racing.catch(() => null); // inspected below

      // Without the row lock the promotion would read "member" now and add a second set of
      // categories and a log entry.
      const waiting = async () => {
        const { rows } = await t.pool.query<{ pid: number }>(
          `select pid from pg_stat_activity where query like '%for no key update%' and pid <> pg_backend_pid()`,
        );
        return (await Promise.all(rows.map((r) => isWaitingOnLock(t.pool, r.pid)))).some(Boolean);
      };
      await waitUntil(async () => settled || (await waiting()));
      assert.equal(settled, false, 'the promotion should wait for the other transaction');

      await other.query('commit');
      await assert.rejects(racing, { code: 'CONFLICT' });
      assert.equal(await categoryCount(member), 1);
      assert.deepEqual(await logEntries(), []);
    } finally {
      other.release();
    }
  });

  it('keeps the log’s rules in the database: role changes must say what changed', async () => {
    const insert = (action: string, details: unknown) =>
      sql`insert into public.admin_action_logs (admin_id, action, target_type, target_id, target_label, details)
          values (${admin.id}, ${action}, 'user', ${member.id}, 'Meera', ${
            details === null ? null : JSON.stringify(details)
          }::jsonb)`.execute(t.db);
    const promoted = {
      fromRole: 'member',
      toRole: 'ambassador',
      categories: [{ id: tech, name: 'Tech' }],
      weeklyHours: { code: '1_2', label: '1–2 hours' },
    };
    const cases: [string, unknown][] = [
      ['member_promoted', null],
      ['member_promoted', { ...promoted, toRole: 'admin' }],
      ['member_promoted', { ...promoted, categories: [] }],
      ['member_promoted', { ...promoted, weeklyHours: null }],
      [
        'ambassador_demoted',
        { ...promoted, fromRole: 'ambassador', toRole: 'member', categories: 'x' },
      ],
      ['member_approved', promoted],
    ];
    for (const [action, details] of cases) {
      assert.equal(
        (await pgError(insert(action, details))).constraint,
        'admin_action_logs_details_check',
        `${action} ${JSON.stringify(details)}`,
      );
    }
    await insert('member_promoted', promoted);
    await insert('ambassador_demoted', {
      fromRole: 'ambassador',
      toRole: 'member',
      categories: [],
      weeklyHours: null,
    });
  });
});
