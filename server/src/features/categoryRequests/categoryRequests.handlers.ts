import type { RequestHandler } from 'express';

import type { Db } from '../../db/schema.ts';
import type { AvatarStorage } from '../../lib/avatarStorage.ts';
import { parseInput } from '../../lib/validation.ts';
import { viewerOf } from '../../middleware/authenticate.ts';
import { createRequestBody, decisionBody, listRequestsQuery } from './categoryRequests.schemas.ts';
import {
  approveRequest,
  cancelMyRequest,
  getMyLatestRequest,
  listPendingRequests,
  rejectRequest,
  requestCategoryChange,
} from './categoryRequests.service.ts';

interface Deps {
  db: Db;
  avatars: AvatarStorage;
}
type ByRequest = RequestHandler<{ requestId: string }>;

/* --------------------------------------------------------------- ambassador */

/** Her latest request (waiting or decided), or null. */
export function getMyRequestHandler({ db }: Pick<Deps, 'db'>): RequestHandler {
  return async (req, res) => {
    res.json({ request: await getMyLatestRequest(db, viewerOf(req)) });
  };
}

/** Body `{ categoryIds }`: the set she wants. 201 with the waiting request. */
export function createRequestHandler({ db }: Pick<Deps, 'db'>): RequestHandler {
  return async (req, res) => {
    const categoryIds = parseInput(createRequestBody, req.body);
    const request = await requestCategoryChange({ db, log: req.log }, viewerOf(req), categoryIds);
    res.status(201).json({ request });
  };
}

/** Withdraws her waiting request; answers with her latest request. */
export function cancelRequestHandler({ db }: Pick<Deps, 'db'>): ByRequest {
  return async (req, res) => {
    res.json({ request: await cancelMyRequest(db, viewerOf(req), req.params.requestId) });
  };
}

/* -------------------------------------------------------------------- admin */

export function listRequestsHandler({ db, avatars }: Deps): RequestHandler {
  return async (req, res) => {
    const page = parseInput(listRequestsQuery, req.query);
    res.json(await listPendingRequests(db, avatars.urlOf, page));
  };
}

/** Body `{ note? }`: approves, with the updated request. */
export function approveRequestHandler({ db, avatars }: Deps): ByRequest {
  return async (req, res) => {
    const note = parseInput(decisionBody, req.body);
    const deps = { db, avatarUrl: avatars.urlOf, log: req.log };
    res.json({ request: await approveRequest(deps, viewerOf(req), req.params.requestId, note) });
  };
}

/** Body `{ note? }`: rejects, with the updated request. */
export function rejectRequestHandler({ db, avatars }: Deps): ByRequest {
  return async (req, res) => {
    const note = parseInput(decisionBody, req.body);
    const deps = { db, avatarUrl: avatars.urlOf, log: req.log };
    res.json({ request: await rejectRequest(deps, viewerOf(req), req.params.requestId, note) });
  };
}
