import { z } from 'zod';

import type { Logger } from 'pino';

import type { Db, QueryStatus, QueryVisibility, UserRole } from '../../db/schema.ts';
import type { AvatarUrl } from '../../lib/avatarStorage.ts';
import { encodeCursor, paginate, type Cursor } from '../../lib/cursor.ts';
import { AppError, validationError } from '../../lib/errors.ts';
import type { Viewer } from '../../middleware/authenticate.ts';
import {
  canAskQuery,
  canModerateQuery,
  canRemoveQueryTopic,
  canReplyToQuery,
  canStartQueryTopic,
  canViewQuery,
  privateQueryAudience,
  type QueryAccess,
  type ScopedActor,
} from '../../policies/permissions.ts';
import { logAdminAction } from '../adminLog/adminLog.service.ts';
import { toAuthor, type AuthorDto } from '../blogs/blogs.service.ts';
import { allCategoriesExist, type Category } from '../categories/categories.service.ts';
import { notify } from '../notifications/notifications.service.ts';
import { getScopedActor } from '../users/users.service.ts';
import {
  insertQuery,
  insertReply,
  insertTopic,
  selectActivity,
  selectLiveTopic,
  selectQueries,
  selectQuery,
  selectQueryAccess,
  selectReplies,
  selectReply,
  selectReplyParent,
  selectTopics,
  softDeleteQuery,
  softDeleteReply,
  softDeleteTopic,
  type QueryAccessRow,
  type QueryRow,
  type ReplyRow,
} from './queries.repository.ts';
import type {
  AskQueryInput,
  ListQueriesInput,
  ReplyInput,
  StartTopicInput,
} from './queries.schemas.ts';

/**
 * Queries: members ask, the ambassadors of the topic answer. Who may see and do what is decided
 * only by policies/permissions.ts: canViewQuery (and, for lists, privateQueryAudience) on every
 * read and write, from the viewer's role, status and categories read for this request. A private
 * query someone may not see gets exactly the answer a missing one gets (404 NOT_FOUND), so its
 * existence is never revealed.
 */

/** A topic of Queries, named by its category. */
export interface QueryTopicDto {
  id: string;
  title: string;
  description: string;
  category: Category;
  /** False while no approved ambassador covers its category (admins still answer). */
  hasAmbassadors: boolean;
  publicCount: number;
  /** The private queries in it the viewer may see. */
  privateCount: number;
  createdAt: string;
}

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
  author: QueryAuthorDto;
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
  author: QueryAuthorDto | null;
  body: string | null;
  removed: boolean;
  createdAt: string;
}

/** An item of someone's Queries activity: a query they asked, or a reply they posted. */
export interface QueryActivityDto {
  kind: 'query' | 'reply';
  id: string;
  queryId: string;
  body: string;
  createdAt: string;
  visibility: QueryVisibility;
  status: QueryStatus;
  category: Category;
}

const uuid = z.uuid();

function queryNotFound(): AppError {
  return new AppError('NOT_FOUND', 'This query doesn’t exist or was removed.');
}

/* ------------------------------------------------------------------- topics */

export async function listTopics(db: Db, viewer: Viewer): Promise<QueryTopicDto[]> {
  const audience = privateQueryAudience(await getScopedActor(db, viewer));
  return (await selectTopics(db, audience)).map(toTopicDto);
}

/** POST /admin/query-topics: starts a topic in a category that has none, and logs it. */
export async function startTopic(
  db: Db,
  viewer: Viewer,
  input: StartTopicInput,
): Promise<QueryTopicDto> {
  if (!canStartQueryTopic(viewer))
    throw new AppError('FORBIDDEN', 'Only admins can start a topic.');
  if (!(await allCategoriesExist(db, [input.categoryId]))) {
    throw validationError({ categoryId: 'Choose a category from the list.' });
  }
  let id: string;
  try {
    id = await db.transaction().execute(async (trx) => {
      const topicId = await insertTopic(trx, {
        categoryId: input.categoryId,
        title: input.title,
        description: input.description,
        createdBy: viewer.id,
      });
      await logAdminAction(trx, {
        adminId: viewer.id,
        action: 'query_topic_created',
        targetId: topicId,
        targetLabel: input.title,
        reason: null,
      });
      return topicId;
    });
  } catch (error) {
    if (hasConstraint(error, 'query_topics_live_category_key')) {
      throw new AppError('CONFLICT', 'This category already has a topic.');
    }
    throw error;
  }
  const audience = privateQueryAudience(await getScopedActor(db, viewer));
  const [topic] = await selectTopics(db, audience, id);
  if (!topic) throw new Error('Inserted topic not found');
  return toTopicDto(topic);
}

/**
 * DELETE /admin/query-topics/:id: removes a topic with every query in it, public and private,
 * and logs it in the same transaction. Its category is then free for a new topic.
 */
