import { sql, type ExpressionBuilder } from 'kysely';

import type { Database, Db, NotificationType } from '../../db/schema.ts';
import { keysetBefore, type Cursor } from '../../lib/cursor.ts';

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
}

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
      })),
    )
    .onConflict((oc) =>
      oc
        .columns(['recipient_id', 'type', 'blog_id', 'comment_id', 'category_request_id'])
        .where('read_at', 'is', null)
        .where('type', 'not in', QUEUE_TYPES)
        .doUpdateSet(foldEvent),
    )
    .execute();
}

/**
 * "N new queries in <Query Blog>" for every approved ambassador of the category except the
 * asker: one INSERT ... SELECT, however many ambassadors there are (user_categories_cat_idx).
 */
export async function upsertForAmbassadors(
  db: Db,
  values: { categoryId: string; blogId: string; actorId: string },
): Promise<void> {
  await db
    .insertInto('notifications')
    .columns(['recipient_id', 'type', 'actor_id', 'blog_id'])
    .expression((eb) =>
      eb
        .selectFrom('user_categories as uc')
        .innerJoin('users as u', 'u.user_id', 'uc.user_id')
        .select([
          'uc.user_id',
          sql<NotificationType>`'new_query'`.as('type'),
          sql<string>`${values.actorId}::uuid`.as('actor_id'),
          sql<string>`${values.blogId}::uuid`.as('blog_id'),
        ])
        .where('uc.cat_id', '=', values.categoryId)
        .where('u.role', '=', 'ambassador')
        .where('u.status', '=', 'approved')
        .where('uc.user_id', '<>', values.actorId)
        .orderBy('uc.user_id'),
    )
    .onConflict((oc) =>
      oc
        .columns(['recipient_id', 'type', 'blog_id', 'comment_id', 'category_request_id'])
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

type Scope = ExpressionBuilder<Database & { n: Database['notifications'] }, 'n'>;

/**
 * Admin queues are shown to admins only, and only while something waits: a queue another
 * admin has emptied disappears from the list and from the count at once. The existence
 * checks are single index probes (users_pending_queue_idx, category_change_requests_pending_idx).
 */
function visible(eb: Scope, showQueues: boolean) {
  const notQueue = eb('n.type', 'not in', QUEUE_TYPES);
  if (!showQueues) return notQueue;
  return eb.or([
    notQueue,
    eb.and([
      eb('n.type', '=', 'pending_profiles'),
      eb.exists(
        eb.selectFrom('users as pu').select('pu.user_id').where('pu.status', '=', 'pending'),
      ),
    ]),
    eb.and([
      eb('n.type', '=', 'pending_category_requests'),
      eb.exists(
        eb
          .selectFrom('category_change_requests as pr')
          .select('pr.request_id')
          .where('pr.status', '=', 'pending'),
      ),
    ]),
  ]);
}

/**
 * One person's notifications, latest activity first (notifications_recipient_idx), with what
 * each is about: the blog (title, type, whether it is still live) and the comment (whether it
 * is still live). A queue's count is how many items wait now. Fetches limit + 1.
 */
export function selectNotifications(
  db: Db,
  recipientId: string,
  options: { showQueues: boolean; limit: number; cursor?: Cursor | undefined },
) {
  let query = db
    .selectFrom('notifications as n')
    .leftJoin('blogs as b', 'b.blog_id', 'n.blog_id')
    .leftJoin('comments as c', 'c.comment_id', 'n.comment_id')
    .where('n.recipient_id', '=', recipientId)
    .where((eb) => visible(eb, options.showQueues));
  if (options.cursor !== undefined) {
    query = query.where(keysetBefore('n.updated_at', 'n.notification_id', options.cursor));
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
      'b.type as blog_type',
      sql<boolean | null>`b.deleted_at is null`.as('blog_live'),
      'c.comment_id',
      sql<boolean | null>`c.deleted_at is null`.as('comment_live'),
    ])
    .orderBy('n.updated_at', 'desc')
    .orderBy('n.notification_id', 'desc')
    .limit(options.limit + 1)
    .execute();
}

/** How many are unread, as the bell shows it (notifications_unread_idx). */
export async function countUnread(
  db: Db,
  recipientId: string,
  showQueues: boolean,
): Promise<number> {
  const row = await db
    .selectFrom('notifications as n')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('n.recipient_id', '=', recipientId)
    .where('n.read_at', 'is', null)
    .where((eb) => visible(eb, showQueues))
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
