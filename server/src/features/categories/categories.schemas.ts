import { z } from 'zod';

import {
  CATEGORY_COLORS,
  categoryNameProblem,
  normalizeCategoryName,
} from '../../../../shared/categories.ts';
import { optionalSingleLineText } from '../../lib/validation.ts';
import { ADMIN_REASON_MAX } from '../adminLog/adminLog.service.ts';

/**
 * A category's name, normalized to its one stored form (shared/categories.ts: trimmed, single
 * spaces, each word capitalised) and then checked: 2 to 30 characters of letters, digits and a
 * little punctuation. Uniqueness, ignoring case, is checked by the service and the database.
 */
const categoryName = z
  .string({ error: 'Enter a name.' })
  .transform(normalizeCategoryName)
  .superRefine((name, ctx) => {
    const problem = categoryNameProblem(name);
    if (problem !== null) ctx.addIssue({ code: 'custom', message: problem });
  });

const categoryColor = z.enum(CATEGORY_COLORS, { error: 'Choose a colour from the palette.' });

const reason = optionalSingleLineText(ADMIN_REASON_MAX);

/** POST /admin/categories */
export const createCategoryBody = z.strictObject({
  name: categoryName,
  color: categoryColor,
  reason,
});

/** PATCH /admin/categories/:categoryId: a new name, a new colour, or both. */
export const updateCategoryBody = z
  .strictObject({ name: categoryName.optional(), color: categoryColor.optional(), reason })
  .refine((body) => body.name !== undefined || body.color !== undefined, {
    error: 'Change the name or the colour.',
    path: ['name'],
  });

export type CreateCategoryInput = z.output<typeof createCategoryBody>;
export type UpdateCategoryInput = z.output<typeof updateCategoryBody>;
