import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { sql } from 'kysely';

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
  insertQuery,
  insertReply,
  insertTopic,
  insertUser,
  type TestUser,
} from '../support/fixtures.ts';

describe('database constraints and triggers', { skip: skipWithoutDatabase }, () => {
  let t: TestDatabase;
  let tech: string;
  let finance: string;
  let legal: string;
  let health: string;
  let author: TestUser;

  before(async () => {
    t = await createTestDatabase();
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
    author = await insertUser(t.db);
  });

  const addCategory = (userId: string, catId: string) =>
    t.db.insertInto('user_categories').values({ user_id: userId, cat_id: catId }).execute();

  describe('ambassador categories', () => {
    it('allows up to 3 categories and refuses a fourth', async () => {
      const ambassador = await insertUser(t.db, {
        role: 'ambassador',
        categories: ['Tech', 'Finance', 'Legal'],
      });
      const error = await pgError(addCategory(ambassador.id, health));
      assert.equal(error.constraint, 'user_categories_max_three');
    });

    it('refuses categories for members and admins', async () => {
      const admin = await insertUser(t.db, { role: 'admin' });
      for (const user of [author, admin]) {
        const error = await pgError(addCategory(user.id, tech));
        assert.equal(error.constraint, 'user_categories_ambassador_only');
      }
    });

    it('refuses to change an ambassador with categories to another role', async () => {
      const ambassador = await insertUser(t.db, { role: 'ambassador', categories: ['Tech'] });
      const demote = () =>
        t.db
          .updateTable('users')
          .set({ role: 'member' })
          .where('user_id', '=', ambassador.id)
          .execute();

      assert.equal((await pgError(demote())).constraint, 'user_categories_ambassador_only');
      await t.db.deleteFrom('user_categories').where('user_id', '=', ambassador.id).execute();
      await demote();
    });

    it('holds the limit when two transactions add categories at the same time', async () => {
      const ambassador = await insertUser(t.db, {
        role: 'ambassador',
        categories: ['Tech', 'Health'],
      });
      const first = await t.pool.connect();
      const second = await t.pool.connect();
      try {
        await first.query('begin');
        await second.query('begin');
        const { rows } = await second.query<{ pid: number }>('select pg_backend_pid() as pid');
        const secondPid = rows[0]?.pid;
        await first.query('insert into public.user_categories values ($1, $2)', [
          ambassador.id,
          finance,
        ]);

        let settled = false;
        const racing = second
          .query('insert into public.user_categories values ($1, $2)', [ambassador.id, legal])
          .finally(() => {
            settled = true;
          });
        racing.catch(() => null); // inspected below

        // Without the owner-row lock the second insert would finish here, seeing
        // only 3 categories, and the ambassador would end up with 4.
        await waitUntil(async () => settled || (await isWaitingOnLock(t.pool, secondPid)));
        assert.equal(settled, false, 'the second insert should wait for the first transaction');

        await first.query('commit');
        assert.equal((await pgError(racing)).constraint, 'user_categories_max_three');
      } finally {
        await second.query('rollback');
        first.release();
        second.release();
      }
    });
  });

  describe('blog categories (checked at commit)', () => {
    it('requires at least one category on a discussion blog', async () => {
      const error = await pgError(insertBlog(t.db, { authorId: author.id, categoryIds: [] }));
      assert.equal(error.constraint, 'blogs_discussion_has_category');

      await insertBlog(t.db, { authorId: author.id, categoryIds: [tech, finance] });
    });

    it('refuses to remove the last category of a discussion blog', async () => {
      const blogId = await insertBlog(t.db, { authorId: author.id, categoryIds: [tech] });
      const error = await pgError(
        t.db.deleteFrom('blogs_categories').where('blog_id', '=', blogId).execute(),
      );
      assert.equal(error.constraint, 'blogs_discussion_has_category');
    });
  });

  describe('queries', () => {
    let ambassador: TestUser;
    let topic: string;

    beforeEach(async () => {
      ambassador = await insertUser(t.db, { role: 'ambassador', categories: ['Tech'] });
      topic = await insertTopic(t.db, { categoryId: tech, createdBy: author.id });
    });

    const statusOf = async (queryId: string) =>
      (
        await t.db
          .selectFrom('queries')
          .select('status')
          .where('query_id', '=', queryId)
          .executeTakeFirstOrThrow()
      ).status;
    const removeReply = (replyId: string) =>
      t.db
        .updateTable('query_replies')
        .set({ deleted_at: new Date(), deleted_by: ambassador.id })
        .where('reply_id', '=', replyId)
        .execute();

    it('allows one live topic per category', async () => {
      const duplicate = await pgError(
        insertTopic(t.db, { categoryId: tech, createdBy: author.id }),
      );
      assert.equal(duplicate.constraint, 'query_topics_live_category_key');
      assert.equal(duplicate.code, '23505');

      // Another category is fine, and so is a replacement once the first is removed.
      await insertTopic(t.db, { categoryId: finance, createdBy: author.id });
      await t.db
        .updateTable('query_topics')
        .set({ deleted_at: new Date(), deleted_by: author.id })
        .where('topic_id', '=', topic)
        .execute();
      await insertTopic(t.db, { categoryId: tech, createdBy: author.id });

      // Undeleting the old one would make two live topics.
      const undelete = await pgError(
        sql`update public.query_topics set deleted_at = null, deleted_by = null
            where topic_id = ${topic}`.execute(t.db),
      );
      assert.equal(undelete.constraint, 'query_topics_live_category_key');
    });

    it('never changes who a query is for: visibility, topic, author, category', async () => {
      const query = await insertQuery(t.db, {
        topicId: topic,
        authorId: author.id,
        visibility: 'private',
      });
      const other = await insertTopic(t.db, { categoryId: legal, createdBy: author.id });
      const reply = await insertReply(t.db, { queryId: query, authorId: ambassador.id });
      const elsewhere = await insertQuery(t.db, {
        topicId: other,
        authorId: author.id,
        visibility: 'public',
      });
      // Each attempt starts only when it is checked, so every rejection is awaited.
      const cases: [() => Promise<unknown>, string][] = [
        [
          () =>
            sql`update public.queries set visibility = 'public' where query_id = ${query}`.execute(
              t.db,
            ),
          'queries_visibility_immutable',
        ],
        [
          () =>
            sql`update public.queries set topic_id = ${other} where query_id = ${query}`.execute(
              t.db,
            ),
          'queries_audience_immutable',
        ],
        [
          () =>
            sql`update public.queries set user_id = ${ambassador.id} where query_id = ${query}`.execute(
              t.db,
            ),
          'queries_audience_immutable',
        ],
        [
          () =>
            sql`update public.query_topics set cat_id = ${legal} where topic_id = ${topic}`.execute(
              t.db,
            ),
          'query_topics_category_immutable',
        ],
        [
          () =>
            sql`update public.query_replies set query_id = ${elsewhere} where reply_id = ${reply}`.execute(
              t.db,
            ),
          'query_replies_thread_immutable',
        ],
      ];
      for (const [attempt, constraint] of cases) {
        const error = await pgError(attempt());
        assert.equal(error.constraint, constraint);
        assert.equal(error.code, '23514');
      }
      const row = await t.db
        .selectFrom('queries')
        .select(['visibility', 'topic_id', 'user_id'])
        .where('query_id', '=', query)
        .executeTakeFirstOrThrow();
      assert.deepEqual(row, { visibility: 'private', topic_id: topic, user_id: author.id });
    });

    it('refuses a query without a known visibility, and a reply under another query', async () => {
      const missing = await pgError(
        sql`insert into public.queries (topic_id, user_id, body)
            values (${topic}, ${author.id}, 'Hi')`.execute(t.db),
      );
      assert.equal(missing.code, '23502'); // not null: there is no default
      const unknown = await pgError(
        sql`insert into public.queries (topic_id, user_id, visibility, body)
            values (${topic}, ${author.id}, 'members', 'Hi')`.execute(t.db),
      );
      assert.equal(unknown.constraint, 'queries_visibility_check');

      const first = await insertQuery(t.db, {
        topicId: topic,
        authorId: author.id,
        visibility: 'public',
      });
      const second = await insertQuery(t.db, {
        topicId: topic,
        authorId: author.id,
        visibility: 'private',
      });
      const answer = await insertReply(t.db, { queryId: first, authorId: ambassador.id });
      const error = await pgError(
        insertReply(t.db, { queryId: second, authorId: ambassador.id, parentId: answer }),
      );
      assert.equal(error.constraint, 'query_replies_parent_same_query_fkey');
    });

    it('keeps the status: answered while a live reply by someone other than the asker exists', async () => {
      const query = await insertQuery(t.db, {
        topicId: topic,
        authorId: author.id,
        visibility: 'private',
      });
      assert.equal(await statusOf(query), 'unanswered');

      // The asker's own follow-up does not answer it.
      const followUp = await insertReply(t.db, { queryId: query, authorId: author.id });
      assert.equal(await statusOf(query), 'unanswered');

      const first = await insertReply(t.db, {
        queryId: query,
        authorId: ambassador.id,
        parentId: followUp,
      });
      assert.equal(await statusOf(query), 'answered');
      const admin = await insertUser(t.db, { role: 'admin' });
      const second = await insertReply(t.db, { queryId: query, authorId: admin.id });

      await removeReply(first);
      assert.equal(await statusOf(query), 'answered');
      await removeReply(second);
      assert.equal(await statusOf(query), 'unanswered');

      // Any statement that writes the status gets the true value instead.
      await sql`update public.queries set status = 'answered' where query_id = ${query}`.execute(
        t.db,
      );
      assert.equal(await statusOf(query), 'unanswered');
      const inserted = await sql<{ status: string }>`
        insert into public.queries (topic_id, user_id, visibility, body, status)
        values (${topic}, ${author.id}, 'public', 'Hi', 'answered') returning status`.execute(t.db);
      assert.equal(inserted.rows[0]?.status, 'unanswered');

      // A hard delete (the purge) counts too.
      const third = await insertReply(t.db, { queryId: query, authorId: ambassador.id });
      assert.equal(await statusOf(query), 'answered');
      await t.db.deleteFrom('query_replies').where('reply_id', '=', third).execute();
      assert.equal(await statusOf(query), 'unanswered');
    });

    it('locks the query while its replies change, so two removals at once leave it unanswered', async () => {
      const query = await insertQuery(t.db, {
        topicId: topic,
        authorId: author.id,
        visibility: 'public',
      });
      const answerA = await insertReply(t.db, { queryId: query, authorId: ambassador.id });
      const answerB = await insertReply(t.db, { queryId: query, authorId: ambassador.id });
      const remove =
        'update public.query_replies set deleted_at = now(), deleted_by = $2 where reply_id = $1';
      const first = await t.pool.connect();
      const second = await t.pool.connect();
      try {
        await first.query('begin');
        await second.query('begin');
        const { rows } = await second.query<{ pid: number }>('select pg_backend_pid() as pid');
        const secondPid = rows[0]?.pid;
        await first.query(remove, [answerA, ambassador.id]);

        let settled = false;
        const racing = second.query(remove, [answerB, ambassador.id]).finally(() => {
          settled = true;
        });
        racing.catch(() => null); // inspected below

        // Without the lock on the query row each transaction would still see the other's answer
        // as live, both would keep 'answered', and the query would stay answered with none left.
        await waitUntil(async () => settled || (await isWaitingOnLock(t.pool, secondPid)));
        assert.equal(settled, false, 'the second removal should wait for the first transaction');

        await first.query('commit');
        await racing;
        await second.query('commit');
      } finally {
        first.release();
        second.release();
      }
      assert.equal(await statusOf(query), 'unanswered');
    });

    it('removes queries and replies with their topic, and keeps a category while a topic uses it', async () => {
      const query = await insertQuery(t.db, {
        topicId: topic,
        authorId: author.id,
        visibility: 'private',
      });
      await insertReply(t.db, { queryId: query, authorId: ambassador.id });
      const inUse = await pgError(
        t.db.deleteFrom('categories').where('cat_id', '=', tech).execute(),
      );
      assert.equal(inUse.code, '23503');

      await t.db.deleteFrom('query_topics').where('topic_id', '=', topic).execute();
      const { rows } = await sql<{ n: number }>`
        select (select count(*) from public.queries)::int
             + (select count(*) from public.query_replies)::int as n
      `.execute(t.db);
      assert.equal(rows[0]?.n, 0);
    });
  });

  describe('comments', () => {
    it('requires a reply to be on the same blog as its parent', async () => {
      const blogA = await insertBlog(t.db, { authorId: author.id, categoryIds: [tech] });
      const blogB = await insertBlog(t.db, { authorId: author.id, categoryIds: [tech] });
      const parent = await insertComment(t.db, { blogId: blogA, authorId: author.id });

      await insertComment(t.db, { blogId: blogA, authorId: author.id, parentId: parent });
      const error = await pgError(
        insertComment(t.db, { blogId: blogB, authorId: author.id, parentId: parent }),
      );
      assert.equal(error.constraint, 'comments_parent_same_blog_fkey');
    });

    it('removes comments and category links when a blog is deleted', async () => {
      const blogId = await insertBlog(t.db, { authorId: author.id, categoryIds: [tech] });
      const parent = await insertComment(t.db, { blogId, authorId: author.id });
      await insertComment(t.db, { blogId, authorId: author.id, parentId: parent });

      await t.db.deleteFrom('blogs').where('blog_id', '=', blogId).execute();
      const { rows } = await sql<{ n: number }>`
        select (select count(*) from public.comments)::int
             + (select count(*) from public.blogs_categories)::int as n
      `.execute(t.db);
      assert.equal(rows[0]?.n, 0);
    });
  });

  describe('deletion rules', () => {
    it('keeps a category while a blog or an ambassador uses it', async () => {
      await insertBlog(t.db, { authorId: author.id, categoryIds: [tech] });
      await insertUser(t.db, { role: 'ambassador', categories: ['Legal'] });
      for (const catId of [tech, legal]) {
        const error = await pgError(
          t.db.deleteFrom('categories').where('cat_id', '=', catId).execute(),
        );
        assert.equal(error.code, '23503');
      }
    });

    it('never removes a user as a side effect', async () => {
      const error = await pgError(
        sql`delete from auth.users where id = ${author.id}`.execute(t.db),
      );
      assert.equal(error.constraint, 'users_user_id_fkey');
    });
  });

  describe('paired and ordered columns', () => {
    it('requires reviewed_by and reviewed_at together', async () => {
      const error = await pgError(
        t.db
          .updateTable('users')
          .set({ reviewed_at: new Date() })
          .where('user_id', '=', author.id)
          .execute(),
      );
      assert.equal(error.constraint, 'users_reviewed_pair_check');
    });

    it('requires deleted_at and deleted_by together', async () => {
      const blogId = await insertBlog(t.db, { authorId: author.id, categoryIds: [tech] });
      const error = await pgError(
        t.db
          .updateTable('blogs')
          .set({ deleted_at: new Date() })
          .where('blog_id', '=', blogId)
          .execute(),
      );
      assert.equal(error.constraint, 'blogs_deleted_pair_check');
    });

    it('never lets updated_at precede created_at', async () => {
      const blogId = await insertBlog(t.db, { authorId: author.id, categoryIds: [tech] });
      const error = await pgError(
        t.db
          .updateTable('blogs')
          .set({ created_at: new Date(Date.now() + 86_400_000) })
          .where('blog_id', '=', blogId)
          .execute(),
      );
      assert.equal(error.constraint, 'blogs_timestamps_check');
    });

    it('keeps updated_at current on update', async () => {
      await sql`update public.users set updated_at = created_at where user_id = ${author.id}`.execute(
        t.db,
      );
      await sql`select pg_sleep(0.01)`.execute(t.db);
      await t.db
        .updateTable('users')
        .set({ occupation: 'Architect' })
        .where('user_id', '=', author.id)
        .execute();
      const row = await t.db
        .selectFrom('users')
        .select(['created_at', 'updated_at'])
        .where('user_id', '=', author.id)
        .executeTakeFirstOrThrow();
      assert.ok(row.updated_at > row.created_at);
    });
  });
});
