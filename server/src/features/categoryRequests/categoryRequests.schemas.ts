import { z } from 'zod';

import { PROFILE_LIMITS, REVIEW_NOTE_MAX } from '../../../../shared/limits.ts';
import { cursorParam } from '../../lib/cursor.ts';
import { optionalSingleLineText } from '../../lib/validation.ts';

const { ambassadorCategoriesMin: CATEGORIES_MIN, ambassadorCategoriesMax: CATEGORIES_MAX } =
  PROFILE_LIMITS;
const categoriesMessage = `Choose ${CATEGORIES_MIN} to ${CATEGORIES_MAX} categories.`;

/**
 * POST /me/category-requests: `{ categoryIds }`, the complete set she wants (1 to 3, as at
 * sign-up), not a diff. The service checks the ids against the database.
 */
export const createRequestBody = z
  .strictObject({
    categoryIds: z
      .array(z.uuid({ error: 'Choose categories from the list.' }), { error: categoriesMessage })
      .min(CATEGORIES_MIN, { error: categoriesMessage })
      .max(CATEGORIES_MAX, { error: categoriesMessage })
      .refine((ids) => new Set(ids).size === ids.length, { error: 'Choose each category once.' }),
  })
  .transform((body) => body.categoryIds);

/**
 * POST /admin/category-requests/:id/approve and /reject: `{ note? }`. Optional either way;
 * when given, she sees it as a message from the team, and it is kept in the admin log. The
 * body may be left out entirely.
 */
export const decisionBody = z
  .strictObject({ note: optionalSingleLineText(REVIEW_NOTE_MAX) })
  .optional()
  .transform((body) => body?.note ?? null);

/** GET /admin/category-requests?cursor&limit */
export const listRequestsQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: cursorParam.optional(),
});
