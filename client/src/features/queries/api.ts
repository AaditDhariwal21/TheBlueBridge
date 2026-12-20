import { ApiError, apiRequest } from '../../lib/api';
import type { Page } from '../../lib/usePagedList';
import type { Role } from '../auth/types';
import { getAccessToken } from '../auth/session';
import type { Comment } from '../blogs/model/types';
import type { Category } from '../categories/types';
import {
  ANONYMOUS_AUTHOR,
  type NewQueryInput,
  type NewTopicInput,
  type Query,
  type QueryActivityItem,
  type QueryPerson,
  type QueryStatus,
  type QueryTopic,
  type QueryVisibility,
} from './model/types';

/*
 * The Queries API (server/src/features/queries). For signed-in people only: every
 * call carries the viewer's token, and the API decides what she may see. Failures throw ApiError (lib/api.ts).
 */

/* Wire shapes. */

interface PersonDto {
  id: string;
  name: string;
  occupation: string;
  avatarUrl: string | null;
  role: Role;
}

interface QueryDto {
  id: string;
  topic: { id: string; title: string; category: Category };
  visibility: QueryVisibility;
  status: QueryStatus;
  body: string;
  /** Null when asked anonymously. */
  author: PersonDto | null;
  anonymous: boolean;
  mine: boolean;
  createdAt: string;
  replyCount: number;
}

interface ReplyDto {
  id: string;
  queryId: string;
  parentId: string | null;
  /**
   * Null for a removed reply (a placeholder that holds its replies), and for the asker's
   * replies under an anonymous query (`anonymous`).
   */
  author: PersonDto | null;
  byAsker: boolean;
  anonymous: boolean;
  body: string | null;
  removed: boolean;
  createdAt: string;
}

const toPerson = (dto: PersonDto): QueryPerson => ({
  id: dto.id,
  name: dto.name,
  profession: dto.occupation,
  avatarUrl: dto.avatarUrl,
  role: dto.role,
});

const toQuery = (dto: QueryDto): Query => ({
  ...dto,
  author: dto.author && toPerson(dto.author),
});

/**
 * A reply as an entry of the shared thread view (features/blogs/components/comments). The
 * asker's replies under an anonymous query are shown as ANONYMOUS_AUTHOR.
 */
const toThreadEntry = (dto: ReplyDto): Comment => ({
  id: dto.id,
  parentId: dto.parentId,
  author: dto.anonymous ? ANONYMOUS_AUTHOR : dto.author && toPerson(dto.author),
  authorRole: dto.author?.role ?? null,
  byAsker: dto.byAsker,
  body: dto.body,
  removed: dto.removed,
  createdAt: dto.createdAt,
});

const path = (...parts: string[]) => '/' + parts.map(encodeURIComponent).join('/');

function pageQuery({ cursor, limit }: { cursor: string | null; limit: number }) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor !== null) params.set('cursor', cursor);
  return params;
}

async function read(url: string, signal: AbortSignal): Promise<unknown> {
  return apiRequest(url, { signal, token: await getAccessToken() });
}

async function write(method: 'POST' | 'DELETE', url: string, body?: unknown): Promise<unknown> {
  return apiRequest(url, {
    method,
    token: await getAccessToken(),
    ...(body !== undefined && { body }),
  });
}

export interface QueryThread {
  query: Query;
  replies: Comment[];
}

export async function listTopics(signal: AbortSignal): Promise<QueryTopic[]> {
  const data = (await read('/query-topics', signal)) as { topics: QueryTopic[] };
  return data.topics;
}

/** One tab, newest first, optionally one status. */
export async function listQueries(
  params: {
    visibility: QueryVisibility;
    topicId: string;
    status: QueryStatus | null;
    cursor: string | null;
    limit: number;
  },
  signal: AbortSignal,
): Promise<Page<Query>> {
  const query = pageQuery(params);
  query.set('visibility', params.visibility);
  query.set('topicId', params.topicId);
  if (params.status) query.set('status', params.status);
  const data = (await read(`/queries?${query}`, signal)) as {
    queries: QueryDto[];
    nextCursor: string | null;
  };
  return { items: data.queries.map(toQuery), nextCursor: data.nextCursor };
}

/** A query with its thread; null when there is none the viewer may see (missing or private). */
export async function getQueryThread(id: string, signal: AbortSignal): Promise<QueryThread | null> {
  try {
    const data = (await read(path('queries', id), signal)) as {
      query: QueryDto;
      replies: ReplyDto[];
    };
    return { query: toQuery(data.query), replies: data.replies.map(toThreadEntry) };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function askQuery(input: NewQueryInput): Promise<Query> {
  const data = (await write('POST', '/queries', input)) as { query: QueryDto };
  return toQuery(data.query);
}

export async function replyToQuery(
  queryId: string,
  input: { parentId: string | null; body: string },
): Promise<Comment> {
  const data = (await write('POST', path('queries', queryId, 'replies'), input)) as {
    reply: ReplyDto;
  };
  return toThreadEntry(data.reply);
}

export async function removeQuery(id: string): Promise<void> {
  await write('DELETE', path('queries', id));
}

export async function removeReply(queryId: string, replyId: string): Promise<void> {
  await write('DELETE', path('queries', queryId, 'replies', replyId));
}

async function activity(url: string, signal: AbortSignal): Promise<Page<QueryActivityItem>> {
  const data = (await read(url, signal)) as {
    items: QueryActivityItem[];
    nextCursor: string | null;
  };
  return { items: data.items, nextCursor: data.nextCursor };
}

/** The signed-in person's queries and replies, private ones included, newest first. */
export function listMyActivity(
  page: { cursor: string | null; limit: number },
  signal: AbortSignal,
): Promise<Page<QueryActivityItem>> {
  return activity(`/me/queries?${pageQuery(page)}`, signal);
}

/** Someone else's public queries and replies, newest first (on their profile). */
export function listMemberActivity(
  { authorId, ...page }: { authorId: string; cursor: string | null; limit: number },
  signal: AbortSignal,
): Promise<Page<QueryActivityItem>> {
  return activity(`${path('members', authorId, 'queries')}?${pageQuery(page)}`, signal);
}

/** Admins. One live topic per category; logged in the admin activity log. */
export async function startTopic(input: NewTopicInput): Promise<QueryTopic> {
  const data = (await write('POST', '/admin/query-topics', input)) as { topic: QueryTopic };
  return data.topic;
}

/** Admins: removes a topic with every query in it, with an optional logged reason. */
export async function removeTopic(id: string, reason: string | null): Promise<void> {
  await write('DELETE', path('admin', 'query-topics', id), { reason });
}
