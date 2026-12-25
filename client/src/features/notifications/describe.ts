import { categoryRequestsPath, pendingMembersPath } from '../admin/paths';
import { accountSectionPath } from '../auth/paths';
import { blogPath, commentDomId, CONVERSATION_ID } from '../blogs/lib/paths';
import { plural } from '../blogs/lib/text';
import { queriesPath, queryPath } from '../queries/lib/paths';
import type { NotificationItem } from './types';

/**
 * What a notification says, and where it leads (null: nowhere, the target is gone). `title`, when
 * there is one, is what it is about (a blog's title, a topic's category): it ends the sentence
 * and is shown emphasised.
 */
export interface NotificationView {
  text: string;
  title: string | null;
  to: string | null;
}

/**
 * The words and the link for one notification, built from its type, count and target. The text
 * of comments, queries and replies is never shown (the API never sends it). A removed target
 * keeps the sentence without its title, and no link.
 */
export function describeNotification(n: NotificationItem): NotificationView {
  const { count, target } = n;
  const blog = target?.kind === 'blog' ? target : null;
  const topic = target?.kind === 'topic' ? target : null;
  const query = target?.kind === 'query' ? target : null;
  /** "3 new comments on" + title, or the whole sentence when the target is gone. */
  const about = (lead: string, title: string | undefined, gone: string) =>
    title ? { text: `${lead} `, title } : { text: `${lead} ${gone}`, title: null };
  const blogLink = (hash: string) => blog && `${blogPath(blog.blogId)}#${hash}`;
  const queryGone = 'a query that’s no longer available';
  const topicGone = 'a topic that’s no longer available';

  switch (n.type) {
    case 'blog_comment':
      return {
        ...about(
          `${plural(count, 'new comment', 'new comments')} on`,
          blog?.blogTitle,
          'your article, which is no longer available',
        ),
        to: blogLink(CONVERSATION_ID),
      };
    case 'comment_reply':
      return {
        ...about(
          `${plural(count, 'new reply', 'new replies')} to your comment on`,
          blog?.blogTitle,
          'an article that’s no longer available',
        ),
        to: blog?.commentId ? blogLink(commentDomId(blog.commentId)) : null,
      };
    case 'new_query':
      return {
        ...about(
          `${plural(count, 'new query', 'new queries')} in`,
          topic?.category.name,
          topicGone,
        ),
        to: topic && queriesPath({ tab: 'public', topicId: topic.topicId }),
      };
    case 'new_private_query':
      return {
        ...about(
          `${plural(count, 'new private query', 'new private queries')} in`,
          topic?.category.name,
          topicGone,
        ),
        to: topic && queriesPath({ tab: 'private', topicId: topic.topicId, status: 'unanswered' }),
      };
    case 'query_reply':
      return {
        ...about(
          `${plural(count, 'new answer', 'new answers')} to your ${
            query?.visibility === 'private' ? 'private ' : ''
          }query in`,
          query?.category.name,
          queryGone,
        ),
        to: query && `${queryPath(query.queryId)}#${CONVERSATION_ID}`,
      };
    case 'answer_reply':
      return {
        ...about(
          `${plural(count, 'new reply', 'new replies')} to you in a ${
            query?.visibility === 'private' ? 'private ' : ''
          }query in`,
          query?.category.name,
          queryGone,
        ),
        to: query?.replyId ? `${queryPath(query.queryId)}#${commentDomId(query.replyId)}` : null,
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
    default:
      // A kind this version doesn't know yet (a newer API): say something rather than fail.
      return { text: 'You have a new notification.', title: null, to: null };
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
  new_query: 'New queries',
  new_private_query: 'Private queries',
  query_reply: 'Answers',
  answer_reply: 'Replies',
  application_approved: 'Your profile',
  application_rejected: 'Your profile',
  promoted: 'Your role',
  demoted: 'Your role',
  category_request_approved: 'Your categories',
  category_request_rejected: 'Your categories',
  pending_profiles: 'Admin',
  pending_category_requests: 'Admin',
};
