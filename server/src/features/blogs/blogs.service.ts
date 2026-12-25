import { z } from 'zod';

import type { Db } from '../../db/schema.ts';
import { encodeCursor, paginate, type Cursor } from '../../lib/cursor.ts';
import { AppError, validationError } from '../../lib/errors.ts';
import type { AvatarUrl } from '../../lib/avatarStorage.ts';
import type { RichDoc } from '../../lib/richText.ts';
import type { Viewer } from '../../middleware/authenticate.ts';
import { canModerate, canWriteBlog } from '../../policies/permissions.ts';
import { allCategoriesExist, type Category } from '../categories/categories.service.ts';
import { getScopedActor } from '../users/users.service.ts';
import {
  insertBlog,
  selectAuthorBlogs,
  selectBlog,
  selectBlogForWrite,
  selectFeed,
  selectFeedSearch,
  softDeleteBlog,
} from './blogs.repository.ts';
import { searchCursor, type CreateBlogInput, type FeedRequest } from './blogs.schemas.ts';

export interface AuthorDto {
  id: string;
  name: string;
  occupation: string;
  avatarUrl: string | null;
}

/** A blog as the Feed shows it. */
export interface BlogDto {
  id: string;
  title: string;
  /** The start of the body; ends with "…" when shortened. */
  excerpt: string;
  categories: Category[];
  author: AuthorDto;
  createdAt: string;
  updatedAt: string;
  readTimeMinutes: number;
  /** Live comments and replies. */
  commentCount: number;
}

export interface BlogDetailDto extends BlogDto {
  /** Plain text. */
  body: string;
  /** The formatted document, or null for blogs without formatting (render `body`). */
  content: RichDoc | null;
}

const WORDS_PER_MINUTE = 200;
const blogId = z.uuid();

/**
 * The Feed: newest first, or most relevant first for a search, optionally narrowed to
 * blogs in any of the chosen categories. Queries are a separate feature and never in it.
 */
export async function listFeed(
  db: Db,
  avatarUrl: AvatarUrl,
  request: FeedRequest,
): Promise<{ blogs: BlogDto[]; nextCursor: string | null }> {
  const { limit, categoryIds } = request;
  if (request.order === 'latest') {
    const rows = await selectFeed(db, categoryIds, request);
    const { items, nextCursor } = paginate(rows, limit, (row) =>
      encodeCursor({ createdAt: row.created_at_key, id: row.blog_id }),
    );
    return { blogs: items.map((row) => toBlogDto(row, avatarUrl)), nextCursor };
  }
  if (request.tsquery === null) return { blogs: [], nextCursor: null };
  const rows = await selectFeedSearch(db, request.tsquery, categoryIds, request);
  const { items, nextCursor } = paginate(rows, limit, (row) =>
    searchCursor.encode({ r: row.rank_key, t: row.created_at_key, id: row.blog_id }),
  );
  return { blogs: items.map((row) => toBlogDto(row, avatarUrl)), nextCursor };
}

export async function getBlog(db: Db, avatarUrl: AvatarUrl, id: string): Promise<BlogDetailDto> {
  const row = blogId.safeParse(id).success ? await selectBlog(db, id) : undefined;
  if (!row) throw new AppError('NOT_FOUND', 'This article doesn’t exist or was removed.');
  return { ...toBlogDto(row, avatarUrl), body: row.body, content: row.content };
}

/**
 * One author's live blogs, newest first: the viewer's own (GET /me/blogs) or a member's, from
 * their profile (GET /members/:id/blogs). An unknown author has none.
 */
export async function listAuthorBlogs(
  db: Db,
  avatarUrl: AvatarUrl,
  authorId: string,
  page: { limit: number; cursor?: Cursor | undefined },
): Promise<{ blogs: BlogDto[]; nextCursor: string | null }> {
  if (!blogId.safeParse(authorId).success) throw new AppError('NOT_FOUND', 'Member not found.');
  const rows = await selectAuthorBlogs(db, authorId, page);
  const { items, nextCursor } = paginate(rows, page.limit, (row) =>
    encodeCursor({ createdAt: row.created_at_key, id: row.blog_id }),
  );
  return {
    blogs: items.map((row) => toBlogDto(row, avatarUrl)),
    nextCursor,
  };
}

export async function createBlog(
  db: Db,
  avatarUrl: AvatarUrl,
  viewer: Viewer,
  input: CreateBlogInput,
): Promise<BlogDetailDto> {
  if (!canWriteBlog(viewer)) throw new AppError('FORBIDDEN', 'You can’t write articles yet.');
  if (!(await allCategoriesExist(db, input.categoryIds))) {
    throw validationError({ categoryIds: 'Choose categories from the list.' });
  }
  // The deferred trigger checks the category rules when this transaction commits.
  const id = await db.transaction().execute((trx) =>
    insertBlog(trx, {
      userId: viewer.id,
      title: input.title,
      body: input.content.body,
      content: input.content.content,
      categoryIds: input.categoryIds,
    }),
  );
  return getBlog(db, avatarUrl, id);
}

/* --------------------------------------------------------------- moderation */

/** A live blog, for writes under it (comments) and moderation. */
export interface LiveBlog {
  id: string;
  title: string;
  authorId: string;
  categoryIds: string[];
}

export async function getLiveBlog(db: Db, id: string): Promise<LiveBlog> {
  const row = blogId.safeParse(id).success ? await selectBlogForWrite(db, id) : undefined;
  if (!row) throw new AppError('NOT_FOUND', 'This article doesn’t exist or was removed.');
  return {
    id: row.blog_id,
    title: row.title,
    authorId: row.user_id,
    categoryIds: row.category_ids,
  };
}

/** DELETE /blogs/:id: ambassadors of one of its categories, and admins. */
export async function deleteBlog(db: Db, viewer: Viewer, id: string): Promise<void> {
  const blog = await getLiveBlog(db, id);
  const actor = await getScopedActor(db, viewer);
  if (!canModerate(actor, blog.categoryIds)) {
    throw new AppError(
      'FORBIDDEN',
      'Only ambassadors for its categories, or admins, can remove this.',
    );
  }
  if (!(await softDeleteBlog(db, id, viewer.id))) {
    throw new AppError('NOT_FOUND', 'This article was already removed.');
  }
}

/* ------------------------------------------------------------------ mapping */

export function toAuthor(
  row: {
    author_id: string;
    author_name: string;
    author_occupation: string;
    author_avatar_key: string | null;
  },
  avatarUrl: AvatarUrl,
): AuthorDto {
  return {
    id: row.author_id,
    name: row.author_name,
    occupation: row.author_occupation,
    avatarUrl: avatarUrl(row.author_avatar_key),
  };
}

function toBlogDto(
  row: Awaited<ReturnType<typeof selectFeed>>[number],
  avatarUrl: AvatarUrl,
): BlogDto {
  return {
    id: row.blog_id,
    title: row.title,
    excerpt: row.excerpt,
    categories: row.categories,
    author: toAuthor(row, avatarUrl),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    readTimeMinutes: Math.max(1, Math.round(row.word_count / WORDS_PER_MINUTE)),
    commentCount: row.comment_count ?? 0,
  };
}
