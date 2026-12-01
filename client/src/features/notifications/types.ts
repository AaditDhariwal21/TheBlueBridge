/** Shapes returned by /api/me/notifications (server/src/features/notifications). */

export type NotificationType =
  | 'blog_comment'
  | 'comment_reply'
  | 'query_reply'
  | 'new_query'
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
  /** The blog (and comment) it is about, while they exist. Never any comment text. */
  target: {
    blogId: string;
    blogTitle: string;
    blogType: 'discussion' | 'query';
    commentId: string | null;
  } | null;
  /** False once what it was about has been removed: shown without a link. */
  available: boolean;
}
