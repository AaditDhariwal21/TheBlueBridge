import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';

import { pendingMigrations, runMigrations } from '../../src/db/migrator.ts';
import { createTestDatabase, skipWithoutDatabase, type TestDatabase } from '../support/database.ts';
import {
  categoryId,
  insertLegacyQueryContainer,
  insertQuery,
  insertReply,
  insertUser,
  type TestUser,
} from '../support/fixtures.ts';

const MIGRATION = '0018_queries.sql';
const DOWN = new URL('../../src/db/migrations/down/0018_queries.down.sql', import.meta.url);
const VERIFY = new URL('../../src/db/manual/verify-queries-migration.sql', import.meta.url);

/**
 * 0018 on a database with legacy query containers, as production has them: every query and answer is
 * copied into Queries as public, under the same ids, with its author, timestamps and soft-delete
 * state; statuses follow the answers; notifications are re-pointed; later legacy writes (the
 * previous backend, during the deploy) are picked up by sync_legacy_queries(); the verification
 * script passes; and the down script brings public content back and never a private query.
 */
describe('0018: legacy query containers become Queries', { skip: skipWithoutDatabase }, () => {
  let t: TestDatabase;
  let admin: TestUser;
  let asker: TestUser;
  let amb: TestUser;
  let tech: string;
  let finance: string;
  /** Legacy ids, by name. */
  const id: Record<string, string> = {};

  before(async () => {
    t = await createTestDatabase();
    tech = await categoryId(t.db, 'Tech');
    finance = await categoryId(t.db, 'Finance');
    // Back to the schema before 0018, then write what the previous backend wrote.
    await t.pool.query(await readFile(DOWN, 'utf8'));
    assert.deepEqual(await pendingMigrations(t.pool), [MIGRATION]);

    admin = await insertUser(t.db, { role: 'admin', name: 'Admin' });
    asker = await insertUser(t.db, { name: 'Asker', referredBy: admin });
    amb = await insertUser(t.db, { role: 'ambassador', categories: ['Tech'], name: 'Amb' });

    id.techBlog = await insertLegacyQueryContainer(t.db, {
      authorId: admin.id,
      categoryId: tech,
      title: 'Ask Tech',
      body: 'Questions about tech careers.',
    });
    id.financeBlog = await insertLegacyQueryContainer(t.db, {
      authorId: admin.id,
      categoryId: finance,
      title: 'Official Query Blog - Finance',
    });
    await sql(`update public.blogs set deleted_at = now(), deleted_by = $1 where blog_id = $2`, [
      admin.id,
      id.financeBlog,
    ]);
    // The previous backend always wrote blogs.type (it had no default before 0018).
    // One statement, so the blog and its category commit together (blogs_category_rules).
    const discussion = await sql<{ blog_id: string }>(
      `with blog as (
         insert into public.blogs (user_id, type, title, body)
         values ($1, 'discussion', 'A discussion', 'A body')
         returning blog_id
       )
       insert into public.blogs_categories (blog_id, cat_id)
       select blog_id, $2 from blog
       returning blog_id`,
      [asker.id, tech],
    );
    id.discussion = discussion.rows[0]?.blog_id ?? '';

    let minute = 0;
    const comment = async (
      name: string,
      blogId: string,
      author: TestUser,
      parent: string | null = null,
    ) => {
      minute += 1;
      const { rows } = await sql<{ comment_id: string }>(
        `insert into public.comments (blog_id, user_id, parent_comment_id, body, created_at, updated_at)
         values ($1, $2, $3, $4, $5, $5) returning comment_id`,
        [blogId, author.id, parent, `${name} text`, new Date(Date.UTC(2026, 0, 1, 9, minute))],
      );
      id[name] = rows[0]?.comment_id ?? '';
      return id[name];
    };
    const remove = (name: string) =>
      sql(
        `update public.comments set deleted_at = now() - interval '1 day', deleted_by = $1
         where comment_id = $2`,
        [admin.id, id[name]],
      );
    const scrub = (name: string) =>
      sql(`update public.comments set user_id = null, body = null where comment_id = $1`, [
        id[name],
      ]);

    // Answered, with a follow-up under the answer and an erased answer that still holds a reply.
    await comment('answered', id.techBlog, asker);
    await comment('answer', id.techBlog, amb, id.answered);
    await comment('followUp', id.techBlog, asker, id.answer);
    await comment('holder', id.techBlog, amb, id.answered);
    await comment('underHolder', id.techBlog, asker, id.holder);
    await remove('holder');
    await scrub('holder');
    // Only the asker replied: unanswered.
    await comment('selfOnly', id.techBlog, asker);
    await comment('selfReply', id.techBlog, asker, id.selfOnly);
    // Its only answer was removed: unanswered.
    await comment('answerRemoved', id.techBlog, asker);
    await comment('removedAnswer', id.techBlog, amb, id.answerRemoved);
    await remove('removedAnswer');
    // Removed recently: copied as removed, thread and all.
    await comment('removedQuery', id.techBlog, asker);
    await comment('underRemovedQuery', id.techBlog, amb, id.removedQuery);
    await remove('removedQuery');
    // Erased by the purge long ago (a placeholder for its reply): not copied.
    await comment('erasedQuery', id.techBlog, asker);
    await comment('underErasedQuery', id.techBlog, amb, id.erasedQuery);
    await remove('erasedQuery');
    await scrub('erasedQuery');
    // In the removed Finance blog.
    await comment('financeQuery', id.financeBlog, asker);
    // A discussion comment, which stays a comment.
    await comment('discussionComment', id.discussion, amb);

    const notify = (
      recipient: TestUser,
      type: string,
      actor: TestUser,
      blogId: string,
      commentId: string | null,
    ) =>
      sql(
        `insert into public.notifications (recipient_id, type, actor_id, blog_id, comment_id)
         values ($1, $2, $3, $4, $5) returning notification_id`,
        [recipient.id, type, actor.id, blogId, commentId],
      ).then(({ rows }) => (rows[0] as { notification_id: string }).notification_id);
    id.nNewQuery = await notify(amb, 'new_query', asker, id.techBlog, null);
    id.nQueryReply = await notify(asker, 'query_reply', amb, id.techBlog, id.answered ?? null);
    id.nAnswerReply = await notify(amb, 'comment_reply', asker, id.techBlog, id.answer ?? null);
    id.nErased = await notify(asker, 'query_reply', amb, id.techBlog, id.erasedQuery ?? null);
    id.nBlog = await notify(asker, 'blog_comment', amb, id.discussion, null);

    await runMigrations(t.pool);
    assert.deepEqual(await pendingMigrations(t.pool), []);
  });
  after(async () => {
    await t.drop();
  });

  async function sql<R = Record<string, unknown>>(text: string, params: unknown[] = []) {
    return t.pool.query<R & Record<string, unknown>>(text, params);
  }
  async function rowsOf<R>(text: string, params: unknown[] = []): Promise<R[]> {
    return (await sql<R & Record<string, unknown>>(text, params)).rows;
  }

  it('copies each legacy query container as a topic, under the same id', async () => {
    const topics = await rowsOf<{
      topic_id: string;
      cat_id: string;
      title: string;
      description: string;
      created_by: string;
      removed: boolean;
    }>(
      `select topic_id, cat_id, title, description, created_by, deleted_at is not null as removed
       from public.query_topics order by removed`,
    );
    assert.deepEqual(topics, [
      {
        topic_id: id.techBlog,
        cat_id: tech,
        title: 'Ask Tech',
        description: 'Questions about tech careers.',
        created_by: admin.id,
        removed: false,
      },
      {
        topic_id: id.financeBlog,
        cat_id: finance,
        // The generated prefix of the previous release is dropped.
        title: 'Finance',
        description: 'Questions welcome here.',
        created_by: admin.id,
        removed: true,
      },
    ]);
  });

  it('copies queries as public, with authors, timestamps, removals and statuses', async () => {
    const queries = await rowsOf<{
      query_id: string;
      topic_id: string;
      user_id: string;
      visibility: string;
      status: string;
      faithful: boolean;
      removed: boolean;
    }>(
      `select q.query_id, q.topic_id, q.user_id, q.visibility, q.status,
              q.deleted_at is not null as removed,
              (q.body = c.body and q.created_at = c.created_at and q.updated_at = c.updated_at
               and q.deleted_at is not distinct from c.deleted_at
               and q.deleted_by is not distinct from c.deleted_by) as faithful
       from public.queries q join public.comments c on c.comment_id = q.query_id
       order by q.created_at`,
    );
    const row = (name: string, status: string, removed = false, topic = id.techBlog) => ({
      query_id: id[name],
      topic_id: topic,
      user_id: asker.id,
      visibility: 'public',
      status,
      faithful: true,
      removed,
    });
    assert.deepEqual(queries, [
      row('answered', 'answered'),
      row('selfOnly', 'unanswered'),
      row('answerRemoved', 'unanswered'),
      row('removedQuery', 'answered', true),
      row('financeQuery', 'unanswered', false, id.financeBlog),
    ]);
    const erased = await rowsOf(`select 1 from public.queries where query_id = $1`, [
      id.erasedQuery,
    ]);
    assert.deepEqual(erased, []);
  });

  it('copies replies under the query their thread starts from', async () => {
    const replies = await rowsOf<{
      reply_id: string;
      query_id: string;
      parent_reply_id: string | null;
      user_id: string | null;
      removed: boolean;
      faithful: boolean;
    }>(
      `select r.reply_id, r.query_id, r.parent_reply_id, r.user_id,
              r.deleted_at is not null as removed,
              (r.body is not distinct from c.body and r.created_at = c.created_at
               and r.updated_at = c.updated_at
               and r.deleted_at is not distinct from c.deleted_at) as faithful
       from public.query_replies r join public.comments c on c.comment_id = r.reply_id
       order by r.created_at`,
    );
    const row = (
      name: string,
      query: string,
      parent: string | null,
      user: TestUser | null,
      removed = false,
    ) => ({
      reply_id: id[name],
      query_id: id[query],
      parent_reply_id: parent && (id[parent] ?? null),
      user_id: user?.id ?? null,
      removed,
      faithful: true,
    });
    assert.deepEqual(replies, [
      row('answer', 'answered', null, amb),
      row('followUp', 'answered', 'answer', asker),
      row('holder', 'answered', null, null, true),
      row('underHolder', 'answered', 'holder', asker),
      row('selfReply', 'selfOnly', null, asker),
      row('removedAnswer', 'answerRemoved', null, amb, true),
      row('underRemovedQuery', 'removedQuery', null, amb),
    ]);
  });

  it('re-points query notifications and drops those about erased queries', async () => {
    const rows = await rowsOf<{
      notification_id: string;
      type: string;
      blog_id: string | null;
      comment_id: string | null;
      topic_id: string | null;
      query_id: string | null;
      reply_id: string | null;
    }>(
      `select notification_id, type, blog_id, comment_id, topic_id, query_id, reply_id
       from public.notifications order by type`,
    );
    const none = {
      blog_id: null,
      comment_id: null,
      topic_id: null,
      query_id: null,
      reply_id: null,
    };
    assert.deepEqual(rows, [
      { ...none, notification_id: id.nAnswerReply, type: 'answer_reply', reply_id: id.answer },
      { ...none, notification_id: id.nBlog, type: 'blog_comment', blog_id: id.discussion },
      { ...none, notification_id: id.nNewQuery, type: 'new_query', topic_id: id.techBlog },
      { ...none, notification_id: id.nQueryReply, type: 'query_reply', query_id: id.answered },
    ]);
  });

  it('leaves the legacy rows in place for the previous backend, and new blogs discussions', async () => {
    const [counts] = await rowsOf<{ blogs: number; comments: number }>(
      `select (select count(*)::int from public.blogs) as blogs,
              (select count(*)::int from public.comments) as comments`,
    );
    assert.deepEqual(counts, { blogs: 3, comments: 15 });
    const [column] = await rowsOf<{ column_default: string }>(
      `select column_default from information_schema.columns
       where table_name = 'blogs' and column_name = 'type'`,
    );
    assert.match(column?.column_default ?? '', /discussion/);
  });

  it('picks up what the previous backend writes during the deploy, once', async () => {
    const [late] = await rowsOf<{ comment_id: string }>(
      `insert into public.comments (blog_id, user_id, body) values ($1, $2, 'Late query')
       returning comment_id`,
      [id.techBlog, asker.id],
    );
    const [lateAnswer] = await rowsOf<{ comment_id: string }>(
      `insert into public.comments (blog_id, user_id, parent_comment_id, body)
       values ($1, $2, $3, 'Late answer') returning comment_id`,
      [id.techBlog, amb.id, late?.comment_id],
    );
    await sql(
      `update public.comments set deleted_at = now(), deleted_by = $1 where comment_id = $2`,
      [admin.id, id.answer],
    );

    const sync = async () =>
      (
        await rowsOf<{ result: Record<string, number> }>(
          'select public.sync_legacy_queries() as result',
        )
      )[0]?.result;
    assert.deepEqual(await sync(), {
      topics_copied: 0,
      queries_copied: 1,
      replies_copied: 1,
      topics_removed: 0,
      queries_removed: 0,
      replies_removed: 1,
      replies_scrubbed: 0,
      skipped_topics: 0,
    });
    const statuses = await rowsOf<{ query_id: string; status: string }>(
      `select query_id, status from public.queries where query_id = any($1) order by created_at`,
      [[id.answered, late?.comment_id]],
    );
    assert.deepEqual(statuses, [
      // Its answer was removed; the reply under the erased placeholder is the asker's own.
      { query_id: id.answered, status: 'unanswered' },
      { query_id: late?.comment_id, status: 'answered' },
    ]);
    const lateReply = await rowsOf(`select 1 from public.query_replies where reply_id = $1`, [
      lateAnswer?.comment_id,
    ]);
    assert.equal(lateReply.length, 1);

    const again = await sync();
    assert.ok(again && Object.values(again).every((n) => n === 0), JSON.stringify(again));
  });

  it('passes every check of the verification script', async () => {
    const rows = await rowsOf<{ n: number; check_name: string; ok: boolean; detail: string }>(
      await readFile(VERIFY, 'utf8'),
    );
    assert.ok(rows.length >= 10);
    assert.deepEqual(
      rows.filter((row) => !row.ok),
      [],
    );
  });

  it('rolls back with public content copied back, and never a private query', async () => {
    const publicQuery = await insertQuery(t.db, {
      topicId: id.techBlog ?? '',
      authorId: asker.id,
      visibility: 'public',
    });
    const publicAnswer = await insertReply(t.db, { queryId: publicQuery, authorId: amb.id });
    const privateQuery = await insertQuery(t.db, {
      topicId: id.techBlog ?? '',
      authorId: asker.id,
      visibility: 'private',
    });
    const privateAnswer = await insertReply(t.db, { queryId: privateQuery, authorId: amb.id });
    await sql(
      `insert into public.notifications (recipient_id, type, actor_id, query_id)
       values ($1, 'query_reply', $2, $3)`,
      [asker.id, amb.id, privateQuery],
    );

    await sql(await readFile(DOWN, 'utf8'));

    const comments = await rowsOf<{ comment_id: string; parent_comment_id: string | null }>(
      `select comment_id, parent_comment_id from public.comments where comment_id = any($1)
       order by created_at`,
      [[publicQuery, publicAnswer, privateQuery, privateAnswer]],
    );
    assert.deepEqual(comments, [
      { comment_id: publicQuery, parent_comment_id: null },
      { comment_id: publicAnswer, parent_comment_id: publicQuery },
    ]);
    const tables = await rowsOf(
      `select 1 from pg_class where relname in ('query_topics', 'queries', 'query_replies')`,
    );
    assert.deepEqual(tables, []);
    const leftovers = await rowsOf<{ type: string }>(
      `select type from public.notifications where comment_id = $1 or blog_id is null and type in ('query_reply', 'comment_reply', 'new_query')`,
      [privateQuery],
    );
    assert.deepEqual(leftovers, []);

    // And forward again, with the copied-back content.
    await runMigrations(t.pool);
    const [restored] = await rowsOf<{ visibility: string }>(
      `select visibility from public.queries where query_id = $1`,
      [publicQuery],
    );
    assert.equal(restored?.visibility, 'public');
  });
});
