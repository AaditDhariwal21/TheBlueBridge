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
  /** Who asked: for permission checks only, never sent (see QueryReader). */
  user_id: string;
  visibility: QueryVisibility;
  is_anonymous: boolean;
  cat_id: string;
}

export function selectQueryAccess(db: Db, queryId: string): Promise<QueryAccessRow | undefined> {
  return db
    .selectFrom('queries as q')
    .innerJoin('query_topics as t', 't.topic_id', 'q.topic_id')
    .select(['q.query_id', 'q.topic_id', 'q.user_id', 'q.visibility', 'q.is_anonymous', 't.cat_id'])
    .where('q.query_id', '=', queryId)
    .where('q.deleted_at', 'is', null)
    .where('t.deleted_at', 'is', null)
    .executeTakeFirst();
}

/**
 * Who is reading, which decides the identity a row may carry. Every read of a query or reply
 * that returns its author takes one, so who is behind an anonymous query is decided here, in
 * SQL, and never leaves the database for anyone else (see askerHidden).
 */
export interface QueryReader {
  viewerId: string;
  /** policies/permissions.ts seesAnonymousAuthors: nobody today. */
  seesAnonymousAuthors: boolean;
}

/**
 * True where a row's author must not be shown to this reader: the asker of an anonymous query,
 * on the query itself and on her own replies under it (`authorId`: the reply's author; omitted
 * for the query). The asker is hidden from herself too; she is told the query is hers (`mine`)
 * instead. Uses the `q` (queries) alias.
 */
function askerHidden(reader: QueryReader, authorId?: RawBuilder<unknown>): RawBuilder<boolean> {
  if (reader.seesAnonymousAuthors) return sql<boolean>`false`;
  return authorId === undefined
    ? sql<boolean>`q.is_anonymous`
    : sql<boolean>`(q.is_anonymous and ${authorId} = q.user_id)`;
}

/** An author column, or null where the author is hidden. */
function unlessHidden<T>(hidden: RawBuilder<boolean>, column: string) {
  return sql<T | null>`case when ${hidden} then null else ${sql.ref(column)} end`;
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
  /** Asked anonymously: the author columns are null (unless the reader sees anonymous authors). */
  is_anonymous: boolean;
  /** Asked by the reader. */
  mine: boolean;
  author_id: string | null;
  author_name: string | null;
  author_occupation: string | null;
  author_avatar_key: string | null;
  author_role: UserRole | null;
  reply_count: number;
}

