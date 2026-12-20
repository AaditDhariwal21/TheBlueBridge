import type { Page } from '../../../lib/usePagedList';
import type { Role } from '../../auth/types';
import type { Category } from '../../categories/types';
import type { RichDoc } from './richText';

/**
 * Domain models for the Blogs feature, as the UI uses them. The HTTP layer
 * (api/httpBlogsApi.ts) maps API responses into these shapes.
 * Timestamps are ISO-8601 strings, as they arrive over the wire.
 */

export type { Category, Page };

/** A person as the Blogs section shows them. */
export interface User {
  id: string;
  name: string;
  /** Their occupation. Plain descriptive text, not a role. */
  profession: string;
  /** Profile photo; null shows their initials. */
  avatarUrl: string | null;
  /** Not a person but "Anonymous" (Queries: ANONYMOUS_AUTHOR): a generic avatar, no profile. */
  anonymous?: true;
}

export interface Blog {
  id: string;
  title: string;
  /** The start of the body, for feed cards ("…" when shortened). */
  excerpt: string;
  /** Plain text, paragraphs separated by a blank line. Null until the blog itself is fetched. */
  body: string | null;
  /** The formatted document (fetched with the body); null for blogs without formatting. */
  content: RichDoc | null;
  /** One or more. Ambassadors for any of them can moderate the blog. */
  categories: Category[];
  author: User;
  createdAt: string;
  readTimeMinutes: number;
  /** Live comments including replies. */
  commentCount: number;
}

/**
 * One entry in a thread: a comment on a blog, or an answer or reply under a query (Queries
 * shows its threads with the same view). Threads are flat lists; the tree is rebuilt from
 * `parentId` on the client. A removed entry appears only while live replies hang from it: a
 * placeholder with no body and no author.
 */
export interface Comment {
  id: string;
  parentId: string | null;
  author: User | null;
  /** The author's role, where the thread shows it (Queries); null on blogs. */
  authorRole: Role | null;
  /** Queries: written by the person who asked (named or anonymous). Always false on blogs. */
  byAsker: boolean;
  body: string | null;
  removed: boolean;
  createdAt: string;
}

export interface NewBlogInput {
  title: string;
  content: RichDoc;
  categoryIds: string[];
}

/** An entry in "My comments": what was written, and on which blog. */
export interface MyComment {
  id: string;
  parentId: string | null;
  body: string;
  createdAt: string;
  blog: { id: string; title: string };
}

export interface NewCommentInput {
  blogId: string;
  parentId: string | null;
  body: string;
}
