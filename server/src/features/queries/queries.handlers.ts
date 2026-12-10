import type { RequestHandler } from 'express';

import type { Db } from '../../db/schema.ts';
import type { AvatarStorage } from '../../lib/avatarStorage.ts';
import { parseInput } from '../../lib/validation.ts';
import { viewerOf } from '../../middleware/authenticate.ts';
import { adminReasonBody } from '../adminLog/adminLog.schemas.ts';
import {
  askQueryBody,
  listActivityQuery,
  listQueriesQuery,
  replyBody,
  startTopicBody,
} from './queries.schemas.ts';
import {
  askQuery,
  getQuery,
  listActivity,
  listQueries,
  listTopics,
  removeQuery,
  removeReply,
  removeTopic,
  replyToQuery,
  startTopic,
} from './queries.service.ts';

interface Deps {
  db: Db;
  avatars: AvatarStorage;
}
type ByQuery = RequestHandler<{ queryId: string }>;

export function listTopicsHandler({ db }: Pick<Deps, 'db'>): RequestHandler {
  return async (req, res) => {
    res.json({ topics: await listTopics(db, viewerOf(req)) });
  };
}

export function listQueriesHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    const input = parseInput(listQueriesQuery, req.query);
    res.json(await listQueries(db, avatars.urlOf, viewerOf(req), input));
  };
}

/** `{ query, replies }`: the query and its whole thread. */
export function getQueryHandler({ db, avatars }: Deps): ByQuery {
  return async (req, res) => {
    res.json(await getQuery(db, avatars.urlOf, viewerOf(req), req.params.queryId));
  };
}

export function askQueryHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    const input = parseInput(askQueryBody, req.body);
    const query = await askQuery(
      { db, avatarUrl: avatars.urlOf, log: req.log },
      viewerOf(req),
      input,
    );
    res.status(201).json({ query });
  };
}

export function replyHandler({ db, avatars }: Deps): ByQuery {
  return async (req, res) => {
    const input = parseInput(replyBody, req.body);
    const reply = await replyToQuery(
      { db, avatarUrl: avatars.urlOf, log: req.log },
      viewerOf(req),
      req.params.queryId,
      input,
    );
    res.status(201).json({ reply });
  };
}

export function removeQueryHandler({ db }: Pick<Deps, 'db'>): ByQuery {
  return async (req, res) => {
    await removeQuery(db, viewerOf(req), req.params.queryId);
    res.status(204).end();
  };
}

export function removeReplyHandler({
  db,
}: Pick<Deps, 'db'>): RequestHandler<{ queryId: string; replyId: string }> {
  return async (req, res) => {
    await removeReply(db, viewerOf(req), req.params.queryId, req.params.replyId);
    res.status(204).end();
  };
}

export function listMyActivityHandler({ db }: Pick<Deps, 'db'>): RequestHandler {
  return async (req, res) => {
    const page = parseInput(listActivityQuery, req.query);
    res.json(await listActivity(db, viewerOf(req), { scope: 'account' }, page));
  };
}

/** A member's public queries and replies, shown on their profile. */
export function listMemberActivityHandler({
  db,
}: Pick<Deps, 'db'>): RequestHandler<{ userId: string }> {
  return async (req, res) => {
    const page = parseInput(listActivityQuery, req.query);
    const of = { scope: 'profile', authorId: req.params.userId } as const;
    res.json(await listActivity(db, viewerOf(req), of, page));
  };
}

/** Admins: body `{ categoryId, title, description }`. */
export function startTopicHandler({ db }: Pick<Deps, 'db'>): RequestHandler {
  return async (req, res) => {
    const input = parseInput(startTopicBody, req.body);
    res.status(201).json({ topic: await startTopic(db, viewerOf(req), input) });
  };
}

/** Admins: body `{ reason? }`, recorded in the admin action log. */
export function removeTopicHandler({ db }: Pick<Deps, 'db'>): RequestHandler<{ topicId: string }> {
  return async (req, res) => {
    const reason = parseInput(adminReasonBody, req.body);
    await removeTopic(db, viewerOf(req), req.params.topicId, reason);
    res.status(204).end();
  };
}
