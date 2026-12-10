import { sql, type RawBuilder } from 'kysely';

import type { CategoryColor, Db, QueryStatus, QueryVisibility, UserRole } from '../../db/schema.ts';
import { keysetBefore, type Cursor } from '../../lib/cursor.ts';
import type { PrivateQueryAudience } from '../../policies/permissions.ts';

/**
 * The SQL form of canViewQuery (policies/permissions.ts): true for a public query, and for a
 * private one only within `audience`. Every list or count of queries, and every notification
 * about one, filters with this, so they apply exactly the rule a single query is checked
 * against. `columns` name the query's visibility, author and topic category; by default the
 * `q` (queries) and `t` (query_topics) aliases. A null author matches no one.
 */
export function visibleQuery(
  audience: PrivateQueryAudience,
  columns: {
    visibility: RawBuilder<unknown>;
    authorId: RawBuilder<unknown> | null;
    categoryId: RawBuilder<unknown>;
  } = {
    visibility: sql.ref('q.visibility'),
    authorId: sql.ref('q.user_id'),
    categoryId: sql.ref('t.cat_id'),
  },
): RawBuilder<boolean> {
  if (audience.kind === 'all') return sql<boolean>`true`;
  const allowed = [sql`${columns.visibility} = 'public'`];
  if (audience.authorId !== null && columns.authorId !== null) {
    allowed.push(sql`${columns.authorId} = ${audience.authorId}::uuid`);
  }
  if (audience.categoryIds.length > 0) {
    allowed.push(sql`${columns.categoryId} = any(${audience.categoryIds}::uuid[])`);
  }
  return sql<boolean>`(${sql.join(allowed, sql` or `)})`;
}

/* ------------------------------------------------------------------- topics */

/**
 * Live topics with their category, by category name; whether the category has an approved
 * ambassador right now (user_categories_cat_idx); and how many queries each holds, the private
 * ones only as far as `audience` may see them (queries_topic_idx). One per category, so a
 * handful of rows.
 */
export function selectTopics(db: Db, audience: PrivateQueryAudience, topicId?: string) {
  const countOf = (condition: RawBuilder<unknown>) =>
    sql<number>`(
      select count(*)::int from public.queries q
      where q.topic_id = t.topic_id and q.deleted_at is null and ${condition}
    )`;
  const isPrivate = sql`q.visibility = 'private' and ${visibleQuery(audience)}`;
  let query = db
    .selectFrom('query_topics as t')
    .innerJoin('categories as c', 'c.cat_id', 't.cat_id')
    .where('t.deleted_at', 'is', null);
  if (topicId !== undefined) query = query.where('t.topic_id', '=', topicId);
  return query
    .select([
      't.topic_id',
      't.title',
      't.description',
      't.created_at',
      'c.cat_id',
      'c.cat_name',
      'c.color',
      sql<boolean>`exists (
        select 1
        from public.user_categories uc
        join public.users u on u.user_id = uc.user_id
        where uc.cat_id = t.cat_id and u.role = 'ambassador' and u.status = 'approved'
      )`.as('has_ambassadors'),
      countOf(sql`q.visibility = 'public'`).as('public_count'),
      countOf(isPrivate).as('private_count'),
    ])
    .orderBy('c.cat_name')
    .execute();
}

/** A live topic's category, for asking a query in it. */
export function selectLiveTopic(db: Db, topicId: string) {
  return db
    .selectFrom('query_topics')
    .select(['topic_id', 'cat_id', 'title'])
    .where('topic_id', '=', topicId)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
}

export async function insertTopic(
  db: Db,
  values: { categoryId: string; title: string; description: string; createdBy: string },
): Promise<string> {
  const { topic_id } = await db
    .insertInto('query_topics')
    .values({
      cat_id: values.categoryId,
      title: values.title,
      description: values.description,
      created_by: values.createdBy,
    })
    .returning('topic_id')
    .executeTakeFirstOrThrow();
  return topic_id;
}

/**
 * Soft delete: the topic and everything in it, private queries included, become unreachable at
 * once (every read joins a live topic); the purge removes them 30 days later.
 */
