import { Router, type RequestHandler } from 'express';

import type { Db } from '../../db/schema.ts';
import type { AvatarStorage } from '../../lib/avatarStorage.ts';
import { requireAdmin } from '../../middleware/authenticate.ts';
import { adminRateLimit } from '../../middleware/rateLimits.ts';
import { listAdminActionsHandler } from '../adminLog/adminLog.handlers.ts';
import {
  createCategoryHandler,
  listAdminCategoriesHandler,
  updateCategoryHandler,
} from '../categories/categories.handlers.ts';
import {
  approveRequestHandler,
  listRequestsHandler,
  rejectRequestHandler,
} from '../categoryRequests/categoryRequests.handlers.ts';
import {
  approveMemberHandler,
  demoteMemberHandler,
  getMemberForAdminHandler,
  getOverviewHandler,
  listMemberReferralsHandler,
  listMembersForAdminHandler,
  promoteMemberHandler,
  rejectMemberHandler,
} from '../members/members.handlers.ts';
import { removeTopicHandler, startTopicHandler } from '../queries/queries.handlers.ts';

/**
 * Mounted at /admin: the admin panel's API. Every request, to any path here, must carry a
 * valid token (401), stay within the per-admin rate limit (429) and belong to an approved
 * admin (403), in that order. The handlers belong to the features that own the data.
 * Topics of Queries are listed by the public GET /query-topics (at most one live per category).
 */
export function adminRoutes(deps: {
  db: Db;
  avatars: AvatarStorage;
  requireAuth: RequestHandler;
}): Router {
  const router = Router();
  router.use(deps.requireAuth, adminRateLimit(), requireAdmin);

  router.get('/overview', getOverviewHandler(deps));

  router.get('/members', listMembersForAdminHandler(deps));
  router.get('/members/:userId', getMemberForAdminHandler(deps));
  router.get('/members/:userId/referrals', listMemberReferralsHandler(deps));
  router.post('/members/:userId/approve', approveMemberHandler(deps));
  router.post('/members/:userId/reject', rejectMemberHandler(deps));
  router.post('/members/:userId/promote', promoteMemberHandler(deps));
  router.post('/members/:userId/demote', demoteMemberHandler(deps));

  router.get('/category-requests', listRequestsHandler(deps));
  router.post('/category-requests/:requestId/approve', approveRequestHandler(deps));
  router.post('/category-requests/:requestId/reject', rejectRequestHandler(deps));

  router.get('/categories', listAdminCategoriesHandler(deps));
  router.post('/categories', createCategoryHandler(deps));
  router.patch('/categories/:categoryId', updateCategoryHandler(deps));

  router.post('/query-topics', startTopicHandler(deps));
  router.delete('/query-topics/:topicId', removeTopicHandler(deps));

  router.get('/action-logs', listAdminActionsHandler(deps));
  return router;
}
