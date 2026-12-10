import { Router, type RequestHandler } from 'express';

import type { Db } from '../../db/schema.ts';
import type { AvatarStorage } from '../../lib/avatarStorage.ts';
import { requireApproved } from '../../middleware/authenticate.ts';
import {
  askQueryHandler,
  getQueryHandler,
  listMemberActivityHandler,
  listMyActivityHandler,
  listQueriesHandler,
  listTopicsHandler,
  removeQueryHandler,
  removeReplyHandler,
  replyHandler,
} from './queries.handlers.ts';

/**
 * Queries, for signed-in people only: public queries, and the private ones the caller may see.
 * Responses differ by caller, so they are marked as such (on top of the API-wide
 * `Cache-Control: no-store`). Writing needs an approved account; the service then applies policies/permissions.ts.
 * Topics are started and removed under /admin/query-topics.
 */
export function queriesRoutes(deps: {
  db: Db;
  avatars: AvatarStorage;
  requireAuth: RequestHandler;
  limitWrites: RequestHandler;
}): Router {
  const write = [deps.requireAuth, requireApproved];
  const router = Router();
  const perViewer: RequestHandler = (_req, res, next) => {
    res.vary('Authorization');
    next();
  };

  router.get('/query-topics', perViewer, deps.requireAuth, listTopicsHandler(deps));
  router.get('/queries', perViewer, deps.requireAuth, listQueriesHandler(deps));
  router.post('/queries', ...write, deps.limitWrites, askQueryHandler(deps));
  router.get('/queries/:queryId', perViewer, deps.requireAuth, getQueryHandler(deps));
  router.delete('/queries/:queryId', ...write, removeQueryHandler(deps));
  router.post('/queries/:queryId/replies', ...write, deps.limitWrites, replyHandler(deps));
  router.delete('/queries/:queryId/replies/:replyId', ...write, removeReplyHandler(deps));

  router.get('/me/queries', deps.requireAuth, listMyActivityHandler(deps));
  // On a member's profile, which only approved members can open.
  router.get('/members/:userId/queries', ...write, listMemberActivityHandler(deps));
  return router;
}