export async function removeTopic(
  db: Db,
  viewer: Viewer,
  topicId: string,
  reason: string | null,
): Promise<void> {
  if (!canRemoveQueryTopic(viewer)) {
    throw new AppError('FORBIDDEN', 'Only admins can remove a topic.');
  }
  const notFound = new AppError('NOT_FOUND', 'This topic doesn’t exist or was already removed.');
  if (!uuid.safeParse(topicId).success) throw notFound;
  await db.transaction().execute(async (trx) => {
    const removed = await softDeleteTopic(trx, topicId, viewer.id);
    if (!removed) throw notFound;
    await logAdminAction(trx, {
      adminId: viewer.id,
      action: 'query_topic_deleted',
      targetId: removed.topic_id,
      targetLabel: removed.title,
      reason,
    });
  });
}

/* ------------------------------------------------------------------ reading */

/**
 * One tab, newest first: public queries, or the private queries the viewer may see (her own;
 * for an ambassador also her categories'; for an admin all).
 */
export async function listQueries(
  db: Db,
  avatarUrl: AvatarUrl,
  viewer: Viewer,
  input: ListQueriesInput,
): Promise<{ queries: QueryDto[]; nextCursor: string | null }> {
  if (input.topicId !== undefined && !(await selectLiveTopic(db, input.topicId))) {
    throw new AppError('NOT_FOUND', 'This topic doesn’t exist or was removed.');
  }
  const actor = await getScopedActor(db, viewer);
  const rows = await selectQueries(db, { ...input, audience: privateQueryAudience(actor) });
  const { items, nextCursor } = paginate(rows, input.limit, (row) =>
    encodeCursor({ createdAt: row.created_at_key, id: row.query_id }),
  );
  return { queries: items.map((row) => toQueryDto(row, avatarUrl)), nextCursor };
}

/** A query with its thread, if the viewer may see it; else NOT_FOUND, as for a missing one. */
export async function getQuery(
  db: Db,
  avatarUrl: AvatarUrl,
  viewer: Viewer,
  queryId: string,
): Promise<{ query: QueryDto; replies: QueryReplyDto[] }> {
  const { actor, row } = await authorize(db, viewer, queryId);
  const query = await selectQuery(db, row.query_id, privateQueryAudience(actor));
  if (!query) throw queryNotFound();
  const replies = await selectReplies(db, row.query_id);
  return {
    query: toQueryDto(query, avatarUrl),
    replies: replies.map((reply) => toReplyDto(reply, row.query_id, avatarUrl)),
  };
}

/**
 * Someone's Queries activity, newest first.
 * - `account` (GET /me/queries): the viewer's own, everything they can see now, their private
 *   queries (and their answers to private queries they may still see) included.
 * - `profile` (GET /members/:id/queries): public queries and replies only, whoever is looking
 *   and whoever's profile it is (their own and admins included).
 */
export async function listActivity(
  db: Db,
  viewer: Viewer,
  of: { scope: 'account' } | { scope: 'profile'; authorId: string },
  page: { limit: number; cursor?: Cursor | undefined },
): Promise<{ items: QueryActivityDto[]; nextCursor: string | null }> {
  let authorId = viewer.id;
  let audience = privateQueryAudience(null);
  if (of.scope === 'profile') {
    if (!uuid.safeParse(of.authorId).success) throw new AppError('NOT_FOUND', 'Member not found.');
    authorId = of.authorId;
  } else {
    audience = privateQueryAudience(await getScopedActor(db, viewer));
  }
  const rows = await selectActivity(db, authorId, audience, page);
  const { items, nextCursor } = paginate(rows, page.limit, (row) =>
    encodeCursor({ createdAt: row.created_at_key, id: row.id }),
  );
  return {
    items: items.map((row) => ({
      kind: row.kind,
      id: row.id,
      queryId: row.query_id,
      body: row.body,
      createdAt: row.created_at.toISOString(),
      visibility: row.visibility,
      status: row.status,
      category: { id: row.cat_id, name: row.cat_name, color: row.color },
    })),
    nextCursor,
  };
}

/* ------------------------------------------------------------------ writing */

/**
 * Asks a query, then tells the approved ambassadors of its topic's category (one statement,
 * however many there are) once it is saved. Private queries are announced with their own
 * wording; no notification ever carries the query's text.
 */
export async function askQuery(
  deps: { db: Db; avatarUrl: AvatarUrl; log: Logger },
  viewer: Viewer,
  input: AskQueryInput,
): Promise<QueryDto> {
  const { db } = deps;
  if (!canAskQuery(viewer)) throw new AppError('FORBIDDEN', 'You can’t ask queries yet.');
  const topic = await selectLiveTopic(db, input.topicId);
  if (!topic) throw validationError({ topicId: 'Choose a topic from the list.' });

  const id = await insertQuery(db, {
    topicId: topic.topic_id,
    userId: viewer.id,
    visibility: input.visibility,
    body: input.body,
  });
  await notify(deps, {
    kind: 'query_asked',
    actorId: viewer.id,
    topicId: topic.topic_id,
    categoryId: topic.cat_id,
    visibility: input.visibility,
  });
  const audience = privateQueryAudience(await getScopedActor(db, viewer));
  const row = await selectQuery(db, id, audience);
  if (!row) throw new Error('Inserted query not found');
  return toQueryDto(row, deps.avatarUrl);
}