export async function softDeleteTopic(db: Db, topicId: string, deletedBy: string) {
  return db
    .updateTable('query_topics')
    .set({ deleted_at: sql<Date>`now()`, deleted_by: deletedBy })
    .where('topic_id', '=', topicId)
    .where('deleted_at', 'is', null)
    .returning(['topic_id', 'title'])
    .executeTakeFirst();
}

/* ------------------------------------------------------------------ queries */

/** What every access decision about one query needs. Live queries in live topics only. */
export interface QueryAccessRow {
  query_id: string;
  topic_id: string;
  user_id: string;
  visibility: QueryVisibility;
  cat_id: string;
}

export function selectQueryAccess(db: Db, queryId: string): Promise<QueryAccessRow | undefined> {
  return db
    .selectFrom('queries as q')
    .innerJoin('query_topics as t', 't.topic_id', 'q.topic_id')
    .select(['q.query_id', 'q.topic_id', 'q.user_id', 'q.visibility', 't.cat_id'])
    .where('q.query_id', '=', queryId)
    .where('q.deleted_at', 'is', null)
    .where('t.deleted_at', 'is', null)
    .executeTakeFirst();
}

export interface QueryRow {
  query_id: string;
  visibility: QueryVisibility;
  status: QueryStatus;
  body: string;
  created_at: Date;
  created_at_key: string;
  topic_id: string;
  topic_title: string;
  cat_id: string;
  cat_name: string;
  color: CategoryColor;
  author_id: string;
  author_name: string;
  author_occupation: string;
  author_avatar_key: string | null;
  author_role: UserRole;
  reply_count: number;
}

/** Live queries in live topics, with what a card shows. */
function liveQueries(db: Db) {
  return db
    .selectFrom('queries as q')
    .innerJoin('query_topics as t', 't.topic_id', 'q.topic_id')
    .innerJoin('categories as c', 'c.cat_id', 't.cat_id')
    .innerJoin('users as author', 'author.user_id', 'q.user_id')
    .where('q.deleted_at', 'is', null)
    .where('t.deleted_at', 'is', null)
    .select((eb) => [
      'q.query_id',
      'q.visibility',
      'q.status',
      'q.body',
      'q.created_at',
      sql<string>`q.created_at::text`.as('created_at_key'),
      't.topic_id',
      't.title as topic_title',
      'c.cat_id',
      'c.cat_name',
      'c.color',
      'author.user_id as author_id',
      'author.name as author_name',
      'author.occupation as author_occupation',
      'author.avatar_key as author_avatar_key',
      'author.role as author_role',
      // query_replies_thread_idx (query_id, …).
      eb
        .selectFrom('query_replies as r')
        .select(sql<number>`count(*)::int`.as('n'))
        .whereRef('r.query_id', '=', 'q.query_id')
        .where('r.deleted_at', 'is', null)
        .as('reply_count'),
    ]);
}

/** One live query, if `audience` may see it. */
export async function selectQuery(
  db: Db,
  queryId: string,
  audience: PrivateQueryAudience,
): Promise<QueryRow | undefined> {
  const row = await liveQueries(db)
    .where('q.query_id', '=', queryId)
    .where(visibleQuery(audience))
    .executeTakeFirst();
  return row && { ...row, reply_count: row.reply_count ?? 0 };
}

/**
 * One tab of queries, newest first, keyset-paginated: public queries (queries_public_idx, or
 * queries_topic_idx for one topic), or the private queries `audience` may see (its own,
 * queries_author_idx; its categories', queries_topic_idx; or all, queries_private_idx).
 * Fetches limit + 1.
 */
