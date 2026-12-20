import { sql } from 'kysely';

import type { Db, NotificationType } from '../../db/schema.ts';
import { keysetBefore, type Cursor } from '../../lib/cursor.ts';
import type { PrivateQueryAudience } from '../../policies/permissions.ts';
import { visibleQuery } from '../queries/queries.repository.ts';

/** The admin queues: one standing row per admin, counted live (see 0017). */
export const QUEUE_TYPES = [
  'pending_profiles',
  'pending_category_requests',
] as const satisfies NotificationType[];

/** One notification to write for one person (an aggregating type, never a queue). */
export interface NotificationRow {
  recipientId: string;
  type: Exclude<NotificationType, (typeof QUEUE_TYPES)[number]>;
  actorId: string | null;
  blogId?: string;
  commentId?: string;
  categoryRequestId?: string;
  queryId?: string;
  replyId?: string;
}

/** The aggregation key (notifications_unread_key): recipient, type and every target column. */
const UNREAD_KEY = [
  'recipient_id',
  'type',
  'blog_id',
  'comment_id',
  'category_request_id',
  'topic_id',
  'query_id',
  'reply_id',
] as const;

/**
 * Writes notifications, folding each into the recipient's unread one of the same type and
 * target if there is one (notifications_unread_key): `count` goes up and `updated_at` moves.
 * One statement, so concurrent events for the same row serialise on the index entry and
 * every event is counted. Rows go in recipient order, so two such statements never wait on
 * each other in opposite orders.
 */
export async function upsertNotifications(db: Db, rows: readonly NotificationRow[]): Promise<void> {
  if (rows.length === 0) return;
  const ordered = [...rows].sort((a, b) => a.recipientId.localeCompare(b.recipientId));
  await db
    .insertInto('notifications')
    .values(
      ordered.map((row) => ({
        recipient_id: row.recipientId,
        type: row.type,
        actor_id: row.actorId,
        blog_id: row.blogId ?? null,
        comment_id: row.commentId ?? null,
        category_request_id: row.categoryRequestId ?? null,
        query_id: row.queryId ?? null,
        reply_id: row.replyId ?? null,
      })),
    )
    .onConflict((oc) =>
      oc
        .columns(UNREAD_KEY)
        .where('read_at', 'is', null)
        .where('type', 'not in', QUEUE_TYPES)
        .doUpdateSet(foldEvent),
    )
    .execute();
}

/**
 * "N new (private) queries in <topic>" for every approved ambassador of its category except the
 * asker: one INSERT ... SELECT, however many ambassadors there are (user_categories_cat_idx),
 * all or nothing. These are exactly the people besides admins who may see the topic's private
 * queries (canViewQuery); the list re-checks when it is read. `recordActor` false (an
 * anonymous query): the rows don't name the asker.
 */
export async function upsertForAmbassadors(
  db: Db,
  values: {
    type: 'new_query' | 'new_private_query';
    categoryId: string;
    topicId: string;
    actorId: string;
    recordActor: boolean;
  },
): Promise<void> {
  await db
    .insertInto('notifications')
    .columns(['recipient_id', 'type', 'actor_id', 'topic_id'])
    .expression((eb) =>
      eb
        .selectFrom('user_categories as uc')
        .innerJoin('users as u', 'u.user_id', 'uc.user_id')
        .select([
          'uc.user_id',
          sql<NotificationType>`${values.type}::text`.as('type'),
          sql<string | null>`${values.recordActor ? values.actorId : null}::uuid`.as('actor_id'),
          sql<string>`${values.topicId}::uuid`.as('topic_id'),
        ])
        .where('uc.cat_id', '=', values.categoryId)
        .where('u.role', '=', 'ambassador')
        .where('u.status', '=', 'approved')
        .where('uc.user_id', '<>', values.actorId)
        .orderBy('uc.user_id'),
    )
    .onConflict((oc) =>
      oc
        .columns(UNREAD_KEY)
        .where('read_at', 'is', null)
        .where('type', 'not in', QUEUE_TYPES)
        .doUpdateSet(foldEvent),
    )
    .execute();
}

