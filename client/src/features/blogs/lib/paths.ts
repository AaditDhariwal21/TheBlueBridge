/** URL builders for the Blogs section. The route patterns live in app/routes.ts. */

export const BLOGS_PATH = '/blogs';

export const blogPath = (id: string) => `${BLOGS_PATH}/${encodeURIComponent(id)}`;

/** The conversation's id on its page: the target of a feed row's comment pill. */
export const CONVERSATION_ID = 'conversation';

/** The start of a link to one comment on its page: `#comment-<id>` (a notification's target). */
export const COMMENT_HASH = '#comment-';

/** A comment's element id on its page (a blog, or a query's answers and replies). */
export const commentDomId = (commentId: string) => `${COMMENT_HASH.slice(1)}${commentId}`;

/** Query param for the focused "continue thread" view on a blog or query page. */
export const THREAD_PARAM = 'thread';