export async function selectQueries(
  db: Db,
  filter: {
    visibility: QueryVisibility;
    audience: PrivateQueryAudience;
    topicId?: string | undefined;
    status?: QueryStatus | undefined;
    limit: number;
    cursor?: Cursor | undefined;
  },
): Promise<QueryRow[]> {
  let query = liveQueries(db)
    .where('q.visibility', '=', filter.visibility)
    .where(visibleQuery(filter.audience));
  if (filter.topicId !== undefined) query = query.where('q.topic_id', '=', filter.topicId);
  if (filter.status !== undefined) query = query.where('q.status', '=', filter.status);
  if (filter.cursor !== undefined) {
    query = query.where(keysetBefore('q.created_at', 'q.query_id', filter.cursor));
  }
  const rows = await query
    .orderBy('q.created_at', 'desc')
    .orderBy('q.query_id', 'desc')
    .limit(filter.limit + 1)
    .execute();
  return rows.map((row) => ({ ...row, reply_count: row.reply_count ?? 0 }));
}

export async function insertQuery(
  db: Db,
  values: { topicId: string; userId: string; visibility: QueryVisibility; body: string },
): Promise<string> {
  const { query_id } = await db
    .insertInto('queries')
    .values({
      topic_id: values.topicId,
      user_id: values.userId,
      visibility: values.visibility,
      body: values.body,
    })
    .returning('query_id')
    .executeTakeFirstOrThrow();
  return query_id;
}

/** Soft delete; its replies become unreachable with it (the purge removes them together). */
export async function softDeleteQuery(db: Db, queryId: string, deletedBy: string) {
  const result = await db
    .updateTable('queries')
    .set({ deleted_at: sql<Date>`now()`, deleted_by: deletedBy })
    .where('query_id', '=', queryId)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  return result.numUpdatedRows > 0n;
}

/* ------------------------------------------------------------------ replies */

/** A query thread is read whole; this bounds it (far beyond any real conversation). */
export const THREAD_LIMIT = 500;

export interface ReplyRow {
  reply_id: string;
  parent_reply_id: string | null;
  body: string | null;
  removed: boolean;
  created_at: Date;
  author_id: string | null;
  author_name: string | null;
  author_occupation: string | null;
  author_avatar_key: string | null;
  author_role: UserRole | null;
}

/**
 * A query's replies in posting order (query_replies_thread_idx): the live ones, plus each
 * removed reply that still has a live reply beneath it, as a placeholder whose text and author
 * are blanked here, in SQL (as comments, comments.repository.ts selectThread). At most
 * THREAD_LIMIT entries.
 */
export async function selectReplies(db: Db, queryId: string): Promise<ReplyRow[]> {
  const { rows } = await sql<ReplyRow>`
    with recursive holders as (
      select p.reply_id, p.parent_reply_id
      from public.query_replies r
      join public.query_replies p on p.reply_id = r.parent_reply_id
      where r.query_id = ${queryId} and r.deleted_at is null and p.deleted_at is not null
      union
      select p.reply_id, p.parent_reply_id
      from holders h
      join public.query_replies p on p.reply_id = h.parent_reply_id
      where p.deleted_at is not null
    ),
    thread as (
      select r.reply_id, r.parent_reply_id, r.user_id, r.body, r.created_at, false as removed
      from public.query_replies r
      where r.query_id = ${queryId} and r.deleted_at is null
      union all
      select r.reply_id, r.parent_reply_id, null, null, r.created_at, true
      from public.query_replies r
      where r.reply_id in (select reply_id from holders)
    )
    select t.reply_id, t.parent_reply_id, t.body, t.removed, t.created_at,
           author.user_id as author_id,
           author.name as author_name,
           author.occupation as author_occupation,
           author.avatar_key as author_avatar_key,
           author.role as author_role
    from thread t
    left join public.users author on author.user_id = t.user_id
    order by t.created_at, t.reply_id
    limit ${THREAD_LIMIT}
  `.execute(db);
  return rows;
}

/** One live reply, shaped like a thread entry (e.g. the one just posted). */
export function selectReply(db: Db, replyId: string): Promise<ReplyRow | undefined> {
  return db
    .selectFrom('query_replies as r')
    .innerJoin('users as author', 'author.user_id', 'r.user_id')
    .select([
      'r.reply_id',
      'r.parent_reply_id',
      'r.body',
      sql<boolean>`false`.as('removed'),
      'r.created_at',
      'author.user_id as author_id',
      'author.name as author_name',
      'author.occupation as author_occupation',
      'author.avatar_key as author_avatar_key',
      'author.role as author_role',
    ])
    .where('r.reply_id', '=', replyId)
    .where('r.deleted_at', 'is', null)
    .executeTakeFirst();
}

