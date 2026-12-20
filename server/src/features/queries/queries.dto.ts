import type { QueryStatus, QueryVisibility, UserRole } from '../../db/schema.ts';
import type { AvatarUrl } from '../../lib/avatarStorage.ts';
import { toAuthor, type AuthorDto } from '../blogs/blogs.service.ts';
import type { Category } from '../categories/categories.service.ts';
import type { ActivityRow, QueryRow, ReplyRow } from './queries.repository.ts';

/**
 * The one place queries and replies become API output. Who wrote them is decided before this,
 * in SQL (queries.repository.ts askerHidden: a hidden author's columns arrive as null), and
 * these functions only ever pass on what the row holds: an anonymous query, or the asker's
 * reply under one, goes out as `author: null` with `anonymous: true`, to everyone. Any new
 * endpoint that returns queries or replies must read them through the repository with a
 * QueryReader and serialize them here.
 */

/** Who wrote a query or reply, with their role, so answers show who answered. */
export interface QueryAuthorDto extends AuthorDto {
  role: UserRole;
}

export interface QueryDto {
  id: string;
  topic: { id: string; title: string; category: Category };
  visibility: QueryVisibility;
  status: QueryStatus;
  body: string;
  /** Who asked; null when it was asked anonymously. */
  author: QueryAuthorDto | null;
  /** Asked anonymously (public queries only): shown as "Anonymous", and so is the asker's every reply under it. */
  anonymous: boolean;
  /** Asked by the viewer: how she knows an anonymous query is hers. */
  mine: boolean;
  createdAt: string;
  /** Live answers and replies under it. */
  replyCount: number;
}

/**
 * An answer, or a reply in its thread. A removed reply appears only while it has live replies,
 * as a placeholder that keeps them attached: no body and no author.
 */
export interface QueryReplyDto {
  id: string;
  queryId: string;
  /** Null for a direct answer to the query. */
  parentId: string | null;
  /** Null for a removed reply, and for the asker's replies under an anonymous query. */
  author: QueryAuthorDto | null;
  /** Written by the person who asked the query (false for a removed reply). */
  byAsker: boolean;
  /** The asker's reply under an anonymous query: shown as "Anonymous". */
  anonymous: boolean;
  body: string | null;
  removed: boolean;
  createdAt: string;
}

/** An item of someone's Queries activity: a query they asked, or a reply they posted. */
export interface QueryActivityDto {
  kind: 'query' | 'reply';
  id: string;
  queryId: string;
  /** An anonymous query of hers, or her reply under one: only ever on her own account. */
  anonymous: boolean;
  body: string;
  createdAt: string;
  visibility: QueryVisibility;
  status: QueryStatus;
  category: Category;
}

type AuthorColumns = Pick<
  QueryRow,
  'author_id' | 'author_name' | 'author_occupation' | 'author_avatar_key' | 'author_role'
>;

/** The author, when the row carries one (null when removed or hidden). */
function authorOf(row: AuthorColumns, avatarUrl: AvatarUrl): QueryAuthorDto | null {
  const { author_id, author_name, author_occupation, author_avatar_key, author_role } = row;
  if (author_id === null || author_name === null || author_occupation === null) return null;
  if (author_role === null) return null;
  return {
    ...toAuthor({ author_id, author_name, author_occupation, author_avatar_key }, avatarUrl),
    role: author_role,
  };
}

export function toQueryDto(row: QueryRow, avatarUrl: AvatarUrl): QueryDto {
  return {
    id: row.query_id,
    topic: {
      id: row.topic_id,
      title: row.topic_title,
      category: { id: row.cat_id, name: row.cat_name, color: row.color },
    },
    visibility: row.visibility,
    status: row.status,
    body: row.body,
    author: authorOf(row, avatarUrl),
    anonymous: row.is_anonymous,
    mine: row.mine,
    createdAt: row.created_at.toISOString(),
    replyCount: row.reply_count,
  };
}

export function toReplyDto(row: ReplyRow, queryId: string, avatarUrl: AvatarUrl): QueryReplyDto {
  return {
    id: row.reply_id,
    queryId,
    parentId: row.parent_reply_id,
    author: row.removed ? null : authorOf(row, avatarUrl),
    byAsker: !row.removed && row.by_asker,
    anonymous: !row.removed && row.anonymous,
    body: row.removed ? null : row.body,
    removed: row.removed,
    createdAt: row.created_at.toISOString(),
  };
}

export function toActivityDto(row: ActivityRow): QueryActivityDto {
  return {
    kind: row.kind,
    id: row.id,
    queryId: row.query_id,
    anonymous: row.anonymous,
    body: row.body,
    createdAt: row.created_at.toISOString(),
    visibility: row.visibility,
    status: row.status,
    category: { id: row.cat_id, name: row.cat_name, color: row.color },
  };
}