/**
 * Something new joined an admin queue: every approved admin's standing row for it becomes
 * unread again, or is created (notifications_queue_key). One INSERT ... SELECT for all admins
 * (users_directory_idx: approved, role rank 0). How many wait is counted when read.
 */
export async function refreshAdminQueue(
  db: Db,
  values: { type: (typeof QUEUE_TYPES)[number]; actorId: string },
): Promise<void> {
  await db
    .insertInto('notifications')
    .columns(['recipient_id', 'type', 'actor_id'])
    .expression((eb) =>
      eb
        .selectFrom('users as u')
        .select([
          'u.user_id',
          sql<NotificationType>`${values.type}::text`.as('type'),
          sql<string>`${values.actorId}::uuid`.as('actor_id'),
        ])
        .where('u.status', '=', 'approved')
        .where('u.role_rank', '=', 0)
        .where('u.user_id', '<>', values.actorId)
        .orderBy('u.user_id'),
    )
    .onConflict((oc) =>
      oc
        .columns(['recipient_id', 'type'])
        .where('type', 'in', QUEUE_TYPES)
        .doUpdateSet({
          read_at: null,
          actor_id: sql<string | null>`excluded.actor_id`,
          updated_at: sql<Date>`clock_timestamp()`,
        }),
    )
    .execute();
}

/**
 * One more event folded into an unread notification. clock_timestamp(), not now(): each
 * event gives the row a new version, even two in one transaction.
 */
const foldEvent = {
  count: sql<number>`notifications.count + 1`,
  actor_id: sql<string | null>`excluded.actor_id`,
  updated_at: sql<Date>`clock_timestamp()`,
};

/* ----------------------------------------------------------------------- reading */

/** Whom a list or count is for: the recipient, whether she sees admin queues, her audience. */
export interface Reader {
  recipientId: string;
  showQueues: boolean;
  /** False for clients from before Queries, which can't show notifications about them. */
  showQueries: boolean;
  /** The private queries she may see now (privateQueryAudience). */
  audience: PrivateQueryAudience;
}

/**
 * Each notification with what it is about. Blog types: the blog and comment. Query types: the
 * topic (new_query, new_private_query), the query (query_reply), or the reply and its query
 * (answer_reply), with the topic and its category. Primary-key lookups; left joins, so every
 * other type passes through.
 */
function withTargets(db: Db) {
  return db
    .selectFrom('notifications as n')
    .leftJoin('blogs as b', 'b.blog_id', 'n.blog_id')
    .leftJoin('comments as c', 'c.comment_id', 'n.comment_id')
    .leftJoin('query_replies as nr', 'nr.reply_id', 'n.reply_id')
    .leftJoin('queries as nq', (join) =>
      join.on(sql<boolean>`nq.query_id = coalesce(n.query_id, nr.query_id)`),
    )
    .leftJoin('query_topics as nt', (join) =>
      join.on(sql<boolean>`nt.topic_id = coalesce(n.topic_id, nq.topic_id)`),
    )
    .leftJoin('categories as nc', 'nc.cat_id', 'nt.cat_id');
}

const literals = (values: readonly string[]) => sql.join(values.map((value) => sql.lit(value)));
const QUERY_TYPES = ['new_query', 'new_private_query', 'query_reply', 'answer_reply'] as const;
/** Shown to whoever they were written for. */
const OPEN_TYPES = sql<boolean>`n.type not in (${literals([...QUEUE_TYPES, ...QUERY_TYPES])})`;

/**
 * What the reader may be shown:
 * - About Queries: only to clients that show them (Reader.showQueries).
 * - About a private query, or the private queries of a topic: only while she may see it now
 *   (visibleQuery, the SQL form of canViewQuery). Someone who lost access since (a category
 *   removed, a demotion, a suspension) no longer sees the notification, nor counts it.
 * - Admin queues: admins only, and only while something waits: a queue another admin has
 *   emptied disappears from the list and from the count at once. The existence checks are
 *   single index probes (users_pending_queue_idx, category_change_requests_pending_idx).
 */
