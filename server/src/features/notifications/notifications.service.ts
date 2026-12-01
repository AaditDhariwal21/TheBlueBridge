import type { Logger } from 'pino';

import type { BlogType, Db, NotificationType } from '../../db/schema.ts';
import { encodeCursor, paginate, type Cursor } from '../../lib/cursor.ts';
import type { Actor } from '../../policies/permissions.ts';
import { seesAdminQueues } from '../../policies/permissions.ts';
import {
  countUnread,
  markRead,
  refreshAdminQueue,
  selectNotifications,
  upsertForAmbassadors,
  upsertNotifications,
  type NotificationRow,
} from './notifications.repository.ts';

/* ------------------------------------------------------------------- writing */

/**
 * Something happened that people should hear about. Every notification in the app is created
 * through `notify`, from the service that performed the action, once that action has
 * committed (never inside its transaction).
 */
export type NotificationEvent =
  /** A comment, query or reply was posted (comments.service). */
  | {
      kind: 'comment_posted';
      actorId: string;
      blog: { id: string; type: BlogType; authorId: string; categoryIds: readonly string[] };
      /** Null for a top-level comment or a new query. */
      parent: {
        id: string;
        authorId: string;
        /** The top-level comment the reply hangs from (on a Query Blog: the query). */
        rootId: string;
        /** Null when that top-level comment was removed. */
        rootAuthorId: string | null;
      } | null;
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
    case 'comment_posted': {
      const { blog, parent, actorId } = event;
      if (blog.type === 'query' && parent === null) {
        // A new query: the ambassadors of its category, aggregated per Query Blog.
        const [categoryId] = blog.categoryIds;
        if (categoryId === undefined) return;
        await upsertForAmbassadors(db, { categoryId, blogId: blog.id, actorId });
        return;
      }
      await upsertNotifications(db, commentRecipients(event));
      return;
    }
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
 * Who hears about a comment or reply, one notification each, the most specific first:
 * - on a discussion blog: the author of the comment replied to ("replies to your comment"),
 *   then the blog's author ("comments on your blog");
 * - under a query: its asker ("replies to your query"), then the author of the answer
 *   replied to, if someone else ("replies to your comment").
 * Never the person who posted it.
 */
export function commentRecipients(
  event: Extract<NotificationEvent, { kind: 'comment_posted' }>,
): NotificationRow[] {
  const { blog, parent, actorId } = event;
  const rows: NotificationRow[] = [];
  const add = (
    row: Omit<NotificationRow, 'actorId' | 'recipientId'> & { recipientId: string | null },
  ) => {
    const { recipientId } = row;
    if (recipientId === null || recipientId === actorId) return;
    if (rows.some((existing) => existing.recipientId === recipientId)) return;
    rows.push({ ...row, recipientId, actorId });
  };

  if (blog.type === 'discussion') {
    if (parent) {
      add({
        recipientId: parent.authorId,
        type: 'comment_reply',
        blogId: blog.id,
        commentId: parent.id,
      });
    }
    add({ recipientId: blog.authorId, type: 'blog_comment', blogId: blog.id });
  } else if (parent) {
    add({
      recipientId: parent.rootAuthorId,
      type: 'query_reply',
      blogId: blog.id,
      commentId: parent.rootId,
    });
    add({
      recipientId: parent.authorId,
      type: 'comment_reply',
      blogId: blog.id,
      commentId: parent.id,
    });
  }
  return rows;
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
   * The blog (and comment) it is about, while they still exist. Null for notifications about
   * the account or an admin queue, and once the target has been removed.
   */
  target: {
    blogId: string;
    blogTitle: string;
    blogType: BlogType;
    commentId: string | null;
  } | null;
  /** False when what it was about has been removed: shown without a link. */
  available: boolean;
}

/** Types whose target is a blog, or a comment on one. */
const BLOG_TARGETS: ReadonlySet<NotificationType> = new Set([
  'blog_comment',
  'new_query',
  'comment_reply',
  'query_reply',
]);

/** The viewer's notifications, latest activity first. Comment text is never included. */
export async function listNotifications(
  db: Db,
  viewer: Actor,
  page: { limit: number; cursor?: Cursor | undefined },
): Promise<{ notifications: NotificationDto[]; nextCursor: string | null }> {
  const rows = await selectNotifications(db, viewer.id, {
    ...page,
    showQueues: seesAdminQueues(viewer),
  });
  const { items, nextCursor } = paginate(rows, page.limit, (row) =>
    encodeCursor({ createdAt: row.version, id: row.notification_id }),
  );
  return {
    notifications: items.map((row) => {
      const aboutBlog = BLOG_TARGETS.has(row.type);
      const available =
        !aboutBlog ||
        (row.blog_live === true && (row.comment_id === null || row.comment_live === true));
      return {
        id: row.notification_id,
        type: row.type,
        count: row.count,
        read: row.read_at !== null,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
        version: row.version,
        target:
          aboutBlog &&
          available &&
          row.blog_id !== null &&
          row.blog_title !== null &&
          row.blog_type !== null
            ? {
                blogId: row.blog_id,
                blogTitle: row.blog_title,
                blogType: row.blog_type,
                commentId: row.comment_id,
              }
            : null,
        available,
      };
    }),
    nextCursor,
  };
}

/** The bell's number. */
export function getUnreadCount(db: Db, viewer: Actor): Promise<number> {
  return countUnread(db, viewer.id, seesAdminQueues(viewer));
}

/**
 * Marks the notifications the viewer was shown as read, each only if unchanged since (see
 * markRead), and answers with the bell's new number.
 */
export async function markNotificationsRead(
  db: Db,
  viewer: Actor,
  shown: readonly { id: string; version: string }[],
): Promise<number> {
  await markRead(db, viewer.id, shown);
  return getUnreadCount(db, viewer);
}
