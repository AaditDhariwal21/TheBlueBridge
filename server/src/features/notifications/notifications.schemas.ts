import { z } from 'zod';

import { NOTIFICATIONS_PAGE_SIZE } from '../../../../shared/limits.ts';
import { cursorParam, pgTimestamp } from '../../lib/cursor.ts';

/**
 * `include=queries`: the client understands notifications about Queries (new_query,
 * new_private_query, query_reply, answer_reply). Clients from before Queries (a tab left open
 * across the deploy) don't send it and get none of them, since they can't show them. Remove
 * with the Queries contract step (docs/DATABASE.md), when every client sends it.
 */
const include = z.literal('queries', { error: 'Unknown include.' }).optional();

/** GET /me/notifications?cursor&limit&include */
export const listNotificationsQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(NOTIFICATIONS_PAGE_SIZE),
  cursor: cursorParam.optional(),
  include,
});

/** GET /me/notifications/unread-count?include */
export const unreadCountQuery = z.strictObject({ include });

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
