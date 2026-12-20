import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import type { QueryVisibility } from '../../src/db/schema.ts';
import type { NotificationDto } from '../../src/features/notifications/notifications.service.ts';
import type {
  QueryActivityDto,
  QueryDto,
  QueryReplyDto,
} from '../../src/features/queries/queries.dto.ts';
import type { QueryTopicDto } from '../../src/features/queries/queries.service.ts';
import { createTestDatabase, skipWithoutDatabase, type TestDatabase } from '../support/database.ts';
import {
  categoryId,
  insertQuery,
  insertReply,
  insertTopic,
  insertUser,
  type TestUser,
} from '../support/fixtures.ts';
import { startTestApp, type TestApp } from '../support/testApp.ts';
import { createTokenKit } from '../support/tokens.ts';

/**
 * Queries through the API: who sees and does what with public and private queries, what the
 * tabs and filters return, how a query's status follows its answers, and what never leaves the
 * private audience (lists, activity, notifications, the blog feed). Rules:
 * server/src/policies/permissions.ts (canViewQuery, canReplyToQuery, canModerateQuery).
 */

type Role = 'visitor' | 'pending' | 'member' | 'author' | 'topicAmb' | 'otherAmb' | 'admin';
const ROLES: readonly Role[] = [
  'visitor',
  'pending',
  'member',
  'author',
  'topicAmb',
  'otherAmb',
  'admin',
];

interface Expected {
  /** Whether the query shows in its tab; a status when the tab itself is refused. */
  list: boolean | number;
  open: number;
  /** A direct answer (or, for the author, a follow-up) to the query. */
  answer: number;
  /** A reply under the topic ambassador's answer. */
  reply: number;
  delete: number;
  /** Whether they hear about the query: when it is asked, or when it is answered. */
  notify: boolean;
}

const row = (
  list: Expected['list'],
  open: number,
  answer: number,
  reply: number,
  del: number,
  notify: boolean,
): Expected => ({ list, open, answer, reply, delete: del, notify });

/**
 * The matrix. A private query someone may not see answers exactly as a missing one (404), on
 * every route. Sign-in (401) and approval (403) are checked before the query is looked up, so
 * they reveal nothing either.
 */
const MATRIX: Record<QueryVisibility, Record<Role, Expected>> = {
  public: {
    visitor: row(401, 401, 401, 401, 401, false),
    pending: row(true, 200, 403, 403, 403, false),
    member: row(true, 200, 403, 403, 403, false),
    author: row(true, 200, 201, 201, 403, true),
    topicAmb: row(true, 200, 201, 201, 204, true),
    otherAmb: row(true, 200, 403, 403, 403, false),
    admin: row(true, 200, 201, 201, 204, false),
  },
  private: {
    visitor: row(401, 401, 401, 401, 401, false),
    pending: row(false, 404, 403, 403, 403, false),
    member: row(false, 404, 404, 404, 404, false),
    author: row(true, 200, 201, 201, 403, true),
    topicAmb: row(true, 200, 201, 201, 204, true),
    otherAmb: row(false, 404, 404, 404, 404, false),
    admin: row(true, 200, 201, 201, 204, false),
  },
};

const SECRET = 'Zephyrine salary negotiation details';

interface QueriesPage {
  queries: QueryDto[];
  nextCursor: string | null;
}
interface ThreadBody {
  query: QueryDto;
  replies: QueryReplyDto[];
}
interface ActivityPage {
  items: QueryActivityDto[];
  nextCursor: string | null;
}
interface NotificationsPage {
  notifications: NotificationDto[];
}

