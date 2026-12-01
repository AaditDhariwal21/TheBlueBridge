import type { RequestHandler } from 'express';

import type { Db } from '../../db/schema.ts';
import { parseInput } from '../../lib/validation.ts';
import { viewerOf } from '../../middleware/authenticate.ts';
import { listNotificationsQuery, markReadBody } from './notifications.schemas.ts';
import {
  getUnreadCount,
  listNotifications,
  markNotificationsRead,
} from './notifications.service.ts';

interface Deps {
  db: Db;
}

export function listNotificationsHandler({ db }: Deps): RequestHandler {
  return async (req, res) => {
    const page = parseInput(listNotificationsQuery, req.query);
    res.json(await listNotifications(db, viewerOf(req), page));
  };
}

/** Polled by the bell: just the number. */
export function unreadCountHandler({ db }: Deps): RequestHandler {
  return async (req, res) => {
    res.json({ count: await getUnreadCount(db, viewerOf(req)) });
  };
}

/** Body `{ notifications: [{ id, version }] }`; answers with the new unread count. */
export function markReadHandler({ db }: Deps): RequestHandler {
  return async (req, res) => {
    const shown = parseInput(markReadBody, req.body);
    res.json({ count: await markNotificationsRead(db, viewerOf(req), shown) });
  };
}
