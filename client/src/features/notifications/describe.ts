import { categoryRequestsPath, pendingMembersPath } from '../admin/paths';
import { accountSectionPath } from '../auth/paths';
import { blogPath, commentDomId, CONVERSATION_ID, queryBlogPath } from '../blogs/lib/paths';
import { plural } from '../blogs/lib/text';
import type { NotificationItem } from './types';

/**
 * What a notification says, and where it leads (null: nowhere, the target is gone). `title`, when
 * there is one, is the blog it is about: it ends the sentence and is shown emphasised.
 */
export interface NotificationView {
  text: string;
  title: string | null;
  to: string | null;
}

/**
 * The words and the link for one notification, built from its type, count and target title.
 * Comment text is never shown (the API never sends it). A removed target keeps the sentence
 * without its title, and no link.
 */
export function describeNotification(n: NotificationItem): NotificationView {
  const { count, target } = n;
  const title = target?.blogTitle ?? null;
  /** "3 new comments on" + title, or the whole sentence when the blog is gone. */
  const about = (lead: string, gone: string) =>
    title ? { text: `${lead} `, title } : { text: `${lead} ${gone}`, title: null };
  const blogLink = (hash: string | null) => {
    if (!target) return null;
    const page =
      target.blogType === 'query' ? queryBlogPath(target.blogId) : blogPath(target.blogId);
    return hash ? `${page}#${hash}` : page;
  };

  switch (n.type) {
    case 'blog_comment':
      return {
        ...about(
          `${plural(count, 'new comment', 'new comments')} on`,
          'your blog, which is no longer available',
        ),
        to: blogLink(CONVERSATION_ID),
      };
    case 'comment_reply':
      return {
        ...about(
          `${plural(count, 'new reply', 'new replies')} to your comment on`,
          'a blog that’s no longer available',
        ),
        to: target?.commentId ? blogLink(commentDomId(target.commentId)) : null,
      };
    case 'query_reply':
      return {
        ...about(
          `${plural(count, 'new reply', 'new replies')} to your query in`,
          'a Query Blog that’s no longer available',
        ),
        to: target?.commentId ? blogLink(commentDomId(target.commentId)) : null,
      };
    case 'new_query':
      return {
        ...about(
          `${plural(count, 'new query', 'new queries')} in`,
          'a Query Blog that’s no longer available',
        ),
        to: blogLink(null),
      };
    case 'application_approved':
      return {
        text: 'Your profile was approved. Welcome to The Blue Bridge!',
        title: null,
        to: accountSectionPath('profile'),
      };
    case 'application_rejected':
      return {
        text: 'Your application wasn’t approved. See the message from the team.',
        title: null,
        to: accountSectionPath('profile'),
      };
    case 'promoted':
      return { text: 'You’re now an ambassador.', title: null, to: accountSectionPath('profile') };
    case 'demoted':
      return { text: 'Your role is now member.', title: null, to: accountSectionPath('profile') };
    case 'category_request_approved':
      return {
        text: 'Your category change was approved.',
        title: null,
        to: accountSectionPath('categories'),
      };
    case 'category_request_rejected':
      return {
        text: 'Your category change request wasn’t approved.',
        title: null,
        to: accountSectionPath('categories'),
      };
    case 'pending_profiles':
      return {
        text: `${plural(count, 'profile', 'profiles')} waiting for approval`,
        title: null,
        to: pendingMembersPath,
      };
    case 'pending_category_requests':
      return {
        text: `${plural(count, 'category request', 'category requests')} waiting`,
        title: null,
        to: categoryRequestsPath,
      };
  }
}

/** "You have 3 new notifications". */
export function unreadSummary(count: number): string {
  return `You have ${plural(count, 'new notification', 'new notifications')}`;
}

/** The small label above each notification: what kind it is, in a word or two. */
export const NOTIFICATION_LABELS: Record<NotificationItem['type'], string> = {
  blog_comment: 'Comments',
  comment_reply: 'Replies',
  query_reply: 'Answers',
  new_query: 'New queries',
  application_approved: 'Your profile',
  application_rejected: 'Your profile',
  promoted: 'Your role',
  demoted: 'Your role',
  category_request_approved: 'Your categories',
  category_request_rejected: 'Your categories',
  pending_profiles: 'Admin',
  pending_category_requests: 'Admin',
};
