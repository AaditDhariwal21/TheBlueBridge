import { z } from 'zod';

import type { Logger } from 'pino';

import type { Db } from '../../db/schema.ts';
import type { AvatarUrl } from '../../lib/avatarStorage.ts';
import { encodeCursor, paginate, type Cursor } from '../../lib/cursor.ts';
import { AppError } from '../../lib/errors.ts';
import type { Viewer } from '../../middleware/authenticate.ts';
import { canComment, canModerate } from '../../policies/permissions.ts';
import { getLiveBlog, toAuthor, type AuthorDto } from '../blogs/blogs.service.ts';
import { notify } from '../notifications/notifications.service.ts';
import { getScopedActor } from '../users/users.service.ts';
import {
  findReplyTarget,
  insertComment,
  selectAuthorComments,
  selectComment,
  selectThread,
  softDeleteComment,
  type ThreadRow,
} from './comments.repository.ts';
import type { CreateCommentInput } from './comments.schemas.ts';

/**
 * One entry in a blog's thread. A removed comment appears only while it has live
 * replies, as a placeholder that keeps them attached: no body and no author.
 */
export interface CommentDto {
  id: string;
  blogId: string;
  parentId: string | null;
  author: AuthorDto | null;
  body: string | null;
  removed: boolean;
  createdAt: string;
}

/** An item in "My comments": the comment and the blog it is on. */
export interface MyCommentDto {
  id: string;
  parentId: string | null;
  body: string;
  createdAt: string;
  blog: { id: string; title: string };
}

const commentId = z.uuid();

/**
 * One author's live comments and replies on live blogs, newest first: the viewer's own
 * (GET /me/comments) or a member's, from their profile (GET /members/:id/comments).
 */
export async function listAuthorComments(
  db: Db,
  authorId: string,
  page: { limit: number; cursor?: Cursor | undefined },
): Promise<{ comments: MyCommentDto[]; nextCursor: string | null }> {
  if (!commentId.safeParse(authorId).success) throw new AppError('NOT_FOUND', 'Member not found.');
  const rows = await selectAuthorComments(db, authorId, page);
  const { items, nextCursor } = paginate(rows, page.limit, (row) =>
    encodeCursor({ createdAt: row.created_at_key, id: row.comment_id }),
  );
  return {
    comments: items.map((row) => ({
      id: row.comment_id,
      parentId: row.parent_comment_id,
      body: row.body,
      createdAt: row.created_at.toISOString(),
      blog: { id: row.blog_id, title: row.blog_title },
    })),
    nextCursor,
  };
}

export async function listComments(
  db: Db,
  avatarUrl: AvatarUrl,
  blogId: string,
): Promise<CommentDto[]> {
  const blog = await getLiveBlog(db, blogId);
  return (await selectThread(db, blog.id)).map((row) => toCommentDto(row, avatarUrl));
}

/**
 * Posts a comment or reply, then tells the people it concerns (the blog's author and the
 * author replied to) once it is saved.
 */
export async function createComment(
  deps: { db: Db; avatarUrl: AvatarUrl; log: Logger },
  viewer: Viewer,
  blogId: string,
  input: CreateCommentInput,
): Promise<CommentDto> {
  const { db } = deps;
  const blog = await getLiveBlog(db, blogId);
  const target =
    input.parentId === null ? null : await findReplyTarget(db, blog.id, input.parentId);
  if (target === undefined) {
    throw new AppError('NOT_FOUND', 'The comment you’re replying to is no longer available.');
  }

  if (!canComment(viewer)) throw new AppError('FORBIDDEN', 'You can’t post here yet.');

  const id = await insertComment(db, { blogId: blog.id, userId: viewer.id, ...input });
  await notify(deps, {
    kind: 'comment_posted',
    actorId: viewer.id,
    blog: { id: blog.id, authorId: blog.authorId },
    parent: target,
  });
  const row = await selectComment(db, id);
  if (!row) throw new Error('Inserted comment not found');
  return toCommentDto(row, deps.avatarUrl);
}

/** Moderators remove comments and replies on blogs in their categories. */
export async function deleteComment(
  db: Db,
  viewer: Viewer,
  blogId: string,
  id: string,
): Promise<void> {
  const blog = await getLiveBlog(db, blogId);
  if (!canModerate(await getScopedActor(db, viewer), blog.categoryIds)) {
    throw new AppError(
      'FORBIDDEN',
      'Only ambassadors for its categories, or admins, can remove this.',
    );
  }
  const removed =
    commentId.safeParse(id).success && (await softDeleteComment(db, blog.id, id, viewer.id));
  if (!removed) {
    throw new AppError('NOT_FOUND', 'This comment doesn’t exist or was already removed.');
  }
}

function toCommentDto(row: ThreadRow, avatarUrl: AvatarUrl): CommentDto {
  const { author_id, author_name, author_occupation, author_avatar_key } = row;
  const author =
    row.removed || author_id === null || author_name === null || author_occupation === null
      ? null
      : toAuthor({ author_id, author_name, author_occupation, author_avatar_key }, avatarUrl);
  return {
    id: row.comment_id,
    blogId: row.blog_id,
    parentId: row.parent_comment_id,
    author,
    body: row.removed ? null : row.body,
    removed: row.removed,
    createdAt: row.created_at.toISOString(),
  };
}
