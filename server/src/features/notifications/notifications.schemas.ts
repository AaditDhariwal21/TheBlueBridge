import { z } from 'zod';

import { NOTIFICATIONS_PAGE_SIZE } from '../../../../shared/limits.ts';
import { cursorParam, pgTimestamp } from '../../lib/cursor.ts';

/** GET /me/notifications?cursor&limit */
export const listNotificationsQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(NOTIFICATIONS_PAGE_SIZE),
  cursor: cursorParam.optional(),
});

/** At most one page's worth per request (the panel marks what it shows, page by page). */
const MARK_MAX = 50;

/**
 * POST /me/notifications/read: `{ notifications: [{ id, version }] }`, exactly the ones that
 * were shown, each with the version it was shown at. Never "everything".
 */
export const markReadBody = z
  .strictObject({
    notifications: z
      .array(
        z.strictObject({
          id: z.uuid({ error: 'Not a notification.' }),
          version: pgTimestamp,
        }),
        { error: 'List the notifications that were shown.' },
      )
      .min(1, { error: 'List the notifications that were shown.' })
      .max(MARK_MAX, { error: `At most ${MARK_MAX} at a time.` }),
  })
  .transform((body) => body.notifications);
