import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { Kysely, PostgresDialect, type CompiledQuery } from 'kysely';
import { Pool } from 'pg';

import type { Database, Db } from '../../src/db/schema.ts';
import {
  selectAdminActions,
  selectTargetActions,
} from '../../src/features/adminLog/adminLog.repository.ts';
import { selectFeed, selectFeedSearch } from '../../src/features/blogs/blogs.repository.ts';
import { selectThread } from '../../src/features/comments/comments.repository.ts';
import { selectMembers } from '../../src/features/members/members.repository.ts';
import {
  selectActivity,
  selectQueries,
  selectReplies,
} from '../../src/features/queries/queries.repository.ts';
import { createTestDatabase, skipWithoutDatabase, type TestDatabase } from '../support/database.ts';
import { categoryId, insertUser } from '../support/fixtures.ts';

/**
 * The new list queries can be served by their indexes. The SQL is captured from the real
 * repository functions and EXPLAINed with sequential scans disabled, so the test fails if a
 * query's shape stops matching its index (a tiny test table would otherwise always be
 * scanned sequentially). Real plans on realistic data are in docs/DATABASE.md.
 */
describe('query plans', { skip: skipWithoutDatabase }, () => {
  let t: TestDatabase;
  let pool: Pool;
  let db: Db;
  /** The last query the repository ran. */
  const log: { last: CompiledQuery | null } = { last: null };

  before(async () => {
    t = await createTestDatabase();
    // One connection, so the session setting below applies to every EXPLAIN.
    pool = new Pool({ connectionString: t.url, max: 1 });
    await pool.query('set enable_seqscan = off');
    db = new Kysely<Database>({
      dialect: new PostgresDialect({ pool }),
      log: (event) => {
        if (event.level === 'query') log.last = event.query;
      },
    });
  });
  after(async () => {
    await db.destroy();
    await t.drop();
  });

  /** Runs `query` (to capture its SQL), then returns the EXPLAIN text of that SQL. */
  async function planOf(query: () => Promise<unknown>): Promise<string> {
    log.last = null;
    await query();
    const captured = log.last as CompiledQuery | null;
    assert.ok(captured, 'no query was captured');
    const { rows } = await pool.query<{ 'QUERY PLAN': string }>(`explain ${captured.sql}`, [
      ...captured.parameters,
    ]);
    return rows.map((r) => r['QUERY PLAN']).join('\n');
  }

  const cursor = { createdAt: '2026-01-01 00:00:00+00', id: crypto.randomUUID() };
  /** A reader who sees no anonymous author (everyone today). */
  const reader = { viewerId: crypto.randomUUID(), seesAnonymousAuthors: false };

  it('directory: an ordered range scan of users_directory_idx, no sort, filtered or not', async () => {
    const page = { limit: 20, cursor: { k: 1, n: 'meera', id: crypto.randomUUID() } };
    const approved = { status: 'approved' as const };
    for (const filter of [approved, { ...approved, q: 'mee', roles: ['member'] as const }]) {
      const plan = await planOf(() => selectMembers(db, filter, page));
      assert.match(plan, /Index Scan using users_directory_idx/, JSON.stringify(filter));
      assert.match(plan, /Index Cond: \(ROW\(role_rank, lower\(name\), user_id\) > ROW\(/);
      assert.doesNotMatch(plan, /Sort/);
    }
  });

  it('admin Community Directory: users_admin_directory_idx in order, no sort', async () => {
    // A wide, empty users table makes a bitmap scan and a sort look cheap; give the planner a
    // realistic community: 2,000 people, 1% of them waiting for approval.
    await t.pool.query(`
      with new_users as (
        select g, gen_random_uuid() as id from generate_series(1, 2000) as g
      ),
      auth_users as (
        insert into auth.users (id, email)
        select id, 'plan-' || g || '@example.com' from new_users
      )
      insert into public.users (user_id, name, phone_number, occupation, role, status)
      select id, 'Member ' || g, '+919876543210', 'Engineer', 'member',
             (case when g % 100 = 0 then 'pending' else 'approved' end)::public.user_status
      from new_users
    `);
    await t.pool.query('analyze public.users');
    const page = { limit: 20, cursor: { k: 0, n: 'aarti', id: crypto.randomUUID() } };
    const plan = await planOf(() => selectMembers(db, {}, page));
    assert.match(plan, /Index Scan using users_admin_directory_idx/);
    assert.doesNotMatch(plan, /Sort/);
    // "Pending only" is a small set: the pending queue's partial index, then a cheap sort.
    const pending = await planOf(() => selectMembers(db, { status: 'pending' }, page));
    assert.match(pending, /users_pending_queue_idx/);
  });

  it('feed search: blogs_search_idx, once there are blogs to search', async () => {
    // On an empty table walking blogs_feed_idx is cheaper; give the planner real numbers.
    const author = await insertUser(t.db);
    const tech = await categoryId(t.db, 'Tech');
    await t.pool.query('begin');
    await t.pool.query(
      `insert into public.blogs (user_id, type, title, body)
       select $1, 'discussion', 'Post ' || g || ' on topic' || (g % 50), 'Notes number ' || g
       from generate_series(1, 3000) as g`,
      [author.id],
    );
    await t.pool.query(
      `insert into public.blogs_categories (blog_id, cat_id) select blog_id, $1 from public.blogs`,
      [tech],
    );
    await t.pool.query('commit');
    await t.pool.query('analyze public.blogs');

    const plan = await planOf(() =>
      selectFeedSearch(db, 'women & lead:*', [], { limit: 10, cursor: null }),
    );
    assert.match(plan, /Bitmap Index Scan on blogs_search_idx/);
  });

  it('feed by category: blogs_feed_idx in order, categories by key', async () => {
    const plan = await planOf(() =>
      selectFeed(db, [crypto.randomUUID(), crypto.randomUUID()], { limit: 10, cursor }),
    );
    assert.match(plan, /blogs_feed_idx/);
    assert.match(plan, /blogs_categories_(pkey|cat_idx)/);
  });

  it('activity log: the index for each filter, newest first, no sort', async () => {
    const page = { limit: 20, cursor };
    const cases = [
      [{}, 'admin_action_logs_recent_idx'],
      [{ action: 'member_approved' as const }, 'admin_action_logs_action_idx'],
      [{ adminId: crypto.randomUUID() }, 'admin_action_logs_admin_idx'],
    ] as const;
    for (const [filter, index] of cases) {
      const plan = await planOf(() => selectAdminActions(db, filter, page));
      assert.match(plan, new RegExp(`Index Scan using ${index}`), JSON.stringify(filter));
      assert.doesNotMatch(plan, /Sort/);
    }
  });

  it('a blog thread: live comments by comments_thread_idx, placeholders by primary key', async () => {
    const plan = await planOf(() => selectThread(db, crypto.randomUUID()));
    assert.match(plan, /Index Scan using comments_thread_idx/);
    // Placeholders: one lookup by comment id (the primary key or the (comment_id, blog_id) key).
    assert.match(plan, /Index Scan using comments_(pkey|comment_id_blog_id_key)/);
  });

  describe('Queries, on a realistic community', () => {
    /** A page partway down the lists: the seeded queries span the last 100 hours. */
    const cursor = {
      createdAt: new Date(Date.now() - 50 * 3_600_000).toISOString(),
      id: crypto.randomUUID(),
    };
    // On empty tables every plan starts from queries and reaches replies by query; give the
    // planner real numbers: 300 askers, a topic per category, 6,000 queries (a third
    // private, a quarter unanswered), two answers to the rest and some removed.
    before(async () => {
      await t.pool.query('begin');
      await t.pool.query(`
        with new_users as (
          select g, gen_random_uuid() as id from generate_series(1, 300) as g
        ),
        auth_users as (
          insert into auth.users (id, email)
          select id, 'asker-' || g || '@example.com' from new_users
        )
        insert into public.users (user_id, name, phone_number, occupation, role, status)
        select id, 'Asker ' || g, '+919876543210', 'Engineer', 'member', 'approved'
        from new_users
      `);
      await t.pool.query(`
        insert into public.query_topics (cat_id, title, description, created_by)
        select c.cat_id, c.cat_name, 'About ' || c.cat_name,
               (select user_id from public.users where name = 'Asker 1')
        from public.categories as c
        where not exists (
          select 1 from public.query_topics as qt
          where qt.cat_id = c.cat_id and qt.deleted_at is null
        )
      `);
      await t.pool.query(`
        with topics as (
          select array_agg(topic_id) as ids from public.query_topics where deleted_at is null
        ),
        askers as (select array_agg(user_id) as ids from public.users where name like 'Asker %')
        insert into public.queries (topic_id, user_id, visibility, body, created_at)
        select topics.ids[1 + g % cardinality(topics.ids)],
               askers.ids[1 + g % cardinality(askers.ids)],
               case when g % 3 = 0 then 'private' else 'public' end,
               'Question ' || g,
               now() - g * interval '1 minute'
        from generate_series(1, 6000) as g, topics, askers
      `);
      await t.pool.query(`
        with askers as (
          select array_agg(user_id) as ids from public.users where name like 'Asker %'
        ),
        asked as (
          select query_id, created_at, row_number() over (order by query_id) as n
          from public.queries
        )
        insert into public.query_replies (query_id, user_id, body, created_at)
        select asked.query_id,
               askers.ids[1 + (asked.n + k) % cardinality(askers.ids)],
               'Answer ' || k,
               asked.created_at + k * interval '1 second'
        from asked, askers, generate_series(1, 2) as k
        where asked.n % 4 <> 0
      `);
      await t.pool.query(`
        update public.query_replies set deleted_at = now(), deleted_by = user_id
        where body = 'Answer 2' and reply_id < '20000000-0000-0000-0000-000000000000'
      `);
      await t.pool.query('commit');
      await t.pool.query(
        'analyze public.users, public.query_topics, public.queries, public.query_replies',
      );
    });

    it('queries tabs: the index for each tab and filter', async () => {
      const page = { limit: 20, cursor };
      const everyone = { kind: 'scoped', authorId: null, categoryIds: [] } as const;
      const { rows } = await t.pool.query<{ topic_id: string }>(
        'select topic_id from public.query_topics limit 1',
      );
      const topicId = rows[0]?.topic_id ?? '';
      const cases = [
        [{ visibility: 'public', audience: everyone }, 'queries_public_idx'],
        // One topic, any status: its index (then a sort), or the public tab's index walked in
        // order and filtered by topic. Either is an index; the planner picks by its estimates.
        [{ visibility: 'public', audience: everyone, topicId }, 'queries_(topic|public)_idx'],
        [
          {
            visibility: 'public',
            audience: everyone,
            topicId,
            status: 'unanswered',
          },
          'queries_topic_idx',
        ],
        [{ visibility: 'private', audience: { kind: 'all' } }, 'queries_private_idx'],
        [
          {
            visibility: 'private',
            audience: { kind: 'all' },
            topicId,
            status: 'unanswered',
          },
          'queries_topic_idx',
        ],
      ] as const;
      for (const [filter, index] of cases) {
        const plan = await planOf(() => selectQueries(db, reader, { ...filter, ...page }));
        assert.match(plan, new RegExp(`Index (Only )?Scan using ${index}`), JSON.stringify(filter));
        // Each query's live replies are counted from the thread index, not a scan.
        assert.match(plan, /query_replies_thread_idx/);
      }
      // An ambassador's inbox: her categories' private queries and her own.
      const inbox = await planOf(() =>
        selectQueries(db, reader, {
          visibility: 'private',
          audience: {
            kind: 'scoped',
            authorId: crypto.randomUUID(),
            categoryIds: [crypto.randomUUID()],
          },
          ...page,
        }),
      );
      assert.match(inbox, /queries_(private|topic)_idx/);
      assert.doesNotMatch(inbox, /Seq Scan on queries/);
    });

    it('a query’s thread: query_replies_thread_idx', async () => {
      const plan = await planOf(() => selectReplies(db, crypto.randomUUID(), reader));
      assert.match(plan, /query_replies_thread_idx/);
      assert.doesNotMatch(plan, /Seq Scan on query_replies/);
    });

    it('someone’s Queries activity: her queries and replies by their author indexes', async () => {
      const plan = await planOf(() =>
        selectActivity(db, crypto.randomUUID(), { kind: 'all' }, { limit: 10, cursor }, false),
      );
      assert.match(plan, /queries_author_idx/);
      assert.match(plan, /query_replies_author_idx/);
    });
  });

  it('review history of one applicant: admin_action_logs_target_idx', async () => {
    const plan = await planOf(() => selectTargetActions(db, crypto.randomUUID(), 50));
    assert.match(plan, /admin_action_logs_target_idx/);
  });
});