describe('queries', { skip: skipWithoutDatabase }, () => {
  let t: TestDatabase;
  let app: TestApp;
  let tokens: Awaited<ReturnType<typeof createTokenKit>>;
  let tech: string;
  let legal: string;
  let users: Record<Exclude<Role, 'visitor'>, TestUser>;
  let techTopic: string;
  let legalTopic: string;

  before(async () => {
    t = await createTestDatabase();
    tokens = await createTokenKit();
    tech = await categoryId(t.db, 'Tech');
    legal = await categoryId(t.db, 'Legal');
  });
  after(async () => {
    await t.drop();
  });
  beforeEach(async () => {
    await t.reset();
    const admin = await insertUser(t.db, { role: 'admin', name: 'Admin' });
    users = {
      admin,
      pending: await insertUser(t.db, { status: 'pending', name: 'Pending' }),
      member: await insertUser(t.db, { name: 'Member', referredBy: admin }),
      author: await insertUser(t.db, { name: 'Asha Author', referredBy: admin }),
      topicAmb: await insertUser(t.db, {
        role: 'ambassador',
        categories: ['Tech'],
        name: 'Tara Tech',
        referredBy: admin,
      }),
      otherAmb: await insertUser(t.db, {
        role: 'ambassador',
        categories: ['Legal'],
        name: 'Lila Legal',
        referredBy: admin,
      }),
    };
    techTopic = await insertTopic(t.db, { categoryId: tech, createdBy: admin.id, title: 'Tech' });
    legalTopic = await insertTopic(t.db, {
      categoryId: legal,
      createdBy: admin.id,
      title: 'Legal',
    });
    app = await startTestApp({ db: t.db, verifyAccessToken: tokens.verifyAccessToken });
  });
  afterEach(async () => {
    await app.close();
  });

  const tokenOf = async (role: Role) =>
    role === 'visitor' ? undefined : tokens.sign(users[role].id);
  const as = (user: TestUser) => tokens.sign(user.id);

  async function ask(
    user: TestUser,
    visibility: QueryVisibility,
    topicId = techTopic,
    body = SECRET,
  ): Promise<string> {
    const res = await app.post<{ query: QueryDto }>(
      '/queries',
      { topicId, visibility, body },
      await as(user),
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.query.id;
  }

  async function answer(user: TestUser, queryId: string, parentId: string | null = null) {
    const res = await app.post<{ reply: QueryReplyDto }>(
      `/queries/${queryId}/replies`,
      { body: `${SECRET}: an answer`, parentId },
      await as(user),
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.reply.id;
  }

  async function tab(user: TestUser, query: string): Promise<QueriesPage> {
    const res = await app.get<QueriesPage>(`/queries?${query}`, await as(user));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  }
  const ids = (page: QueriesPage) => page.queries.map((q) => q.id);

  async function statusOf(queryId: string): Promise<string> {
    const res = await app.get<ThreadBody>(`/queries/${queryId}`, await as(users.admin));
    assert.equal(res.status, 200);
    return res.body.query.status;
  }

  /* ------------------------------------------------------------------- matrix */

  for (const visibility of ['public', 'private'] as const) {
    for (const role of ROLES) {
      it(`${visibility} query, ${role}: list, open, answer, reply, delete, notify`, async () => {
        const want = MATRIX[visibility][role];
        const queryId = await ask(users.author, visibility);
        const answerId = await answer(users.topicAmb, queryId);
        const token = await tokenOf(role);
        const got: Partial<Expected> = {};

        const listed = await app.get<QueriesPage>(`/queries?visibility=${visibility}`, token);
        const byTopic = await app.get<QueriesPage>(
          `/queries?visibility=${visibility}&topicId=${techTopic}`,
          token,
        );
        if (listed.status === 200) {
          got.list = ids(listed.body).includes(queryId);
          assert.equal(ids(byTopic.body).includes(queryId), got.list, 'topic filter agrees');
        } else {
          got.list = listed.status;
          assert.equal(byTopic.status, listed.status);
        }

        const opened = await app.get<ThreadBody>(`/queries/${queryId}`, token);
        got.open = opened.status;
        if (opened.status !== 200) {
          assert.equal(opened.body.query, undefined);
          assert.ok(!JSON.stringify(opened.body).includes(SECRET), 'no text in the refusal');
        }

        if (role === 'visitor') got.notify = false;
        else {
          const res = await app.get<NotificationsPage>('/me/notifications?include=queries', token);
          assert.equal(res.status, 200);
          const about = res.body.notifications.filter(
            ({ target }) =>
              (target?.kind === 'query' && target.queryId === queryId) ||
              (target?.kind === 'topic' && target.topicId === techTopic),
          );
          got.notify = about.length > 0;
          assert.ok(!JSON.stringify(res.body).includes(SECRET), 'no text in notifications');
          const unread = await app.get<{ count: number }>(
            '/me/notifications/unread-count?include=queries',
            token,
          );
          assert.equal(unread.body.count, about.length);
        }

        const body = { body: 'Following up with more detail.' };
        got.answer = (await app.post(`/queries/${queryId}/replies`, body, token)).status;
        got.reply = (
          await app.post(`/queries/${queryId}/replies`, { ...body, parentId: answerId }, token)
        ).status;
        got.delete = (await app.del(`/queries/${queryId}`, token)).status;

        assert.deepEqual(got, want);
      });
    }
  }

  it('answers a private query someone may not see exactly as a missing one, on every route', async () => {
    const queryId = await ask(users.author, 'private');
    const answerId = await answer(users.topicAmb, queryId);
    const missing = '00000000-0000-4000-8000-000000000000';
    const token = await as(users.member);
    for (const id of [queryId, missing]) {
      const responses = [
        await app.get(`/queries/${id}`, token),
        await app.post(`/queries/${id}/replies`, { body: 'Hello' }, token),
        await app.del(`/queries/${id}`, token),
        await app.del(`/queries/${id}/replies/${answerId}`, token),
      ];
      for (const res of responses) {
        assert.equal(res.status, 404);
        const { error } = res.body as { error: { code: string; message: string } };
        assert.deepEqual(
          [error.code, error.message],
          ['NOT_FOUND', 'This query doesn’t exist or was removed.'],
        );
      }
    }
    for (const id of ['not-a-uuid', '1']) {
      assert.equal((await app.get(`/queries/${id}`, token)).status, 404);
    }
  });

  /* --------------------------------------------------------------------- tabs */

  it('shows each person the private queries she may see, and only those', async () => {
    const memberTech = await ask(users.member, 'private');
    const authorLegal = await ask(users.author, 'private', legalTopic);
    const techAmbLegal = await ask(users.topicAmb, 'private', legalTopic);
    const publicOne = await ask(users.author, 'public');
    const sorted = (list: string[]) => [...list].sort();
    const privateTab = async (user: TestUser) => sorted(ids(await tab(user, 'visibility=private')));

    assert.deepEqual(await privateTab(users.member), [memberTech]);
    assert.deepEqual(await privateTab(users.author), [authorLegal]);
    // The Tech ambassador: Tech's private queries, and her own anywhere.
    assert.deepEqual(await privateTab(users.topicAmb), sorted([memberTech, techAmbLegal]));
    // The Legal ambassador: Legal's private queries, whoever asked them.
    assert.deepEqual(await privateTab(users.otherAmb), sorted([authorLegal, techAmbLegal]));
    assert.deepEqual(
      await privateTab(users.admin),
      sorted([memberTech, authorLegal, techAmbLegal]),
    );
    assert.deepEqual(await privateTab(users.pending), []);
    // Public tab: everyone signed in, and nothing private in it.
    for (const user of [users.pending, users.member, users.admin]) {
      assert.deepEqual(ids(await tab(user, 'visibility=public')), [publicOne]);
      assert.deepEqual(ids(await tab(user, '')), [publicOne]);
    }
    // Visitors see no queries at all, not even a list of topics.
    for (const path of ['/queries', '/queries?visibility=private', '/query-topics']) {
      assert.equal((await app.get(path)).status, 401, path);
    }
  });

  it('counts each topic’s queries, private ones only for those who may see them', async () => {
    await ask(users.author, 'public');
    await ask(users.author, 'private');
    await ask(users.author, 'private');
    await ask(users.member, 'private');
    const removed = await ask(users.member, 'public');
    await app.del(`/queries/${removed}`, await as(users.admin));

    const counts = async (user: TestUser) => {
      const res = await app.get<{ topics: QueryTopicDto[] }>('/query-topics', await as(user));
      const topic = res.body.topics.find((x) => x.id === techTopic);
      return [topic?.publicCount, topic?.privateCount];
    };
    assert.deepEqual(await counts(users.author), [1, 2]);
    assert.deepEqual(await counts(users.member), [1, 1]);
    assert.deepEqual(await counts(users.topicAmb), [1, 3]);
    assert.deepEqual(await counts(users.otherAmb), [1, 0]);
    assert.deepEqual(await counts(users.pending), [1, 0]);
    assert.deepEqual(await counts(users.admin), [1, 3]);
  });

  it('follows an ambassador’s categories, role and status as they are now', async () => {
    const queryId = await ask(users.author, 'private');
    const amb = users.otherAmb;
    const canSee = async () => (await app.get(`/queries/${queryId}`, await as(amb))).status;
    const inTab = async () => ids(await tab(amb, 'visibility=private')).includes(queryId);
    assert.deepEqual([await canSee(), await inTab()], [404, false]);

    await t.db.insertInto('user_categories').values({ user_id: amb.id, cat_id: tech }).execute();
    assert.deepEqual([await canSee(), await inTab()], [200, true]);
    await answer(amb, queryId);

    await t.db
      .updateTable('users')
      .set({ status: 'suspended' })
      .where('user_id', '=', amb.id)
      .execute();
    assert.deepEqual([await canSee(), await inTab()], [404, false]);

    // Approved again, then demoted (as the admin panel does it: categories go first).
    await t.db
      .updateTable('users')
      .set({ status: 'approved' })
      .where('user_id', '=', amb.id)
      .execute();
    assert.deepEqual([await canSee(), await inTab()], [200, true]);
    await t.db.deleteFrom('user_categories').where('user_id', '=', amb.id).execute();
    await t.db.updateTable('users').set({ role: 'member' }).where('user_id', '=', amb.id).execute();
    assert.deepEqual([await canSee(), await inTab()], [404, false]);

    // Promoted again with Tech, then Tech taken away.
    await t.db
      .updateTable('users')
      .set({ role: 'ambassador' })
      .where('user_id', '=', amb.id)
      .execute();
    await t.db.insertInto('user_categories').values({ user_id: amb.id, cat_id: tech }).execute();
    assert.equal(await canSee(), 200);
    await t.db
      .deleteFrom('user_categories')
      .where('user_id', '=', amb.id)
      .where('cat_id', '=', tech)
      .execute();
    assert.deepEqual([await canSee(), await inTab()], [404, false]);
  });

  it('filters by topic and status, newest first, a page at a time', async () => {
    const asked: string[] = [];
    for (let i = 0; i < 5; i += 1) asked.push(await ask(users.author, 'private'));
    const legalOne = await ask(users.author, 'private', legalTopic);
    await answer(users.topicAmb, asked[1] ?? '');
    await answer(users.topicAmb, asked[3] ?? '');

    const filter = async (query: string) =>
      ids(await tab(users.admin, `visibility=private&${query}`));
    assert.deepEqual(await filter(`topicId=${techTopic}`), [...asked].reverse());
    assert.deepEqual(await filter(`topicId=${legalTopic}`), [legalOne]);
    assert.deepEqual(await filter(`topicId=${techTopic}&status=answered`), [asked[3], asked[1]]);
    assert.deepEqual(await filter('status=unanswered'), [legalOne, asked[4], asked[2], asked[0]]);

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: QueriesPage = await tab(
        users.admin,
        `visibility=private&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
      );
      assert.ok(page.queries.length <= 2);
      seen.push(...ids(page));
      cursor = page.nextCursor;
    } while (cursor);
    assert.deepEqual(seen, [legalOne, ...[...asked].reverse()]);

    for (const query of ['topicId=nope', 'status=closed', 'visibility=secret', 'limit=51', 'x=1']) {
      assert.equal((await app.get(`/queries?${query}`, await as(users.admin))).status, 400, query);
    }
    const removedTopic = '00000000-0000-4000-8000-000000000000';
    assert.equal(
      (await app.get(`/queries?topicId=${removedTopic}`, await as(users.admin))).status,
      404,
    );
  });

  it('lists topics with whether an approved ambassador covers each', async () => {
    await t.db.deleteFrom('user_categories').where('user_id', '=', users.otherAmb.id).execute();
    const res = await app.get<{ topics: QueryTopicDto[] }>('/query-topics', await as(users.member));
    assert.equal(res.status, 200);
    const flags = Object.fromEntries(res.body.topics.map((x) => [x.title, x.hasAmbassadors]));
    assert.deepEqual(flags, { Legal: false, Tech: true });
    // Still open for questions; admins answer while no ambassador does.
    const queryId = await ask(users.member, 'private', legalTopic);
    await answer(users.admin, queryId);
    assert.equal(await statusOf(queryId), 'answered');
  });

  /* ------------------------------------------------------------------- status */

  it('is answered while a live answer by someone other than the asker exists', async () => {
    const queryId = await ask(users.author, 'private');
    assert.equal(await statusOf(queryId), 'unanswered');

    const followUp = await answer(users.author, queryId);
    assert.equal(await statusOf(queryId), 'unanswered', 'the asker’s own reply doesn’t count');

    const first = await answer(users.topicAmb, queryId);
    const second = await answer(users.admin, queryId, followUp);
    assert.equal(await statusOf(queryId), 'answered');

    const removeReply = async (replyId: string) =>
      app.del(`/queries/${queryId}/replies/${replyId}`, await as(users.topicAmb));
    assert.equal((await removeReply(first)).status, 204);
    assert.equal(await statusOf(queryId), 'answered', 'one answer is left');
    assert.equal((await removeReply(second)).status, 204);
    assert.equal(await statusOf(queryId), 'unanswered');
    assert.equal((await removeReply(second)).status, 404, 'already removed');

    const page = await tab(users.topicAmb, `visibility=private&status=unanswered`);
    assert.deepEqual(ids(page), [queryId]);
  });

  /* ------------------------------------------------------------------- thread */

  it('shows who answered, and keeps a removed reply only as an anonymous placeholder', async () => {
    const queryId = await ask(users.author, 'private');
    const answerId = await answer(users.topicAmb, queryId);
    const followUp = await answer(users.author, queryId, answerId);
    await answer(users.otherAmb, await ask(users.member, 'private', legalTopic));

    const thread = async () =>
      (await app.get<ThreadBody>(`/queries/${queryId}`, await as(users.author))).body;
    const first = await thread();
    assert.equal(first.query.visibility, 'private');
    assert.equal(first.query.replyCount, 2);
    assert.deepEqual(
      first.replies.map((r) => [r.id, r.parentId, r.author?.name, r.author?.role]),
      [
        [answerId, null, 'Tara Tech', 'ambassador'],
        [followUp, answerId, 'Asha Author', 'member'],
      ],
    );

    await app.del(`/queries/${queryId}/replies/${answerId}`, await as(users.admin));
    const after = await thread();
    assert.equal(after.query.replyCount, 1);
    assert.deepEqual(after.replies[0], {
      id: answerId,
      queryId,
      parentId: null,
      author: null,
      byAsker: false,
      anonymous: false,
      body: null,
      removed: true,
      createdAt: first.replies[0]?.createdAt,
    });

    // A reply can't hang from another query's reply, nor from a removed one without a thread.
    const otherQuery = await ask(users.author, 'public');
    const otherAnswer = await answer(users.topicAmb, otherQuery);
    const res = await app.post(
      `/queries/${queryId}/replies`,
      { body: 'Wrong thread', parentId: otherAnswer },
      await as(users.topicAmb),
    );
    assert.equal(res.status, 404);
    const crossDelete = await app.del(
      `/queries/${queryId}/replies/${otherAnswer}`,
      await as(users.admin),
    );
    assert.equal(crossDelete.status, 404);
    assert.equal((await thread()).replies.length, 2);
  });

  it('removes a query with its whole thread, for everyone, admins included', async () => {
    const queryId = await ask(users.author, 'public');
    await answer(users.topicAmb, queryId);
    assert.equal((await app.del(`/queries/${queryId}`, await as(users.topicAmb))).status, 204);
    for (const user of [users.author, users.topicAmb, users.admin]) {
      assert.equal((await app.get(`/queries/${queryId}`, await as(user))).status, 404);
      assert.deepEqual(ids(await tab(user, '')), []);
    }
    assert.equal(
      (await app.post(`/queries/${queryId}/replies`, { body: 'Late' }, await as(users.admin)))
        .status,
      404,
    );
    assert.equal((await app.del(`/queries/${queryId}`, await as(users.admin))).status, 404);
  });

  /* ---------------------------------------------------------------- validation */

  it('requires an explicit visibility and never takes a new one', async () => {
    const token = await as(users.member);
    const post = (body: object) => app.post('/queries', body, token);
    const missing = await post({ topicId: techTopic, body: 'Hello' });
    assert.equal(missing.status, 400);
    assert.ok(
      (missing.body as { error: { fields?: Record<string, string> } }).error.fields?.visibility,
    );
    for (const body of [
      { topicId: techTopic, body: 'Hello', visibility: 'secret' },
      { topicId: techTopic, body: 'Hello', visibility: null },
      { topicId: techTopic, body: 'Hello', visibility: 'public', status: 'answered' },
      { topicId: techTopic, body: '   ', visibility: 'public' },
      { topicId: techTopic, body: 'x'.repeat(2_001), visibility: 'public' },
      { topicId: 'nope', body: 'Hello', visibility: 'public' },
    ]) {
      assert.equal((await post(body)).status, 400, JSON.stringify(body));
    }
    const unknownTopic = await post({
      topicId: '00000000-0000-4000-8000-000000000000',
      body: 'Hello',
      visibility: 'public',
    });
    assert.equal(unknownTopic.status, 400);

    const queryId = await ask(users.member, 'private');
    const reply = await app.post(
      `/queries/${queryId}/replies`,
      { body: 'Make it public', visibility: 'public' },
      token,
    );
    assert.equal(reply.status, 400);
    for (const method of ['PATCH', 'PUT'] as const) {
      const res = await fetch(`${app.base}/queries/${queryId}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibility: 'public' }),
      });
      assert.equal(res.status, 404, method);
    }
    const thread = await app.get<ThreadBody>(`/queries/${queryId}`, token);
    assert.equal(thread.body.query.visibility, 'private');
  });

  it('marks responses as per caller and never cacheable', async () => {
    const queryId = await ask(users.author, 'private');
    const token = await as(users.author);
    for (const path of ['/queries', '/queries?visibility=private', `/queries/${queryId}`]) {
      const res = await app.get(path, token);
      assert.equal(res.headers.get('cache-control'), 'no-store', path);
      assert.match(res.headers.get('vary') ?? '', /authorization/i, path);
    }
    const activity = await app.get('/me/queries', token);
    assert.equal(activity.headers.get('cache-control'), 'no-store');
  });

  /* ------------------------------------------------------------------ activity */

  it('shows her own private queries on her account, and only public ones on her profile', async () => {
    const own = await ask(users.author, 'private');
    const open = await ask(users.author, 'public');
    const legalPrivate = await ask(users.member, 'private', legalTopic);
    const ownAnswer = await answer(users.topicAmb, own);
    const openAnswer = await answer(users.topicAmb, open);
    await answer(users.otherAmb, legalPrivate);

    const activity = async (path: string, user: TestUser) => {
      const res = await app.get<ActivityPage>(path, await as(user));
      assert.equal(res.status, 200, path);
      assert.equal(res.body.nextCursor, null);
      return res.body.items.map((item) => `${item.kind}:${item.id}:${item.visibility}`);
    };

    assert.deepEqual(await activity('/me/queries', users.author), [
      `query:${open}:public`,
      `query:${own}:private`,
    ]);
    assert.deepEqual(await activity('/me/queries', users.topicAmb), [
      `reply:${openAnswer}:public`,
      `reply:${ownAnswer}:private`,
    ]);
    // On a profile: public only, whoever looks, even the person themselves or someone who may
    // see the private ones.
    for (const viewer of [users.author, users.member, users.topicAmb, users.admin]) {
      assert.deepEqual(await activity(`/members/${users.author.id}/queries`, viewer), [
        `query:${open}:public`,
      ]);
      assert.deepEqual(await activity(`/members/${users.topicAmb.id}/queries`, viewer), [
        `reply:${openAnswer}:public`,
      ]);
    }
    assert.equal((await app.get(`/members/${users.author.id}/queries`)).status, 401);
    assert.equal(
      (await app.get(`/members/${users.author.id}/queries`, await as(users.pending))).status,
      403,
    );
    assert.equal((await app.get('/members/nope/queries', await as(users.member))).status, 404);

    // Once she loses the category, her answers to Tech's private queries leave her account too.
    await t.db.deleteFrom('user_categories').where('user_id', '=', users.topicAmb.id).execute();
    assert.deepEqual(await activity('/me/queries', users.topicAmb), [`reply:${openAnswer}:public`]);
  });

  /* ------------------------------------------------------------------- leaks */

  it('keeps queries out of the blog feed and its search', async () => {
    await ask(users.author, 'private');
    await ask(users.author, 'public');
    for (const path of ['/blogs', '/blogs?q=Zephyrine']) {
      const res = await app.get(path, await as(users.admin));
      assert.equal(res.status, 200);
      assert.ok(!JSON.stringify(res.body).includes('Zephyrine'), path);
    }
  });

  it('tells the topic’s ambassadors about a private query without its text, and nobody else', async () => {
    await ask(users.member, 'private');
    await ask(users.author, 'private');
    const types = async (user: TestUser) => {
      const res = await app.get<NotificationsPage>(
        '/me/notifications?include=queries',
        await as(user),
      );
      assert.ok(!JSON.stringify(res.body).includes(SECRET));
      return res.body.notifications.map((n) => `${n.type}:${n.count}`);
    };
    assert.deepEqual(await types(users.topicAmb), ['new_private_query:2']);
    for (const user of [users.member, users.author, users.otherAmb, users.admin, users.pending]) {
      assert.deepEqual(await types(user), [], user.name);
    }
  });

  it('seeds rows the fixtures write the same way the API does', async () => {
    // insertQuery/insertReply bypass the API; the database still sets the status.
    const queryId = await insertQuery(t.db, {
      topicId: techTopic,
      authorId: users.author.id,
      visibility: 'private',
    });
    assert.equal(await statusOf(queryId), 'unanswered');
    await insertReply(t.db, { queryId, authorId: users.topicAmb.id });
    assert.equal(await statusOf(queryId), 'answered');
  });
});
