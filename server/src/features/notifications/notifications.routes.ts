import { Router, type RequestHandler } from 'express';

import type { Db } from '../../db/schema.ts';
import { notificationReadRateLimit } from '../../middleware/rateLimits.ts';
import {
  listNotificationsHandler,
  markReadHandler,
  unreadCountHandler,
} from './notifications.handlers.ts';

/**
 * The signed-in person's own notifications, whatever their status (an applicant hears about
 * her decision). Nobody can read or mark anyone else's: every query is scoped to the viewer.
 * The bell polls the count about once a minute per tab, so reads get a per-account budget.
 */
export function notificationsRoutes(deps: { db: Db; requireAuth: RequestHandler }): Router {
  const router = Router();
  const reads = notificationReadRateLimit();
  router.get('/me/notifications', deps.requireAuth, reads, listNotificationsHandler(deps));
  router.get('/me/notifications/unread-count', deps.requireAuth, reads, unreadCountHandler(deps));
  router.post('/me/notifications/read', deps.requireAuth, reads, markReadHandler(deps));
  return router;
}
