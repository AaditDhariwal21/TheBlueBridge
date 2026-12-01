/** URL builders for the Blogs section. The route patterns live in app/routes.ts. */

export const BLOGS_PATH = '/blogs';

export type BlogsTab = 'feed' | 'queries';

export const blogPath = (id: string) => `${BLOGS_PATH}/${encodeURIComponent(id)}`;

export const queryBlogPath = (id: string) => `${BLOGS_PATH}/query/${encodeURIComponent(id)}`;

/** The feed page with a given mobile tab selected. */
export const blogsTabPath = (tab: BlogsTab) =>
  tab === 'feed' ? BLOGS_PATH : `${BLOGS_PATH}?tab=${tab}`;

/** The comments section's id on a blog's page: the target of a feed row's comment pill. */
export const CONVERSATION_ID = 'conversation';

/** The start of a link to one comment on its page: `#comment-<id>` (a notification's target). */
export const COMMENT_HASH = '#comment-';

/** A comment's element id on its blog or Query Blog page. */
export const commentDomId = (commentId: string) => `${COMMENT_HASH.slice(1)}${commentId}`;

/** Query param for the focused "continue thread" view on a blog or topic page. */
export const THREAD_PARAM = 'thread';
