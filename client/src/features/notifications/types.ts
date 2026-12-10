import type { Category } from '../categories/types';

/** Shapes returned by /api/me/notifications (server/src/features/notifications). */

export type NotificationType =
  | 'blog_comment'
  | 'comment_reply'
  | 'new_query'
  | 'new_private_query'
  | 'query_reply'
  | 'answer_reply'
  | 'application_approved'
  | 'application_rejected'
  | 'promoted'
  | 'demoted'
  | 'category_request_approved'
  | 'category_request_rejected'
  | 'pending_profiles'
  | 'pending_category_requests';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  /** Events folded into it while unread; for an admin queue, how many wait right now. */
  count: number;
  read: boolean;
  createdAt: string;
  /** The latest event. */
  updatedAt: string;
  /** Sent back with the id when marking it read: only this version is marked. */
  version: string;
  /**
   * What it is about, while it exists: a blog (and comment), a topic of Queries, or a query (and
   * the reply that was replied to). Never the text of a comment, query or reply.
   */
  target: NotificationTarget | null;
  /** False once what it was about has been removed: shown without a link. */
  available: boolean;
}

export type NotificationTarget =
  | { kind: 'blog'; blogId: string; blogTitle: string; commentId: string | null }
  | { kind: 'topic'; topicId: string; category: Category }
  | {
      kind: 'query';
      queryId: string;
      visibility: 'public' | 'private';
      category: Category;
      /** answer_reply: the reply that was replied to. */
      replyId: string | null;
    };
