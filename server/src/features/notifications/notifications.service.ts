import type { Logger } from 'pino';

import type { Db, NotificationType, QueryVisibility } from '../../db/schema.ts';
import { encodeCursor, paginate, type Cursor } from '../../lib/cursor.ts';
import {
  canViewQuery,
  privateQueryAudience,
  seesAdminQueues,
  type Actor,
  type QueryAccess,
} from '../../policies/permissions.ts';
import type { Category } from '../categories/categories.service.ts';
import { findScopedActor, getScopedActor } from '../users/users.service.ts';
import {
  countUnread,
  markRead,
  refreshAdminQueue,
  selectNotifications,
  upsertForAmbassadors,
  upsertNotifications,
  type NotificationRow,
  type Reader,
} from './notifications.repository.ts';

/* ------------------------------------------------------------------- writing */

/**
 * Something happened that people should hear about. Every notification in the app is created
 * through `notify`, from the service that performed the action, once that action has
 * committed (never inside its transaction).
 */
export type NotificationEvent =
  /** A comment or reply was posted on a blog (comments.service). */
  | {
      kind: 'comment_posted';
      actorId: string;
      blog: { id: string; authorId: string };
      /** The comment replied to; null for a top-level comment. */
      parent: { id: string; authorId: string } | null;
    }
  /** A query was asked (queries.service). */
  | {
      kind: 'query_asked';
      actorId: string;
      /** Asked anonymously: who asked is not recorded on the notifications. */
      anonymous: boolean;
      topicId: string;
      categoryId: string;
      visibility: QueryVisibility;
    }
  /** An answer or reply was posted under a query (queries.service). */
  | {
      kind: 'query_replied';
      actorId: string;
      /** The asker replying under her anonymous query: not recorded on the notifications. */
      anonymous: boolean;
      query: QueryAccess & { id: string };
      /** The reply replied to; null for a direct answer. */
      parent: { id: string; authorId: string } | null;
    }
  | { kind: 'application_reviewed'; actorId: string; userId: string; approved: boolean }
  | { kind: 'role_changed'; actorId: string; userId: string; toRole: 'ambassador' | 'member' }
  /** A new or renewed application waits for an admin (sign-up, reapply). */
  | { kind: 'application_received'; userId: string }
  | { kind: 'category_request_opened'; actorId: string }
  | {
      kind: 'category_request_decided';
      actorId: string;
      userId: string;
      requestId: string;
      approved: boolean;
    };

export interface NotifyDeps {
  db: Db;
  log: Logger;
}

/**
 * The one way notifications are created. In-app delivery is the only channel today; an email
 * channel would be one more delivery here, chosen per event kind, with the same guarantee.
 *
 * Never throws for a delivery failure: the action it reports has already succeeded, so a
 * failure is logged (event kind and error only) and the caller carries on.
 */
export async function notify(deps: NotifyDeps, event: NotificationEvent): Promise<void> {
  if (deps.db.isTransaction) {
    throw new Error('notify runs after the action commits, never inside its transaction');
  }
  try {
    await deliverInApp(deps.db, event);
  } catch (error) {
    deps.log.error({ err: error, notification: event.kind }, 'notification not delivered');
  }
}

async function deliverInApp(db: Db, event: NotificationEvent): Promise<void> {
  switch (event.kind) {
    case 'comment_posted':
      await upsertNotifications(db, commentRecipients(event));
      return;
    case 'query_asked':
      // The ambassadors of its category, aggregated per topic; private ones apart.
      await upsertForAmbassadors(db, {
        type: event.visibility === 'private' ? 'new_private_query' : 'new_query',
        categoryId: event.categoryId,
        topicId: event.topicId,
        actorId: event.actorId,
        recordActor: !event.anonymous,
      });
      return;
    case 'query_replied':
      await upsertNotifications(db, await eligible(db, event.query, queryReplyRecipients(event)));
      return;
    case 'application_reviewed':
      await upsertNotifications(db, [
        {
          recipientId: event.userId,
          type: event.approved ? 'application_approved' : 'application_rejected',
          actorId: event.actorId,
        },
      ]);
      return;
    case 'role_changed':
      await upsertNotifications(db, [
        {
          recipientId: event.userId,
          type: event.toRole === 'ambassador' ? 'promoted' : 'demoted',
          actorId: event.actorId,
        },
      ]);
      return;
    case 'application_received':
      await refreshAdminQueue(db, { type: 'pending_profiles', actorId: event.userId });
      return;
    case 'category_request_opened':
      await refreshAdminQueue(db, { type: 'pending_category_requests', actorId: event.actorId });
      return;
    case 'category_request_decided':
      await upsertNotifications(db, [
        {
          recipientId: event.userId,
          type: event.approved ? 'category_request_approved' : 'category_request_rejected',
          actorId: event.actorId,
          categoryRequestId: event.requestId,
        },
      ]);
      return;
  }
}

