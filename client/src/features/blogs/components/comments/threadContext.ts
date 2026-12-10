import { createContext, useContext } from 'react';
import type { To } from 'react-router';

import type { Role } from '../../../auth/types';
import type { CommentNode } from '../../lib/commentTree';
import type { Comment } from '../../model/types';

export { COMMENT_HASH, commentDomId } from '../../lib/paths';

/** Wording that differs between a blog's comments and a query's answers. */
export interface ThreadCopy {
  heading: string;
  /** Singular and plural for top-level entries: comment(s), answer(s). */
  entryNoun: readonly [string, string];
  composerLabel: string;
  composerPlaceholder: string;
  composerSubmit: string;
  postedMessage: string;
  emptyTitle: string;
  emptyBody: string;
}

/**
 * Shown beside an author's name: "Author" (who wrote the blog), "Asked this" (who asked the
 * query, on her follow-ups), or her role (who answered a query).
 */
export type CommentTag = { kind: 'author' } | { kind: 'asker' } | { kind: 'role'; role: Role };

/** Everything a comment in the tree needs from the thread around it. */
export interface ThreadUi {
  copy: ThreadCopy;
  /** Deepest visual indentation level (3 on wider screens, 2 on phones). */
  maxDepth: number;
  /** The longest entry accepted. */
  maxLength: number;
  /** The tag beside an entry's author: the blog's author, a query's asker, a role. */
  tagOf: (comment: Comment) => CommentTag | null;
  byId: ReadonlyMap<string, CommentNode>;

  collapsed: ReadonlySet<string>;
  toggleCollapsed: (commentId: string) => void;
  /** Reply lists (keyed by parent id) showing every reply, not just the first few. */
  expanded: ReadonlySet<string>;
  expand: (commentId: string) => void;

  /** Posted this session: always visible, and animated in once. */
  fresh: ReadonlySet<string>;
  replyingTo: string | null;
  /** Whether the viewer may reply to this comment (see CommentsSection). */
  canReply: (commentId: string) => boolean;
  /** Whether the viewer moderates this conversation (may remove any entry in it). */
  canRemove: boolean;
  /** Marks a comment removed. Rejects on failure. */
  removeComment: (commentId: string) => Promise<void>;
  openReply: (commentId: string) => void;
  closeReply: () => void;
  postReply: (parentId: string, body: string) => Promise<void>;

  /** Link to the focused "continue thread" view rooted at a comment. */
  continueTo: (commentId: string) => To;
}

export const ThreadUiContext = createContext<ThreadUi | null>(null);

export function useThreadUi(): ThreadUi {
  const ui = useContext(ThreadUiContext);
  if (!ui) throw new Error('Comment components must be rendered inside a CommentsSection.');
  return ui;
}

/** How many replies each list shows before "View N more replies". */
export const REPLIES_SHOWN = 2;

export const BLOG_COMMENTS_COPY: ThreadCopy = {
  heading: 'Comments',
  entryNoun: ['comment', 'comments'],
  composerLabel: 'Add a comment',
  composerPlaceholder: 'Share your thoughts or experience…',
  composerSubmit: 'Comment',
  postedMessage: 'Your comment has been posted.',
  emptyTitle: 'No comments yet',
  emptyBody: 'Start the conversation. Your perspective could be exactly what someone needs.',
};