/** A live reply of this query, being replied to. */
export async function selectReplyParent(
  db: Db,
  queryId: string,
  replyId: string,
): Promise<{ id: string; authorId: string } | undefined> {
  const row = await db
    .selectFrom('query_replies')
    .select(['reply_id', 'user_id'])
    .where('reply_id', '=', replyId)
    .where('query_id', '=', queryId)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  // A live reply always has its author (query_replies_scrubbed_deleted_check).
  if (row?.user_id == null) return undefined;
  return { id: row.reply_id, authorId: row.user_id };
}

export async function insertReply(
  db: Db,
  values: { queryId: string; parentId: string | null; userId: string; body: string },
): Promise<string> {
  const { reply_id } = await db
    .insertInto('query_replies')
    .values({
      query_id: values.queryId,
      parent_reply_id: values.parentId,
      user_id: values.userId,
      body: values.body,
    })
    .returning('reply_id')
    .executeTakeFirstOrThrow();
  return reply_id;
}

/** Soft delete. Replies beneath stay visible under a "removed" placeholder. */
export async function softDeleteReply(
  db: Db,
  queryId: string,
  replyId: string,
  deletedBy: string,
): Promise<boolean> {
  const result = await db
    .updateTable('query_replies')
    .set({ deleted_at: sql<Date>`now()`, deleted_by: deletedBy })
    .where('reply_id', '=', replyId)
    .where('query_id', '=', queryId)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  return result.numUpdatedRows > 0n;
}

/* ----------------------------------------------------------------- activity */

export interface ActivityRow {
  kind: 'query' | 'reply';
  id: string;
  query_id: string;
  body: string;
  created_at: Date;
  created_at_key: string;
  visibility: QueryVisibility;
  status: QueryStatus;
  cat_id: string;
  cat_name: string;
  color: CategoryColor;
}

/**
 * One person's live queries and replies, newest first, each with its query's visibility,
 * status and topic: only where the query is live, in a live topic, and visible to `audience`
 * (queries_author_idx and query_replies_author_idx, merged). Fetches limit + 1.
 */
export async function selectActivity(
  db: Db,
  authorId: string,
  audience: PrivateQueryAudience,
  page: { limit: number; cursor?: Cursor | undefined },
): Promise<ActivityRow[]> {
  const before = (createdAt: string, id: string) =>
    page.cursor === undefined ? sql<boolean>`true` : keysetBefore(createdAt, id, page.cursor);
  const { rows } = await sql<ActivityRow>`
    select * from (
      (select 'query' as kind, q.query_id as id, q.query_id, q.body, q.created_at,
              q.created_at::text as created_at_key, q.visibility, q.status,
              c.cat_id, c.cat_name, c.color
       from public.queries q
       join public.query_topics t on t.topic_id = q.topic_id and t.deleted_at is null
       join public.categories c on c.cat_id = t.cat_id
       where q.user_id = ${authorId} and q.deleted_at is null
         and ${visibleQuery(audience)}
         and ${before('q.created_at', 'q.query_id')}
       order by q.created_at desc, q.query_id desc
       limit ${page.limit + 1})
      union all
      (select 'reply', r.reply_id, q.query_id, r.body, r.created_at,
              r.created_at::text, q.visibility, q.status,
              c.cat_id, c.cat_name, c.color
       from public.query_replies r
       join public.queries q on q.query_id = r.query_id and q.deleted_at is null
       join public.query_topics t on t.topic_id = q.topic_id and t.deleted_at is null
       join public.categories c on c.cat_id = t.cat_id
       where r.user_id = ${authorId} and r.deleted_at is null
         and ${visibleQuery(audience)}
         and ${before('r.created_at', 'r.reply_id')}
       order by r.created_at desc, r.reply_id desc
       limit ${page.limit + 1})
    ) activity
    order by created_at desc, id desc
    limit ${page.limit + 1}
  `.execute(db);
  return rows;
}
