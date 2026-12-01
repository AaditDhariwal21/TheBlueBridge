import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import { sql } from 'kysely';

import type { AdminActionDto } from '../../src/features/adminLog/adminLog.service.ts';
import type {
  AdminCategoryRequestDto,
  CategoryRequestDto,
} from '../../src/features/categoryRequests/categoryRequests.service.ts';
import type { MeDto } from '../../src/features/users/users.service.ts';
import {
  createTestDatabase,
  isWaitingOnLock,
  pgError,
  skipWithoutDatabase,
  waitUntil,
  type TestDatabase,
} from '../support/database.ts';
import { categoryId, insertUser, type TestUser } from '../support/fixtures.ts';
import { startTestApp, type TestApp } from '../support/testApp.ts';
import { createTokenKit } from '../support/tokens.ts';

/**
 * Ambassadors asking to change their categories: who may ask, one waiting request at a time,
 * her powers unchanged until approval, approval replacing them atomically and logged, race-safe
 * and idempotent decisions, and what she sees afterwards.
 */
describe('category change requests', { skip: skipWithoutDatabase }, () => {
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
    app = await startTestApp({ db: t.db, verifyAccessToken: tokens.verifyAccessToken });
  });
  afterEach(async () => {
    await app.close();
  });

  const as = (user: TestUser) => tokens.sign(user.id);
  const ask = async (categoryIds: unknown, by = ambassador) =>
    app.post<{ request: CategoryRequestDto }>(
      '/me/category-requests',
      { categoryIds },
      await as(by),
    );
  const latest = async (user = ambassador) =>
    (
      await app.get<{ request: CategoryRequestDto | null }>(
        '/me/category-requests/latest',
        await as(user),
      )
    ).body.request;
  const decide = async (
    requestId: string,
    decision: 'approve' | 'reject',
    body: unknown = {},
    by = admin,
  ) =>
    app.post<{ request: AdminCategoryRequestDto }>(
      `/admin/category-requests/${requestId}/${decision}`,
      body,
      await as(by),
    );
  const myCategories = async (user = ambassador) =>
    (await app.get<{ user: MeDto }>('/me', await as(user))).body.user.categories
      .map((c) => c.name)
      .sort();
  const logEntries = async () =>
    (
      await app.get<{ entries: AdminActionDto[] }>(
        '/admin/action-logs?action=category_request_approved',
        await as(admin),
      )
    ).body.entries;

  it('lets an ambassador ask for a new set, and keeps her powers until it is approved', async () => {
    const res = await ask([tech, legal, health]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.request.status, 'pending');
    assert.deepEqual(
      res.body.request.requested.map((c) => c.name),
      ['Health', 'Legal', 'Tech'],
    );
    assert.deepEqual(
      res.body.request.current.map((c) => c.name),
      ['Finance', 'Tech'],
    );
    assert.deepEqual(await myCategories(), ['Finance', 'Tech']);
    assert.equal((await latest())?.id, res.body.request.id);
  });

  it('lets only approved ambassadors ask', async () => {
    assert.equal((await app.post('/me/category-requests', { categoryIds: [tech] })).status, 401);
    assert.equal((await ask([tech], member)).status, 403);
    assert.equal((await ask([tech], admin)).status, 403);
    const pendingAmb = await insertUser(t.db, {
      role: 'ambassador',
      status: 'pending',
      categories: ['Tech'],
    });
    assert.equal((await ask([finance], pendingAmb)).status, 403);
    assert.equal((await app.get('/me/category-requests/latest', await as(pendingAmb))).status, 403);
  });

  it('checks the set: 1 to 3 known categories, each once, different from now', async () => {
    for (const categoryIds of [
      [],
      [tech, finance, legal, health],
      [tech, tech],
      ['nope'],
      [crypto.randomUUID()],
      'all',
    ]) {
      const res = await ask(categoryIds);
      assert.equal(res.status, 400, JSON.stringify(categoryIds));
    }
    const same = await ask([finance, tech]);
    assert.equal(same.status, 400);
    assert.match(
      (same.body as unknown as { error: { fields: { categoryIds: string } } }).error.fields
        .categoryIds,
      /set you have now/,
    );
    assert.equal(await latest(), null);
  });

  it('allows one waiting request at a time, enforced by the database', async () => {
    assert.equal((await ask([tech])).status, 201);
    const second = await ask([legal]);
    assert.equal(second.status, 409);

    const error = await pgError(
      t.db.transaction().execute(async (trx) => {
        const { request_id } = await trx
          .insertInto('category_change_requests')
          .values({ user_id: ambassador.id })
          .returning('request_id')
          .executeTakeFirstOrThrow();
        await trx
          .insertInto('category_change_request_categories')
          .values({ request_id, cat_id: legal })
          .execute();
      }),
    );
    assert.equal(error.constraint, 'category_change_requests_one_pending_key');
  });

  it('refuses requests for non-ambassadors and outside 1–3 categories in the database', async () => {
    const forMember = await pgError(
      t.db.insertInto('category_change_requests').values({ user_id: member.id }).execute(),
    );
    assert.equal(forMember.constraint, 'category_change_requests_ambassador_only');

    // A request without categories fails when its transaction commits.
    const empty = await pgError(
      t.db
        .transaction()
        .execute((trx) =>
          trx.insertInto('category_change_requests').values({ user_id: ambassador.id }).execute(),
        ),
    );
    assert.equal(empty.constraint, 'category_change_requests_category_count');
  });

  it('lets her withdraw a waiting request, once', async () => {
    const { request } = (await ask([legal])).body;
    const token = await as(ambassador);
    const res = await app.post<{ request: CategoryRequestDto }>(
      `/me/category-requests/${request.id}/cancel`,
      {},
      token,
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.request.status, 'cancelled');
    assert.equal(
      (await app.post(`/me/category-requests/${request.id}/cancel`, {}, token)).status,
      409,
    );
    // Someone else's request can't be withdrawn by her.
    const other = await insertUser(t.db, { role: 'ambassador', categories: ['Legal'] });
    const theirs = (await ask([health], other)).body.request;
    assert.equal(
      (await app.post(`/me/category-requests/${theirs.id}/cancel`, {}, token)).status,
      409,
    );
    assert.equal((await latest(other))?.status, 'pending');
    // After withdrawing she may ask again.
    assert.equal((await ask([health])).status, 201);
  });

  it('shows admins the waiting requests with current and requested categories', async () => {
    await ask([legal]);
    const res = await app.get<{ requests: AdminCategoryRequestDto[] }>(
      '/admin/category-requests',
      await as(admin),
    );
    assert.equal(res.status, 200);
    const [request] = res.body.requests;
    assert.equal(request?.requester.name, 'Anita Ambassador');
    assert.deepEqual(
      request.current.map((c) => c.name),
      ['Finance', 'Tech'],
    );
    assert.deepEqual(
      request.requested.map((c) => c.name),
      ['Legal'],
    );
    const overview = await app.get<{ categoryRequests: { pending: number } }>(
      '/admin/overview',
      await as(admin),
    );
    assert.equal(overview.body.categoryRequests.pending, 1);
    // Admins only.
    for (const user of [member, ambassador]) {
      assert.equal((await app.get('/admin/category-requests', await as(user))).status, 403);
    }
  });

  it('approves: her categories become the requested set, logged, and she sees the note', async () => {
    const { request } = (await ask([tech, legal])).body;
    const res = await decide(request.id, 'approve', { note: '  Welcome to   Legal! ' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.request.status, 'approved');
    assert.equal(res.body.request.reviewer?.id, admin.id);
    assert.deepEqual(await myCategories(), ['Legal', 'Tech']);

    const [entry] = await logEntries();
    assert.equal(entry?.target.id, ambassador.id);
    assert.equal(entry.reason, 'Welcome to Legal!');
    assert.deepEqual(entry.details, {
      requestId: request.id,
      from: [
        { id: finance, name: 'Finance' },
        { id: tech, name: 'Tech' },
      ],
      to: [
        { id: legal, name: 'Legal' },
        { id: tech, name: 'Tech' },
      ],
    });

    const mine = await latest();
    assert.equal(mine?.status, 'approved');
    assert.equal(mine.reviewNote, 'Welcome to Legal!');
    // Her new powers apply on the next request: she moderates in Legal now, not Finance.
    const me = (await app.get<{ user: MeDto }>('/me', await as(ambassador))).body.user;
    assert.deepEqual(me.categories.map((c) => c.id).sort(), [legal, tech].sort());
  });

  it('rejects: her categories stay, and she sees the note', async () => {
    const { request } = (await ask([health])).body;
    const res = await decide(request.id, 'reject', { note: 'Health is covered for now.' });
    assert.equal(res.status, 200);
    assert.deepEqual(await myCategories(), ['Finance', 'Tech']);
    const mine = await latest();
    assert.deepEqual([mine?.status, mine?.reviewNote], ['rejected', 'Health is covered for now.']);
  });

  it('is idempotent: the same decision again changes nothing; the opposite one is refused', async () => {
    const { request } = (await ask([legal])).body;
    assert.equal((await decide(request.id, 'approve')).status, 200);
    const again = await decide(request.id, 'approve', {}, otherAdmin);
    assert.equal(again.status, 200);
    assert.equal(again.body.request.reviewer?.id, admin.id, 'the first decision stands');
    assert.equal((await logEntries()).length, 1);
    assert.equal((await decide(request.id, 'reject')).status, 409);

    // The database refuses to reopen or change a decided request.
    const error = await pgError(
      t.db
        .updateTable('category_change_requests')
        .set({ status: 'pending', reviewed_by: null, reviewed_at: null })
        .where('request_id', '=', request.id)
        .execute(),
    );
    assert.equal(error.constraint, 'category_change_requests_final');
  });

  it('serialises two admins deciding at once: one decision, one log entry', async () => {
    const { request } = (await ask([legal])).body;
    const results = await Promise.all([
      decide(request.id, 'approve', {}, admin),
      decide(request.id, 'approve', {}, otherAdmin),
      decide(request.id, 'reject', {}, otherAdmin),
    ]);
    const statuses = results.map((r) => r.status).sort();
    // One approval wins; the repeat is a no-op (200) or comes first; the rejection after an
    // approval is refused. Either way: exactly one decision, applied once.
    assert.ok(statuses.includes(200));
    const decided = await t.db
      .selectFrom('admin_action_logs')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('action', 'in', ['category_request_approved', 'category_request_rejected'])
      .executeTakeFirstOrThrow();
    assert.equal(decided.n, 1);
  });

  it('waits for her row to be free before deciding (the lock is taken)', async () => {
    const { request } = (await ask([legal])).body;
    const other = await t.pool.connect();
    try {
      await other.query('begin');
      await other.query('select 1 from public.users where user_id = $1 for no key update', [
        ambassador.id,
      ]);
      let settled = false;
      const racing = decide(request.id, 'approve').finally(() => {
        settled = true;
      });
      const waiting = async () => {
        const { rows } = await t.pool.query<{ pid: number }>(
          `select pid from pg_stat_activity
           where query like '%for no key update%' and pid <> pg_backend_pid()`,
        );
        return (await Promise.all(rows.map((r) => isWaitingOnLock(t.pool, r.pid)))).some(Boolean);
      };
      await waitUntil(async () => settled || (await waiting()));
      assert.equal(settled, false, 'the decision should wait for the other transaction');
      // Meanwhile she is demoted by the transaction holding her row.
      await other.query(`delete from public.user_categories where user_id = $1`, [ambassador.id]);
      await other.query(`update public.users set role = 'member' where user_id = $1`, [
        ambassador.id,
      ]);
      await other.query('commit');
      const res = await racing;
      assert.equal(res.status, 409, 'not an ambassador any more');
      assert.deepEqual(await myCategories(), []);
    } finally {
      other.release();
    }
  });

  it('closes her waiting request when she is demoted', async () => {
    const { request } = (await ask([legal])).body;
    const res = await app.post(`/admin/members/${ambassador.id}/demote`, {}, await as(admin));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((await latest(ambassador))?.status, 'cancelled');
    assert.equal((await ask([legal])).status, 403, 'a member cannot ask');
    assert.equal((await decide(request.id, 'approve')).status, 409);
  });

  it('tells admins a request waits, and her the decision', async () => {
    const { request } = (await ask([legal])).body;
    const adminList = await app.get<{ notifications: { type: string; count: number }[] }>(
      '/me/notifications',
      await as(admin),
    );
    assert.deepEqual(
      adminList.body.notifications.map((n) => [n.type, n.count]),
      [['pending_category_requests', 1]],
    );
    await decide(request.id, 'reject', {}, otherAdmin);
    const afterDecision = await app.get<{ notifications: unknown[] }>(
      '/me/notifications',
      await as(admin),
    );
    assert.deepEqual(afterDecision.body.notifications, [], 'nothing waits any more');
    const hers = await app.get<{ notifications: { type: string }[] }>(
      '/me/notifications',
      await as(ambassador),
    );
    assert.deepEqual(
      hers.body.notifications.map((n) => n.type),
      ['category_request_rejected'],
    );
  });
});
