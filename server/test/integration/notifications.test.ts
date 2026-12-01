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
  let techQueryBlog: string;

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
    techQueryBlog = await insertBlog(t.db, {
      authorId: admin.id,
      type: 'query',
      categoryIds: [tech],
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
  const list = async (user: TestUser) => {
    const res = await app.get<Page>('/me/notifications', await as(user));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.notifications;
  };
  const unread = async (user: TestUser) =>
    (await app.get<{ count: number }>('/me/notifications/unread-count', await as(user))).body.count;
  const markRead = async (user: TestUser, shown: NotificationDto[]) =>
    app.post<{ count: number }>(
      '/me/notifications/read',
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
      blogId: blog,
      blogTitle: 'On craft',
      blogType: 'discussion',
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
    const [reply] = await list(reader);
    assert.equal(reply?.target?.commentId, top);

    // The blog's author replying to a comment on her blog: the commenter hears it once.
    await comment(author, blog, top);
    assert.deepEqual(types(await list(reader)), ['comment_reply:2']);
    // Someone replying to the blog author's own comment: one notification, the reply.
    const authorsComment = await comment(author, blog);
    await comment(otherReader, blog, authorsComment);
    assert.deepEqual(types(await list(author)), ['blog_comment:2', 'comment_reply:1']);
  });

  it('tells a category’s ambassadors about new queries, folded per Query Blog', async () => {
    await comment(reader, techQueryBlog);
    await comment(otherReader, techQueryBlog);
    assert.deepEqual(types(await list(techAmb)), ['new_query:2']);
    // Other categories' ambassadors, members and the Query Blog's starter hear nothing.
    for (const user of [financeAmb, author, admin]) assert.deepEqual(types(await list(user)), []);

    // An ambassador asking in her own category is not told about her own query.
    await comment(techAmb, techQueryBlog);
    assert.deepEqual(types(await list(techAmb)), ['new_query:2']);
    const [item] = await list(techAmb);
    assert.deepEqual(item?.target, {
      blogId: techQueryBlog,
      blogTitle: 'Ask Tech',
      blogType: 'query',
      commentId: null,
    });
  });

  it('skips ambassadors who are no longer approved, in one statement for all', async () => {
    const second = await insertUser(t.db, { role: 'ambassador', categories: ['Tech'] });
    const suspended = await insertUser(t.db, {
      role: 'ambassador',
      categories: ['Tech'],
      status: 'suspended',
    });
    await comment(reader, techQueryBlog);
    assert.deepEqual(types(await list(second)), ['new_query:1']);
    const forSuspended = await t.db
      .selectFrom('notifications')
      .select('notification_id')
      .where('recipient_id', '=', suspended.id)
      .execute();
    assert.deepEqual(forSuspended, []);
  });

  it('tells the asker about replies to her query, and an answerer about replies to her answer', async () => {
    const query = await comment(reader, techQueryBlog);
    const answer = await comment(techAmb, techQueryBlog, query);
    assert.deepEqual(types(await list(reader)), ['query_reply:1']);
    const [item] = await list(reader);
    assert.equal(item?.target?.commentId, query);
    assert.equal(item.target.blogType, 'query');

    await comment(reader, techQueryBlog, answer); // the asker answers the ambassador
    assert.deepEqual(types(await list(techAmb)), ['comment_reply:1', 'new_query:1']);
    assert.deepEqual(types(await list(reader)), ['query_reply:1']);

    await comment(admin, techQueryBlog, answer); // a reply deep in her query's thread
    assert.deepEqual(types(await list(reader)), ['query_reply:2']);
    assert.deepEqual(types(await list(techAmb)), ['comment_reply:2', 'new_query:1']);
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
    ].map((n) => n.target?.blogTitle);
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