function visible(reader: Reader) {
  const allowed = [OPEN_TYPES];
  if (reader.showQueries) {
    allowed.push(
      sql<boolean>`n.type = 'new_query'`,
      sql<boolean>`(n.type = 'new_private_query' and ${visibleQuery(reader.audience, {
        visibility: sql.lit('private'),
        authorId: null,
        categoryId: sql.ref('nt.cat_id'),
      })})`,
      sql<boolean>`(n.type in ('query_reply', 'answer_reply') and ${visibleQuery(reader.audience, {
        visibility: sql.ref('nq.visibility'),
        authorId: sql.ref('nq.user_id'),
        categoryId: sql.ref('nt.cat_id'),
      })})`,
    );
  }
  if (reader.showQueues) {
    allowed.push(
      sql<boolean>`(n.type = 'pending_profiles'
        and exists (select 1 from public.users pu where pu.status = 'pending'))`,
      sql<boolean>`(n.type = 'pending_category_requests'
        and exists (select 1 from public.category_change_requests pr where pr.status = 'pending'))`,
    );
  }
  return sql<boolean>`(${sql.join(allowed, sql` or `)})`;
}

/**
 * One person's notifications, latest activity first (notifications_recipient_idx), with what
 * each is about: the blog (title, whether it is still live) and the comment (whether it is
 * still live); or the topic, query or reply (its category, the query's visibility, whether
 * they are still live). Never the text of a comment, query or reply. A queue's count is how
 * many items wait now. Fetches limit + 1.
 */
export function selectNotifications(
  db: Db,
  reader: Reader,
  page: { limit: number; cursor?: Cursor | undefined },
) {
  let query = withTargets(db)
    .where('n.recipient_id', '=', reader.recipientId)
    .where(visible(reader));
  if (page.cursor !== undefined) {
    query = query.where(keysetBefore('n.updated_at', 'n.notification_id', page.cursor));
  }
  return query
    .select([
      'n.notification_id',
      'n.type',
      'n.read_at',
      'n.created_at',
      'n.updated_at',
      // Exact (microseconds): the row's version, and the cursor's sort key.
      sql<string>`n.updated_at::text`.as('version'),
      sql<number>`case n.type
        when 'pending_profiles' then
          (select count(*)::int from public.users where status = 'pending')
        when 'pending_category_requests' then
          (select count(*)::int from public.category_change_requests where status = 'pending')
        else n.count
      end`.as('count'),
      'b.blog_id',
      'b.title as blog_title',
      sql<boolean | null>`b.deleted_at is null`.as('blog_live'),
      'c.comment_id',
      sql<boolean | null>`c.deleted_at is null`.as('comment_live'),
      'nt.topic_id',
      sql<boolean | null>`nt.deleted_at is null`.as('topic_live'),
      'nq.query_id',
      'nq.visibility as query_visibility',
      sql<boolean | null>`nq.deleted_at is null`.as('query_live'),
      'nr.reply_id',
      sql<boolean | null>`nr.deleted_at is null`.as('reply_live'),
      'nc.cat_id',
      'nc.cat_name',
      'nc.color',
    ])
    .orderBy('n.updated_at', 'desc')
    .orderBy('n.notification_id', 'desc')
    .limit(page.limit + 1)
    .execute();
}

/** How many are unread, as the bell shows it (notifications_unread_idx). */
export async function countUnread(db: Db, reader: Reader): Promise<number> {
  const row = await withTargets(db)
    .select(sql<number>`count(*)::int`.as('n'))
    .where('n.recipient_id', '=', reader.recipientId)
    .where('n.read_at', 'is', null)
    .where(visible(reader))
    .executeTakeFirstOrThrow();
  return row.n;
}

/**
 * Marks exactly these notifications as read, each only if it is still the version that was
 * shown: an event folded in after it was fetched moved its `updated_at`, so it stays unread
 * and the person sees the new count next time. Someone else's ids match nothing.
 */
export async function markRead(
  db: Db,
  recipientId: string,
  items: readonly { id: string; version: string }[],
): Promise<void> {
  if (items.length === 0) return;
  await sql`
    update public.notifications n
    set read_at = now()
    from unnest(${items.map((item) => item.id)}::uuid[], ${items.map((item) => item.version)}::timestamptz[])
      as shown(id, version)
    where n.notification_id = shown.id
      and n.updated_at = shown.version
      and n.recipient_id = ${recipientId}
      and n.read_at is null
  `.execute(db);
}
