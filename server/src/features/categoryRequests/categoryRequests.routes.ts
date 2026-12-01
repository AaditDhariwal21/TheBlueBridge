import { Router, type RequestHandler } from 'express';

import type { Db } from '../../db/schema.ts';
import { requireApproved } from '../../middleware/authenticate.ts';
import {
  cancelRequestHandler,
  createRequestHandler,
  getMyRequestHandler,
} from './categoryRequests.handlers.ts';

/**
 * An ambassador's own category change request. Approved accounts only; the service then
 * allows ambassadors alone to ask (policies: canRequestCategoryChange). Asking and withdrawing
 * count against the per-member write limit. The admin side is in features/admin/admin.routes.ts.
 */
export function categoryRequestsRoutes(deps: {
  db: Db;
  requireAuth: RequestHandler;
  limitWrites: RequestHandler;
}): Router {
  const approved = [deps.requireAuth, requireApproved];
  const router = Router();
  router.get('/me/category-requests/latest', ...approved, getMyRequestHandler(deps));
  router.post('/me/category-requests', ...approved, deps.limitWrites, createRequestHandler(deps));
  router.post(
    '/me/category-requests/:requestId/cancel',
    ...approved,
    deps.limitWrites,
    cancelRequestHandler(deps),
  );
  return router;
}