/**
 * One notification per person, the most specific first, never for the person who acted:
 * `add` drops the actor and anyone already listed. `recordActor` false: the rows don't name
 * who acted (an anonymous asker); the API never sends the actor anyway.
 */
function recipientList(actorId: string, recordActor = true) {
  const rows: NotificationRow[] = [];
  const add = (row: Omit<NotificationRow, 'actorId'>) => {
    if (row.recipientId === actorId) return;
    if (rows.some((existing) => existing.recipientId === row.recipientId)) return;
    rows.push({ ...row, actorId: recordActor ? actorId : null });
  };
  return { rows, add };
}

/**
 * Who hears about a comment on a blog: the author of the comment replied to ("replies to your
 * comment"), then the blog's author ("comments on your blog").
 */
export function commentRecipients(
  event: Extract<NotificationEvent, { kind: 'comment_posted' }>,
): NotificationRow[] {
  const { blog, parent } = event;
  const { rows, add } = recipientList(event.actorId);
  if (parent) {
    add({
      recipientId: parent.authorId,
      type: 'comment_reply',
      blogId: blog.id,
      commentId: parent.id,
    });
  }
  add({ recipientId: blog.authorId, type: 'blog_comment', blogId: blog.id });
  return rows;
}

/**
 * Who hears about an answer or reply under a query: its asker ("replies to your query"), then
 * the author of the reply replied to, if someone else ("replies to your answer"). Before they
 * are written, `eligible` drops anyone who may not see the query.
 */
export function queryReplyRecipients(
  event: Extract<NotificationEvent, { kind: 'query_replied' }>,
): NotificationRow[] {
  const { query, parent } = event;
  const { rows, add } = recipientList(event.actorId, !event.anonymous);
  add({ recipientId: query.authorId, type: 'query_reply', queryId: query.id });
  if (parent) add({ recipientId: parent.authorId, type: 'answer_reply', replyId: parent.id });
  return rows;
}

/**
 * Only people who may see the query hear about it: for a private query, each recipient's role,
 * status and categories are read now and checked with canViewQuery (an ambassador who answered
 * and has since lost the category hears nothing more). A public query is for everyone.
 */
async function eligible(
  db: Db,
  query: QueryAccess,
  rows: NotificationRow[],
): Promise<NotificationRow[]> {
  if (query.visibility === 'public') return rows;
  const checks = await Promise.all(
    rows.map(async (row) => {
      const recipient = await findScopedActor(db, row.recipientId);
      return recipient !== undefined && canViewQuery(recipient, query);
    }),
  );
  return rows.filter((_row, index) => checks[index] === true);
}

/* ------------------------------------------------------------------- reading */

export interface NotificationDto {
  id: string;
  type: NotificationType;
  /**
   * Events folded into it while unread ("3 new comments"). For an admin queue: how many
   * items wait right now.
   */
  count: number;
  read: boolean;
  createdAt: string;
  /** The latest event. */
  updatedAt: string;
  /** Opaque. Sent back with the id to mark it read (POST /me/notifications/read). */
  version: string;
  /**
   * What it is about, while that still exists: a blog (and comment); a topic of Queries; or a
   * query (and the reply replied to), named by its topic's category. Never the text of any of
   * them. Null for notifications about the account or an admin queue, and once the target has
   * been removed.
   */
  target: NotificationTarget | null;
  /** False when what it was about has been removed: shown without a link. */
  available: boolean;
}