/** Live queries in live topics, with what a card shows, as `reader` may see them. */
function liveQueries(db: Db, reader: QueryReader) {
  const hidden = askerHidden(reader);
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
      'q.is_anonymous',
      sql<boolean>`q.user_id = ${reader.viewerId}::uuid`.as('mine'),
      unlessHidden<string>(hidden, 'author.user_id').as('author_id'),
      unlessHidden<string>(hidden, 'author.name').as('author_name'),
      unlessHidden<string>(hidden, 'author.occupation').as('author_occupation'),
      unlessHidden<string>(hidden, 'author.avatar_key').as('author_avatar_key'),
      unlessHidden<UserRole>(hidden, 'author.role').as('author_role'),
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
  reader: QueryReader,
): Promise<QueryRow | undefined> {
  const row = await liveQueries(db, reader)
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
  reader: QueryReader,
  filter: {
    visibility: QueryVisibility;
    audience: PrivateQueryAudience;
    topicId?: string | undefined;
    status?: QueryStatus | undefined;
    limit: number;
    cursor?: Cursor | undefined;
  },
): Promise<QueryRow[]> {
  let query = liveQueries(db, reader)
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
  values: {
    topicId: string;
    userId: string;
    visibility: QueryVisibility;
    anonymous: boolean;
    body: string;
  },
): Promise<string> {
  const { query_id } = await db
    .insertInto('queries')
    .values({
      topic_id: values.topicId,
      user_id: values.userId,
      visibility: values.visibility,
      is_anonymous: values.anonymous,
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
  /** Written by the query's asker (false for a removed reply). */
  by_asker: boolean;
  /** By the asker of an anonymous query: the author columns are null. */
  anonymous: boolean;
  author_id: string | null;
  author_name: string | null;
  author_occupation: string | null;
  author_avatar_key: string | null;
  author_role: UserRole | null;
}

/** The author columns of a reply `r`, under its query `q`, as `reader` may see them. */
function replyAuthorColumns(reader: QueryReader) {
  const hidden = askerHidden(reader, sql.ref('r.user_id'));
  return sql`
    coalesce(r.user_id = q.user_id, false) as by_asker,
    coalesce(${hidden}, false) as anonymous,
    case when ${hidden} then null else author.user_id end as author_id,
    case when ${hidden} then null else author.name end as author_name,
    case when ${hidden} then null else author.occupation end as author_occupation,
    case when ${hidden} then null else author.avatar_key end as author_avatar_key,
    case when ${hidden} then null else author.role end as author_role
  `;
}

/**
 * A query's replies in posting order (query_replies_thread_idx): the live ones, plus each
 * removed reply that still has a live reply beneath it, as a placeholder whose text and author
 * are blanked here, in SQL (as comments, comments.repository.ts selectThread). The asker's own
 * replies under an anonymous query come without their author (replyAuthorColumns). At most
 * THREAD_LIMIT entries.
 */
export async function selectReplies(
  db: Db,
  queryId: string,
  reader: QueryReader,
): Promise<ReplyRow[]> {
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
    select r.reply_id, r.parent_reply_id, r.body, r.removed, r.created_at,
           ${replyAuthorColumns(reader)}
    from thread r
    join public.queries q on q.query_id = ${queryId}
    left join public.users author on author.user_id = r.user_id
    order by r.created_at, r.reply_id
    limit ${THREAD_LIMIT}
  `.execute(db);
  return rows;
}

/** One live reply, shaped like a thread entry (e.g. the one just posted). */
export async function selectReply(
  db: Db,
  replyId: string,
  reader: QueryReader,
): Promise<ReplyRow | undefined> {
  const { rows } = await sql<ReplyRow>`
    select r.reply_id, r.parent_reply_id, r.body, false as removed, r.created_at,
           ${replyAuthorColumns(reader)}
    from public.query_replies r
    join public.queries q on q.query_id = r.query_id
    join public.users author on author.user_id = r.user_id
    where r.reply_id = ${replyId} and r.deleted_at is null
  `.execute(db);
  return rows[0];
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
  /** An anonymous query, or the asker's own reply under one. */
  anonymous: boolean;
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
 *
 * `withAnonymous`: whether her anonymous queries, and her own replies under them, are listed.
 * Only on her own account; never on a profile anyone opens, where they would name her.
 */
export async function selectActivity(
  db: Db,
  authorId: string,
  audience: PrivateQueryAudience,
  page: { limit: number; cursor?: Cursor | undefined },
  withAnonymous: boolean,
): Promise<ActivityRow[]> {
  const before = (createdAt: string, id: string) =>
    page.cursor === undefined ? sql<boolean>`true` : keysetBefore(createdAt, id, page.cursor);
  const anonymousQuery = sql<boolean>`q.is_anonymous`;
  const anonymousReply = sql<boolean>`(q.is_anonymous and r.user_id = q.user_id)`;
  const listed = (anonymous: RawBuilder<boolean>) =>
    withAnonymous ? sql<boolean>`true` : sql<boolean>`not ${anonymous}`;
  const { rows } = await sql<ActivityRow>`
    select * from (
      (select 'query' as kind, q.query_id as id, q.query_id, ${anonymousQuery} as anonymous,
              q.body, q.created_at, q.created_at::text as created_at_key, q.visibility, q.status,
              c.cat_id, c.cat_name, c.color
       from public.queries q
       join public.query_topics t on t.topic_id = q.topic_id and t.deleted_at is null
       join public.categories c on c.cat_id = t.cat_id
       where q.user_id = ${authorId} and q.deleted_at is null
         and ${visibleQuery(audience)}
         and ${listed(anonymousQuery)}
         and ${before('q.created_at', 'q.query_id')}
       order by q.created_at desc, q.query_id desc
       limit ${page.limit + 1})
      union all
      (select 'reply', r.reply_id, q.query_id, ${anonymousReply}, r.body, r.created_at,
              r.created_at::text, q.visibility, q.status,
              c.cat_id, c.cat_name, c.color
       from public.query_replies r
       join public.queries q on q.query_id = r.query_id and q.deleted_at is null
       join public.query_topics t on t.topic_id = q.topic_id and t.deleted_at is null
       join public.categories c on c.cat_id = t.cat_id
       where r.user_id = ${authorId} and r.deleted_at is null
         and ${visibleQuery(audience)}
         and ${listed(anonymousReply)}
         and ${before('r.created_at', 'r.reply_id')}
       order by r.created_at desc, r.reply_id desc
       limit ${page.limit + 1})
    ) activity
    order by created_at desc, id desc
    limit ${page.limit + 1}
  `.execute(db);
  return rows;
}
