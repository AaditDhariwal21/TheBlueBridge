import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import { sql } from 'kysely';

import type { NotificationType } from '../../src/db/schema.ts';
import type { NotificationDto } from '../../src/features/notifications/notifications.service.ts';
import {
  createTestDatabase,
  isWaitingOnLock,
  skipWithoutDatabase,
  waitUntil,
  type TestDatabase,
} from '../support/database.ts';
import { createFakeIdentity } from '../support/fakeIdentity.ts';
import {
  applicationInput,
  categoryId,
  insertBlog,
  insertComment,
  insertTopic,
  insertUser,
  uniqueEmail,
  type TestUser,
} from '../support/fixtures.ts';
import { startTestApp, type TestApp } from '../support/testApp.ts';
import { createTokenKit } from '../support/tokens.ts';

interface Page {
  notifications: NotificationDto[];
  nextCursor: string | null;
}

/**
 * In-app notifications: who hears about what, aggregation while unread (and under
 * concurrency), marking exactly what was shown as read, admin queues that never go stale,
 * removed targets, the purge, and that a failed notification never fails the action.
 */
describe('notifications', { skip: skipWithoutDatabase }, () => {
  let t: TestDatabase;
  let app: TestApp;
  let tokens: Awaited<ReturnType<typeof createTokenKit>>;
  let tech: string;
  let finance: string;
  let admin: TestUser;
  let otherAdmin: TestUser;
  let author: TestUser;
  let reader: TestUser;
  let otherReader: TestUser;
  let techAmb: TestUser;
  let financeAmb: TestUser;
  let blog: string;
  let techTopic: string;

  before(async () => {
    t = await createTestDatabase();
    tokens = await createTokenKit();
    tech = await categoryId(t.db, 'Tech');
    finance = await categoryId(t.db, 'Finance');
  });
  after(async () => {
    await t.drop();
  });
  beforeEach(async () => {
    await t.reset();
    admin = await insertUser(t.db, { role: 'admin', name: 'Root Admin' });
    otherAdmin = await insertUser(t.db, { role: 'admin', name: 'Other Admin', referredBy: admin });
    author = await insertUser(t.db, { name: 'Asha Author', referredBy: admin });
    reader = await insertUser(t.db, { name: 'Rhea Reader', referredBy: admin });
    otherReader = await insertUser(t.db, { name: 'Ojas Reader', referredBy: admin });
    techAmb = await insertUser(t.db, {
      role: 'ambassador',
      categories: ['Tech'],
      name: 'Tara Tech',
      referredBy: admin,
    });
    financeAmb = await insertUser(t.db, {
      role: 'ambassador',
      categories: ['Finance'],
      name: 'Fiza Finance',
      referredBy: admin,
    });
    blog = await insertBlog(t.db, { authorId: author.id, categoryIds: [tech], title: 'On craft' });
    techTopic = await insertTopic(t.db, {
      categoryId: tech,
      createdBy: admin.id,
      title: 'Ask Tech',
    });
    app = await startTestApp({
      db: t.db,
      verifyAccessToken: tokens.verifyAccessToken,
      identity: createFakeIdentity(t.db).identity,
    });
  });
  afterEach(async () => {
    await app.close();
  });

  const as = (user: TestUser) => tokens.sign(user.id);
  const comment = async (user: TestUser, blogId: string, parentId: string | null = null) => {
    const res = await app.post<{ comment: { id: string } }>(
      `/blogs/${blogId}/comments`,
      { body: 'Some words', parentId },
      await as(user),
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.comment.id;
  };
  const ask = async (user: TestUser, visibility: 'public' | 'private' = 'public') => {
    const res = await app.post<{ query: { id: string } }>(
      '/queries',
      { topicId: techTopic, visibility, body: 'A secret question' },
      await as(user),
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.query.id;
  };
  const reply = async (user: TestUser, queryId: string, parentId: string | null = null) => {
    const res = await app.post<{ reply: { id: string } }>(
      `/queries/${queryId}/replies`,
      { body: 'A secret answer', parentId },
      await as(user),
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.reply.id;
  };
  const removeCategories = (user: TestUser) =>
    t.db.deleteFrom('user_categories').where('user_id', '=', user.id).execute();
  const list = async (user: TestUser) => {
    const res = await app.get<Page>('/me/notifications?include=queries', await as(user));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.notifications;
  };
  const unread = async (user: TestUser) =>
    (
      await app.get<{ count: number }>(
        '/me/notifications/unread-count?include=queries',
        await as(user),
      )
    ).body.count;
  const markRead = async (user: TestUser, shown: NotificationDto[]) =>
    app.post<{ count: number }>(
      '/me/notifications/read?include=queries',
      { notifications: shown.map(({ id, version }) => ({ id, version })) },
      await as(user),
    );
  const types = (items: NotificationDto[]) => items.map((n) => `${n.type}:${n.count}`).sort();
  const rowCount = async (type: NotificationType) =>
    (
      await t.db
        .selectFrom('notifications')
        .select(sql<number>`count(*)::int`.as('n'))
        .where('type', '=', type)
        .executeTakeFirstOrThrow()
    ).n;

  /* ------------------------------------------------------------------ comments */

  it('tells a blog’s author about comments, folded into one unread notification', async () => {
    await comment(reader, blog);
    await comment(otherReader, blog);
    await comment(reader, blog);

    const [only, ...rest] = await list(author);
    assert.deepEqual(rest, []);
    assert.equal(only?.type, 'blog_comment');
    assert.equal(only.count, 3);
    assert.equal(only.read, false);
    assert.equal(only.available, true);
    assert.deepEqual(only.target, {
      kind: 'blog',
      blogId: blog,
      blogTitle: 'On craft',
      commentId: null,
    });
    assert.equal(await unread(author), 1);
    // Notification text is built from the type, count and title: no comment text is sent.
    assert.equal(JSON.stringify(only).includes('Some words'), false);
  });

  it('never tells people about their own comments', async () => {
    await comment(author, blog);
    const first = await comment(reader, blog);
    await comment(reader, blog, first); // replying to herself
    assert.deepEqual(types(await list(reader)), []);
    assert.deepEqual(types(await list(author)), ['blog_comment:2']);
  });

  it('starts a fresh notification once the unread one has been read', async () => {
    await comment(reader, blog);
    await comment(reader, blog);
    const shown = await list(author);
    assert.equal((await markRead(author, shown)).body.count, 0);

    await comment(otherReader, blog);
    const after = await list(author);
    assert.deepEqual(
      after.map((n) => [n.count, n.read]),
      [
        [1, false],
        [2, true],
      ],
    );
    assert.equal(await unread(author), 1);
  });

  it('counts every one of many simultaneous comments in a single row', async () => {
    const commenters = [reader, otherReader, techAmb, financeAmb, otherAdmin];
    await Promise.all(commenters.flatMap((user) => [comment(user, blog), comment(user, blog)]));
    const [only, ...rest] = await list(author);
    assert.deepEqual(rest, []);
    assert.equal(only?.count, 10);
    assert.equal(await rowCount('blog_comment'), 1);
  });

  it('waits for a concurrent first event and folds into its row (the index arbitrates)', async () => {
    // Another transaction has written the first unread row but not committed yet.
    const other = await t.pool.connect();
    try {
      await other.query('begin');
      await other.query(
        `insert into public.notifications (recipient_id, type, actor_id, blog_id)
         values ($1, 'blog_comment', $2, $3)`,
        [author.id, otherReader.id, blog],
      );
      let settled = false;
      const racing = comment(reader, blog).finally(() => {
        settled = true;
      });
      const waiting = async () => {
        const { rows } = await t.pool.query<{ pid: number }>(
          `select pid from pg_stat_activity
           where query like '%insert into "notifications"%' and pid <> pg_backend_pid()`,
        );
        return (await Promise.all(rows.map((r) => isWaitingOnLock(t.pool, r.pid)))).some(Boolean);
      };
      await waitUntil(async () => settled || (await waiting()));
      assert.equal(settled, false, 'the second event should wait for the first to commit');

      await other.query('commit');
      await racing;
      const [only, ...rest] = await list(author);
      assert.deepEqual(rest, []);
      assert.equal(only?.count, 2);
    } finally {
      other.release();
    }
  });

  it('tells the author replied to, and the blog’s author, once each', async () => {
    const top = await comment(reader, blog);
    await comment(otherReader, blog, top);
    assert.deepEqual(types(await list(reader)), ['comment_reply:1']);
    assert.deepEqual(types(await list(author)), ['blog_comment:2']);
    const [replied] = await list(reader);
    assert.deepEqual(replied?.target, {
      kind: 'blog',
      blogId: blog,
      blogTitle: 'On craft',
      commentId: top,
    });

    // The blog's author replying to a comment on her blog: the commenter hears it once.
    await comment(author, blog, top);
    assert.deepEqual(types(await list(reader)), ['comment_reply:2']);
    // Someone replying to the blog author's own comment: one notification, the reply.
    const authorsComment = await comment(author, blog);
    await comment(otherReader, blog, authorsComment);
    assert.deepEqual(types(await list(author)), ['blog_comment:2', 'comment_reply:1']);
  });

  /* ------------------------------------------------------------------- queries */

  it('tells a topic’s ambassadors about new queries, folded per topic, private ones apart', async () => {
    await ask(reader);
    await ask(otherReader);
    await ask(reader, 'private');
    assert.deepEqual(types(await list(techAmb)), ['new_private_query:1', 'new_query:2']);
    // Other categories' ambassadors, members and admins hear nothing.
    for (const user of [financeAmb, author, admin]) assert.deepEqual(types(await list(user)), []);

    // An ambassador asking in her own category is not told about her own query.
    await ask(techAmb);
    await ask(techAmb, 'private');
    assert.deepEqual(types(await list(techAmb)), ['new_private_query:1', 'new_query:2']);
    const items = await list(techAmb);
    const category = { id: tech, name: 'Tech', color: 'blue' };
    assert.deepEqual(
      items.map((n) => n.target),
      [
        { kind: 'topic', topicId: techTopic, category },
        { kind: 'topic', topicId: techTopic, category },
      ],
    );
    // Never any text of a query.
    assert.equal(JSON.stringify(items).includes('secret'), false);
  });

  it('skips ambassadors who are no longer approved, in one statement for all', async () => {
    const second = await insertUser(t.db, { role: 'ambassador', categories: ['Tech'] });
    const suspended = await insertUser(t.db, {
      role: 'ambassador',
      categories: ['Tech'],
      status: 'suspended',
    });
    await ask(reader, 'private');
    assert.deepEqual(types(await list(second)), ['new_private_query:1']);
    const forSuspended = await t.db
      .selectFrom('notifications')
      .select('notification_id')
      .where('recipient_id', '=', suspended.id)
      .execute();
    assert.deepEqual(forSuspended, []);
  });

  it('tells the asker about replies to her query, and an answerer about replies to her answer', async () => {
    for (const visibility of ['public', 'private'] as const) {
      await t.db.deleteFrom('notifications').execute();
      const query = await ask(reader, visibility);
      const answer = await reply(techAmb, query);
      assert.deepEqual(types(await list(reader)), ['query_reply:1']);
      const [item] = await list(reader);
      assert.deepEqual(item?.target, {
        kind: 'query',
        queryId: query,
        visibility,
        category: { id: tech, name: 'Tech', color: 'blue' },
        replyId: null,
      });
      assert.equal(JSON.stringify(item).includes('secret'), false);

      await reply(reader, query, answer); // the asker answers the ambassador
      assert.deepEqual(types(await list(techAmb)), [
        'answer_reply:1',
        `new_${visibility === 'private' ? 'private_' : ''}query:1`,
      ]);
      assert.deepEqual(types(await list(reader)), ['query_reply:1']);
      const replied = (await list(techAmb)).find((n) => n.type === 'answer_reply');
      assert.equal(replied?.target?.kind === 'query' && replied.target.replyId, answer);

      await reply(admin, query, answer); // a reply deep in her query's thread
      assert.deepEqual(types(await list(reader)), ['query_reply:2']);
      assert.equal((await list(techAmb)).find((n) => n.type === 'answer_reply')?.count, 2);
    }
  });

  it('tells nobody about a private query they may no longer see, and hides what they had', async () => {
    const query = await ask(reader, 'private');
    const answer = await reply(techAmb, query);
    assert.deepEqual(types(await list(techAmb)), ['new_private_query:1']);
    assert.equal(await unread(techAmb), 1);

    // The ambassador loses Tech: the notification is hidden, and not counted, at once.
    await removeCategories(techAmb);
    assert.deepEqual(await list(techAmb), []);
    assert.equal(await unread(techAmb), 0);

    // A reply to her answer is not even written for her.
    await reply(reader, query, answer);
    const forHer = await t.db
      .selectFrom('notifications')
      .select('type')
      .where('recipient_id', '=', techAmb.id)
      .execute();
    assert.deepEqual(
      forHer.map((n) => n.type),
      ['new_private_query'],
    );

    // Given Tech back, she sees it again; suspended, she does not.
    await t.db
      .insertInto('user_categories')
      .values({ user_id: techAmb.id, cat_id: tech })
      .execute();
    assert.deepEqual(types(await list(techAmb)), ['new_private_query:1']);
    await t.db
      .updateTable('users')
      .set({ status: 'suspended' })
      .where('user_id', '=', techAmb.id)
      .execute();
    assert.deepEqual(await list(techAmb), []);
    assert.equal(await unread(techAmb), 0);
  });

  it('keeps a public query’s notifications for everyone who received them', async () => {
    const query = await ask(reader);
    const answer = await reply(techAmb, query);
    await removeCategories(techAmb);
    await reply(reader, query, answer);
    assert.deepEqual(types(await list(techAmb)), ['answer_reply:1', 'new_query:1']);
  });

  /* ------------------------------------------------------------------- reading */

  it('marks only what was shown, and only as it was shown', async () => {
    await comment(reader, blog);
    const shown = await list(author);
    await comment(otherReader, blog); // folds into the shown row after it was fetched

    const res = await markRead(author, shown);
    assert.equal(res.status, 200);
    assert.equal(res.body.count, 1, 'the changed row stays unread');
    const [row] = await list(author);
    assert.deepEqual([row?.count, row?.read], [2, false]);

    assert.equal((await markRead(author, await list(author))).body.count, 0);
  });

  it('shows notifications about Queries only to clients that ask for them', async () => {
    const queryId = await ask(author, 'private');
    await reply(techAmb, queryId);
    await comment(reader, blog);
    const types = async (user: TestUser, query: string) => {
      const res = await app.get<Page>(`/me/notifications${query}`, await as(user));
      assert.equal(res.status, 200);
      const count = await app.get<{ count: number }>(
        `/me/notifications/unread-count${query}`,
        await as(user),
      );
      return [res.body.notifications.map((n) => n.type), count.body.count] as const;
    };
    // A tab opened before Queries shipped: nothing it can't show.
    assert.deepEqual(await types(author, ''), [['blog_comment'], 1]);
    assert.deepEqual(await types(techAmb, ''), [[], 0]);
    assert.deepEqual(await types(author, '?include=queries'), [['blog_comment', 'query_reply'], 2]);
    assert.deepEqual(await types(techAmb, '?include=queries'), [['new_private_query'], 1]);
    for (const query of ['?include=all', '?include=queries&x=1']) {
      assert.equal((await app.get(`/me/notifications${query}`, await as(author))).status, 400);
      const count = await app.get(`/me/notifications/unread-count${query}`, await as(author));
      assert.equal(count.status, 400);
    }
  });

  it('never reads or marks anyone else’s notifications', async () => {
    await comment(reader, blog);
    const theirs = await list(author);
    assert.deepEqual(await list(reader), []);

    assert.equal((await markRead(reader, theirs)).status, 200);
    assert.equal(await unread(author), 1, 'still unread for its owner');
  });

  it('validates what is marked and needs a signed-in account', async () => {
    assert.equal((await app.get('/me/notifications')).status, 401);
    assert.equal((await app.get('/me/notifications/unread-count')).status, 401);
    assert.equal((await app.post('/me/notifications/read', { notifications: [] })).status, 401);
    const token = await as(reader);
    for (const body of [
      {},
      { notifications: [] },
      { notifications: [{ id: 'nope', version: 'x' }] },
      { notifications: 'all' },
    ]) {
      assert.equal((await app.post('/me/notifications/read', body, token)).status, 400);
    }
  });

  it('pages from newest activity to oldest', async () => {
    const blogs = await Promise.all(
      [1, 2, 3, 4, 5].map((i) =>
        insertBlog(t.db, { authorId: author.id, categoryIds: [tech], title: `Blog ${i}` }),
      ),
    );
    for (const id of blogs) await comment(reader, id);
    const token = await as(author);
    const first = await app.get<Page>('/me/notifications?limit=2', token);
    const second = await app.get<Page>(
      `/me/notifications?limit=2&cursor=${first.body.nextCursor ?? ''}`,
      token,
    );
    const third = await app.get<Page>(
      `/me/notifications?limit=2&cursor=${second.body.nextCursor ?? ''}`,
      token,
    );
    const titles = [
      ...first.body.notifications,
      ...second.body.notifications,
      ...third.body.notifications,
    ].map((n) => (n.target?.kind === 'blog' ? n.target.blogTitle : null));
    assert.deepEqual(titles, ['Blog 5', 'Blog 4', 'Blog 3', 'Blog 2', 'Blog 1']);
    assert.equal(third.body.nextCursor, null);
  });

  /* ------------------------------------------------------------ removed targets */

  it('shows a removed blog or comment as no longer available, without its title', async () => {
    const top = await comment(reader, blog);
    await comment(otherReader, blog, top);
    await t.db
      .updateTable('comments')
      .set({ deleted_at: new Date(), deleted_by: admin.id })
      .where('comment_id', '=', top)
      .execute();
    const [reply] = await list(reader);
    assert.deepEqual([reply?.available, reply?.target], [false, null]);

    await app.del(`/blogs/${blog}`, await as(admin));
    const [onBlog] = await list(author);
    assert.deepEqual([onBlog?.available, onBlog?.target], [false, null]);
    assert.equal(JSON.stringify(onBlog).includes('On craft'), false);
  });

  it('shows a removed query, reply or topic as no longer available', async () => {
    const query = await ask(reader, 'private');
    const answer = await reply(techAmb, query);
    await reply(reader, query, answer);
    const adminToken = await as(admin);
    assert.equal((await app.del(`/queries/${query}/replies/${answer}`, adminToken)).status, 204);
    const [onAnswer] = (await list(techAmb)).filter((n) => n.type === 'answer_reply');
    assert.deepEqual([onAnswer?.available, onAnswer?.target], [false, null]);

    assert.equal((await app.del(`/queries/${query}`, adminToken)).status, 204);
    const [onQuery] = await list(reader);
    assert.deepEqual([onQuery?.available, onQuery?.target], [false, null]);

    assert.equal((await app.del(`/admin/query-topics/${techTopic}`, adminToken)).status, 204);
    const [onTopic] = (await list(techAmb)).filter((n) => n.type === 'new_private_query');
    assert.deepEqual([onTopic?.available, onTopic?.target], [false, null]);
  });

  it('goes when the purge removes its target for good', async () => {
    await comment(reader, blog);
    await app.del(`/blogs/${blog}`, await as(admin));
    await sql`update public.blogs set deleted_at = now() - interval '31 days' where blog_id = ${blog}`.execute(
      t.db,
    );
    await sql`select public.purge_soft_deleted()`.execute(t.db);
    assert.deepEqual(await list(author), []);
  });

  it('purges read notifications 60 days after their last event, and keeps unread ones', async () => {
    await comment(reader, blog);
    const old = await insertBlog(t.db, { authorId: author.id, categoryIds: [tech] });
    await comment(reader, old);
    const [, oldest] = await list(author);
    assert.ok(oldest);
    await markRead(author, [oldest]);
    await sql`update public.notifications set created_at = now() - interval '61 days', updated_at = now() - interval '61 days'`.execute(
      t.db,
    );
    const { rows } = await sql<{
      n: number;
    }>`select public.purge_read_notifications() as n`.execute(t.db);
    assert.equal(rows[0]?.n, 1);
    assert.deepEqual(types(await list(author)), ['blog_comment:1']);
  });

  /* --------------------------------------------------- account and role changes */

  it('tells applicants about decisions, and members about role changes', async () => {
    const applicant = await insertUser(t.db, { status: 'pending', referredBy: admin });
    const adminToken = await as(admin);
    await app.post(`/admin/members/${applicant.id}/approve`, {}, adminToken);
    assert.deepEqual(types(await list(applicant)), ['application_approved:1']);

    const rejected = await insertUser(t.db, { status: 'pending', referredBy: admin });
    await app.post(`/admin/members/${rejected.id}/reject`, { note: 'Not yet' }, adminToken);
    assert.deepEqual(types(await list(rejected)), ['application_rejected:1']);

    await app.post(
      `/admin/members/${reader.id}/promote`,
      { categoryIds: [finance], weeklyHours: '3_5' },
      adminToken,
    );
    await app.post(`/admin/members/${techAmb.id}/demote`, {}, adminToken);
    assert.deepEqual(types(await list(reader)), ['promoted:1']);
    assert.deepEqual(types(await list(techAmb)), ['demoted:1']);
    // Nothing about the admin who acted is sent.
    const [promoted] = await list(reader);
    assert.equal(JSON.stringify(promoted).includes(admin.id), false);
  });

  /* ----------------------------------------------------------------- admin queues */

  it('keeps the admins’ "profiles waiting" live as other admins decide', async () => {
    const signUp = async () => {
      const email = uniqueEmail();
      const res = await app.post('/auth/signup', {
        ...applicationInput({}),
        referralCode: reader.code,
        email,
        password: 'a-good-password',
      });
      assert.equal(res.status, 202, JSON.stringify(res.body));
      const row = await t.db
        .selectFrom('users')
        .innerJoin('auth.users as au', 'au.id', 'users.user_id')
        .select('users.user_id')
        .where('au.email', '=', email)
        .executeTakeFirstOrThrow();
      return row.user_id;
    };
    const first = await signUp();
    const second = await signUp();
    assert.deepEqual(types(await list(admin)), ['pending_profiles:2']);
    assert.deepEqual(types(await list(otherAdmin)), ['pending_profiles:2']);
    assert.equal(await unread(admin), 1);
    // Not for anyone else.
    assert.deepEqual(types(await list(techAmb)), []);

    // The other admin decides one: the count drops for everyone at once.
    await app.post(`/admin/members/${first}/approve`, {}, await as(otherAdmin));
    assert.deepEqual(types(await list(admin)), ['pending_profiles:1']);

    // Admin reads it; the last one is decided: it disappears from the list and the bell.
    await markRead(admin, await list(admin));
    await app.post(`/admin/members/${second}/reject`, { note: 'No' }, await as(otherAdmin));
    assert.deepEqual(await list(admin), []);
    assert.equal(await unread(otherAdmin), 0, 'nothing waits, so nothing to count');
  });

  it('marks the queue unread again when a new application arrives (reapply)', async () => {
    const applicant = await insertUser(t.db, { status: 'rejected', referredBy: admin });
    const res = await app.post('/me/reapply', applicationInput({}), await as(applicant));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(types(await list(admin)), ['pending_profiles:1']);
    await markRead(admin, await list(admin));
    assert.equal(await unread(admin), 0);

    const another = await insertUser(t.db, { status: 'rejected', referredBy: admin });
    await app.post('/me/reapply', applicationInput({}), await as(another));
    const [queue] = await list(admin);
    assert.deepEqual([queue?.count, queue?.read], [2, false]);
    assert.equal(await rowCount('pending_profiles'), 2, 'one standing row per admin');
  });

  /* ------------------------------------------------------------- failure isolation */

  it('never fails or undoes the action when a notification cannot be written', async () => {
    await sql`alter table public.notifications
      add constraint test_refuse check (type <> 'blog_comment') not valid`.execute(t.db);
    try {
      const id = await comment(reader, blog);
      const saved = await t.db
        .selectFrom('comments')
        .select('comment_id')
        .where('comment_id', '=', id)
        .executeTakeFirst();
      assert.ok(saved, 'the comment stands');
      assert.deepEqual(await list(author), []);
    } finally {
      await sql`alter table public.notifications drop constraint test_refuse`.execute(t.db);
    }
  });

  /* ------------------------------------------------------------------ database */

  it('enforces one unread row per target and the target each type needs', async () => {
    const insert = (values: Record<string, unknown>) =>
      t.db
        .insertInto('notifications')
        .values({ recipient_id: author.id, type: 'blog_comment', blog_id: blog, ...values })
        .execute();
    await insert({});
    await assert.rejects(insert({}), { constraint: 'notifications_unread_key' });
    await assert.rejects(insert({ blog_id: null }), { constraint: 'notifications_target_check' });
    await assert.rejects(insert({ actor_id: author.id, read_at: new Date() }), {
      constraint: 'notifications_not_own_action_check',
    });
    // A read row does not block a new unread one.
    await t.db.updateTable('notifications').set({ read_at: new Date() }).execute();
    await insert({});
    const parent = await insertComment(t.db, { blogId: blog, authorId: reader.id });
    await assert.rejects(insert({ type: 'comment_reply' }), {
      constraint: 'notifications_target_check',
    });
    await insert({ type: 'comment_reply', comment_id: parent });
  });
});