export type NotificationTarget =
  | { kind: 'blog'; blogId: string; blogTitle: string; commentId: string | null }
  | { kind: 'topic'; topicId: string; category: Category }
  | {
      kind: 'query';
      queryId: string;
      visibility: QueryVisibility;
      category: Category;
      /** answer_reply: the reply that was replied to. */
      replyId: string | null;
    };

/** What each type with a target is about. */
const TARGET_KIND: Partial<Record<NotificationType, NotificationTarget['kind']>> = {
  blog_comment: 'blog',
  comment_reply: 'blog',
  new_query: 'topic',
  new_private_query: 'topic',
  query_reply: 'query',
  answer_reply: 'query',
};

/**
 * The viewer's notifications, latest activity first. The text of comments, queries and replies
 * is never included, and those about private queries only while the viewer may see them.
 */
export async function listNotifications(
  db: Db,
  viewer: Actor,
  page: { limit: number; cursor?: Cursor | undefined },
  includeQueries: boolean,
): Promise<{ notifications: NotificationDto[]; nextCursor: string | null }> {
  const rows = await selectNotifications(db, await readerOf(db, viewer, includeQueries), page);
  const { items, nextCursor } = paginate(rows, page.limit, (row) =>
    encodeCursor({ createdAt: row.version, id: row.notification_id }),
  );
  return {
    notifications: items.map((row) => {
      const target = targetOf(row);
      return {
        id: row.notification_id,
        type: row.type,
        count: row.count,
        read: row.read_at !== null,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
        version: row.version,
        target,
        available: TARGET_KIND[row.type] === undefined || target !== null,
      };
    }),
    nextCursor,
  };
}

type NotificationListRow = Awaited<ReturnType<typeof selectNotifications>>[number];

/** The target, while it and everything above it is live; else null. */
function targetOf(row: NotificationListRow): NotificationTarget | null {
  const category =
    row.cat_id !== null && row.cat_name !== null && row.color !== null
      ? { id: row.cat_id, name: row.cat_name, color: row.color }
      : null;
  switch (TARGET_KIND[row.type]) {
    case 'blog':
      if (row.blog_id === null || row.blog_title === null || row.blog_live !== true) return null;
      if (row.comment_id !== null && row.comment_live !== true) return null;
      return {
        kind: 'blog',
        blogId: row.blog_id,
        blogTitle: row.blog_title,
        commentId: row.comment_id,
      };
    case 'topic':
      if (row.topic_id === null || row.topic_live !== true || category === null) return null;
      return { kind: 'topic', topicId: row.topic_id, category };
    case 'query':
      if (
        row.query_id === null ||
        row.query_visibility === null ||
        row.query_live !== true ||
        row.topic_live !== true ||
        category === null ||
        (row.reply_id !== null && row.reply_live !== true)
      ) {
        return null;
      }
      return {
        kind: 'query',
        queryId: row.query_id,
        visibility: row.query_visibility,
        category,
        replyId: row.reply_id,
      };
    default:
      return null;
  }
}

/** The bell's number: what the list would show unread. */
export async function getUnreadCount(
  db: Db,
  viewer: Actor,
  includeQueries: boolean,
): Promise<number> {
  return countUnread(db, await readerOf(db, viewer, includeQueries));
}

/**
 * The viewer as notifications are read for her: queues, the private queries she may see now,
 * and whether her client shows notifications about Queries at all (`include=queries`).
 */
async function readerOf(db: Db, viewer: Actor, includeQueries: boolean): Promise<Reader> {
  return {
    recipientId: viewer.id,
    showQueues: seesAdminQueues(viewer),
    showQueries: includeQueries,
    audience: privateQueryAudience(await getScopedActor(db, viewer)),
  };
}

/**
 * Marks the notifications the viewer was shown as read, each only if unchanged since (see
 * markRead), and answers with the bell's new number.
 */
export async function markNotificationsRead(
  db: Db,
  viewer: Actor,
  shown: readonly { id: string; version: string }[],
  includeQueries: boolean,
): Promise<number> {
  await markRead(db, viewer.id, shown);
  return getUnreadCount(db, viewer, includeQueries);
}
