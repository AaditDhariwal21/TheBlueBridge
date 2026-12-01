import { z } from 'zod';

import { PROFILE_LIMITS, REVIEW_NOTE_MAX } from '../../../../shared/limits.ts';
import { USER_ROLES } from '../../db/schema.ts';
import { cursorCodec } from '../../lib/cursor.ts';
import { normalizeSingleLine } from '../../lib/text.ts';
import { optionalSingleLineText, singleLineText } from '../../lib/validation.ts';

/** The directory's sort key of the last row: role rank, lowercased name, id. */
export const directoryCursor = cursorCodec(
  z.strictObject({
    k: z.number().int().min(0).max(2),
    n: z.string().max(400),
    id: z.uuid(),
  }),
);
export type DirectoryCursor = z.output<typeof directoryCursor.param>;

/** Directory search limits. The client mirrors these (client/src/features/members/api.ts). */
export const DIRECTORY_SEARCH_LIMITS = { queryMin: 2, queryMax: 100 } as const;

/** GET /members?q&roles (comma-separated roles, any of them)&cursor&limit */
export const directoryQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: directoryCursor.param.optional(),
  q: z
    .string()
    .transform(normalizeSingleLine)
    .pipe(
      z
        .string()
        .min(DIRECTORY_SEARCH_LIMITS.queryMin, {
          error: `Type at least ${DIRECTORY_SEARCH_LIMITS.queryMin} characters.`,
        })
        .max(DIRECTORY_SEARCH_LIMITS.queryMax, {
          error: `Keep the search under ${DIRECTORY_SEARCH_LIMITS.queryMax} characters.`,
        }),
    )
    .optional(),
  roles: z
    .string()
    .max(100)
    .transform((value) => [...new Set(value.split(',').filter(Boolean))])
    .pipe(
      z
        .array(z.enum(USER_ROLES, { error: 'Choose roles from the list.' }))
        .min(1, { error: 'Choose at least one role.' }),
    )
    .optional(),
});

/**
 * GET /admin/members: everyone, in directory order. `q` matches anywhere in the name or the
 * occupation, case-insensitively.
 */
export const adminMembersQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: directoryCursor.param.optional(),
  q: z
    .string()
    .transform(normalizeSingleLine)
    .pipe(z.string().max(100, { error: 'Keep the search under 100 characters.' }))
    .transform((value) => value || undefined)
    .optional(),
  status: z
    .enum(['pending', 'approved', 'rejected'], {
      error: 'Choose pending, approved or not approved.',
    })
    .optional(),
  role: z.enum(USER_ROLES, { error: 'Choose a role from the list.' }).optional(),
});

/**
 * POST /admin/members/:id/approve: `{ note? }`. The note is optional; when given, the member
 * sees it as a message from the team, and it is kept in the admin log.
 */
export const approveBody = z
  .strictObject({ note: optionalSingleLineText(REVIEW_NOTE_MAX) })
  .optional()
  .transform((body) => body?.note ?? null);

/** POST /admin/members/:id/reject: `{ note }`, required: it tells the applicant why. */
export const rejectBody = z
  .strictObject({
    note: singleLineText(1, REVIEW_NOTE_MAX, 'Write a message to the applicant.'),
  })
  .transform((body) => body.note);

const { ambassadorCategoriesMin: CATEGORIES_MIN, ambassadorCategoriesMax: CATEGORIES_MAX } =
  PROFILE_LIMITS;
const categoriesMessage = `Choose ${CATEGORIES_MIN} to ${CATEGORIES_MAX} categories.`;

/**
 * POST /admin/members/:id/promote: `{ categoryIds, weeklyHours, note? }`. The same categories
 * (1 to 3) and weekly-hours options as an ambassador's application; the service checks both
 * against the database. The optional note is shown to the member and kept in the admin log.
 */
export const promoteBody = z.strictObject({
  categoryIds: z
    .array(z.uuid({ error: 'Choose categories from the list.' }), { error: categoriesMessage })
    .min(CATEGORIES_MIN, { error: categoriesMessage })
    .max(CATEGORIES_MAX, { error: categoriesMessage })
    .refine((ids) => new Set(ids).size === ids.length, { error: 'Choose each category once.' }),
  weeklyHours: z
    .string({ error: 'Choose how many hours a week they can offer.' })
    .regex(/^[a-z0-9_]{1,40}$/, { error: 'Choose from the list.' }),
  note: optionalSingleLineText(REVIEW_NOTE_MAX),
});
export type PromoteInput = z.output<typeof promoteBody>;

/** POST /admin/members/:id/demote: `{ note? }`. The body may be left out entirely. */
export const demoteBody = z
  .strictObject({ note: optionalSingleLineText(REVIEW_NOTE_MAX) })
  .optional()
  .transform((body) => body?.note ?? null);