/**
 * Answers a query, or replies in its thread: the topic's ambassadors and admins, and its author.
 * Then tells the asker and the author replied to, if they may still see the query.
 */
export async function replyToQuery(
  deps: { db: Db; avatarUrl: AvatarUrl; log: Logger },
  viewer: Viewer,
  queryId: string,
  input: ReplyInput,
): Promise<QueryReplyDto> {
  const { db } = deps;
  const { actor, row, access } = await authorize(db, viewer, queryId);
  if (!canReplyToQuery(actor, access)) {
    throw new AppError(
      'FORBIDDEN',
      'Only the person who asked, the ambassadors of this topic and admins can reply here.',
    );
  }
  const parent =
    input.parentId === null ? null : await selectReplyParent(db, row.query_id, input.parentId);
  if (parent === undefined) {
    throw new AppError('NOT_FOUND', 'The reply you’re answering is no longer available.');
  }

  const id = await insertReply(db, {
    queryId: row.query_id,
    parentId: parent?.id ?? null,
    userId: viewer.id,
    body: input.body,
  });
  await notify(deps, {
    kind: 'query_replied',
    actorId: viewer.id,
    query: { id: row.query_id, ...access },
    parent,
  });
  const reply = await selectReply(db, id);
  if (!reply) throw new Error('Inserted reply not found');
  return toReplyDto(reply, row.query_id, deps.avatarUrl);
}

/** Removes a query with its thread: the topic's ambassadors and admins. */
export async function removeQuery(db: Db, viewer: Viewer, queryId: string): Promise<void> {
  const { actor, row, access } = await authorize(db, viewer, queryId);
  assertModerator(actor, access);
  if (!(await softDeleteQuery(db, row.query_id, viewer.id))) throw queryNotFound();
}

/** Removes one answer or reply of a query: the topic's ambassadors and admins. */
export async function removeReply(
  db: Db,
  viewer: Viewer,
  queryId: string,
  replyId: string,
): Promise<void> {
  const { actor, row, access } = await authorize(db, viewer, queryId);
  assertModerator(actor, access);
  const removed =
    uuid.safeParse(replyId).success &&
    (await softDeleteReply(db, row.query_id, replyId, viewer.id));
  if (!removed) throw new AppError('NOT_FOUND', 'This reply doesn’t exist or was already removed.');
}

/* ------------------------------------------------------------------ helpers */

/**
 * The one gate in front of every read and write of a single query: the live query (in a live
 * topic) and the viewer's role, status and categories as they are now. NOT_FOUND unless
 * canViewQuery allows it, whether it is missing, removed or private to others.
 */
async function authorize(
  db: Db,
  viewer: Viewer,
  queryId: string,
): Promise<{ actor: ScopedActor; row: QueryAccessRow; access: QueryAccess }> {
  const row = uuid.safeParse(queryId).success ? await selectQueryAccess(db, queryId) : undefined;
  if (!row) throw queryNotFound();
  const actor = await getScopedActor(db, viewer);
  const access: QueryAccess = {
    authorId: row.user_id,
    categoryId: row.cat_id,
    visibility: row.visibility,
  };
  if (!canViewQuery(actor, access)) throw queryNotFound();
  return { actor, row, access };
}

function assertModerator(actor: ScopedActor, access: QueryAccess): void {
  if (!canModerateQuery(actor, access)) {
    throw new AppError(
      'FORBIDDEN',
      'Only the ambassadors of this topic, or admins, can remove this.',
    );
  }
}

function toTopicDto(row: Awaited<ReturnType<typeof selectTopics>>[number]): QueryTopicDto {
  return {
    id: row.topic_id,
    title: row.title,
    description: row.description,
    category: { id: row.cat_id, name: row.cat_name, color: row.color },
    hasAmbassadors: row.has_ambassadors,
    publicCount: row.public_count,
    privateCount: row.private_count,
    createdAt: row.created_at.toISOString(),
  };
}

function toQueryDto(row: QueryRow, avatarUrl: AvatarUrl): QueryDto {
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
    author: { ...toAuthor(row, avatarUrl), role: row.author_role },
    createdAt: row.created_at.toISOString(),
    replyCount: row.reply_count,
  };
}

function toReplyDto(row: ReplyRow, queryId: string, avatarUrl: AvatarUrl): QueryReplyDto {
  const { author_id, author_name, author_occupation, author_avatar_key, author_role } = row;
  const author =
    row.removed ||
    author_id === null ||
    author_name === null ||
    author_occupation === null ||
    author_role === null
      ? null
      : {
          ...toAuthor({ author_id, author_name, author_occupation, author_avatar_key }, avatarUrl),
          role: author_role,
        };
  return {
    id: row.reply_id,
    queryId,
    parentId: row.parent_reply_id,
    author,
    body: row.removed ? null : row.body,
    removed: row.removed,
    createdAt: row.created_at.toISOString(),
  };
}

function hasConstraint(error: unknown, constraint: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'constraint' in error &&
    error.constraint === constraint
  );
}
