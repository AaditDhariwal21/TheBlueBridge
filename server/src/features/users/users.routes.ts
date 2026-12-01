import { Router, type RequestHandler } from 'express';

import type { Db } from '../../db/schema.ts';
import type { AvatarStorage } from '../../lib/avatarStorage.ts';
import { requireApproved } from '../../middleware/authenticate.ts';
import { receiveAvatar } from '../../middleware/avatarUpload.ts';
import { avatarRateLimit } from '../../middleware/rateLimits.ts';
import {
  changeAvatarHandler,
  getMeHandler,
  reapplyHandler,
  removeAvatarHandler,
} from './users.handlers.ts';

/**
 * The signed-in user's own account. Reapplying is open to rejected applicants only (the
 * service checks), and limited per account like other writes.
 */
export function usersRoutes(deps: {
  db: Db;
  avatars: AvatarStorage;
  requireAuth: RequestHandler;
  limitWrites: RequestHandler;
}): Router {
  const router = Router();
  router.get('/me', deps.requireAuth, getMeHandler(deps));
  router.post('/me/reapply', deps.requireAuth, deps.limitWrites, reapplyHandler(deps));
  // The upload is read only after the token, the account and the budget are checked.
  const photo = [deps.requireAuth, requireApproved, avatarRateLimit()];
  router.post('/me/avatar', ...photo, receiveAvatar, changeAvatarHandler(deps));
  router.delete('/me/avatar', ...photo, removeAvatarHandler(deps));
  return router;
}
