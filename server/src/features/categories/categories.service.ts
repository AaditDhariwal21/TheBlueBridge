import { z } from 'zod';

import { CATEGORY_COLORS } from '../../../../shared/categories.ts';
import type { CategoryColor, Db } from '../../db/schema.ts';
import { AppError, hasConstraint, validationError } from '../../lib/errors.ts';
import type { Viewer } from '../../middleware/authenticate.ts';
import { canManageCategories } from '../../policies/permissions.ts';
import { logAdminAction } from '../adminLog/adminLog.service.ts';
import {
  countCategoriesByIds,
  insertCategory,
  lockCategory,
  selectCategories,
  selectClashes,
  updateCategory,
} from './categories.repository.ts';
import type { CreateCategoryInput, UpdateCategoryInput } from './categories.schemas.ts';

/**
 * Categories. Everything refers to a category by id, so a rename or recolour shows everywhere
 * at once: names and colours are read from this table on every request, never copied (the
 * admin log's entries alone keep the names they had, as a record of what happened then).
 */
export interface Category {
  id: string;
  name: string;
  color: CategoryColor;
}

/** One palette colour, and the category using it (null while it is free). */
export interface PaletteEntry {
  color: CategoryColor;
  categoryId: string | null;
}

export async function listCategories(db: Db): Promise<Category[]> {
  const rows = await selectCategories(db);
  return rows.map(toCategory);
}

/** True when every id names a category. Ids must be distinct. */
export async function allCategoriesExist(db: Db, ids: readonly string[]): Promise<boolean> {
  if (ids.length === 0) return true;
  return (await countCategoriesByIds(db, ids)) === ids.length;
}

/**
 * GET /admin/categories: every category, and the palette (the one list of colours there is,
 * shared/categories.ts) with who uses each colour, for the admin panel's colour picker.
 */
export async function listCategoriesForAdmin(
  db: Db,
): Promise<{ categories: Category[]; palette: PaletteEntry[] }> {
  const categories = await listCategories(db);
  const palette = CATEGORY_COLORS.map((color) => ({
    color,
    categoryId: categories.find((category) => category.color === color)?.id ?? null,
  }));
  return { categories, palette };
}

/** POST /admin/categories: a new category, logged in the same transaction. */
export async function createCategory(
  db: Db,
  viewer: Viewer,
  input: CreateCategoryInput,
): Promise<Category> {
  assertCanManage(viewer);
  await assertFree(db, { name: input.name, color: input.color, exceptId: null });
  const id = await saving(() =>
    db.transaction().execute(async (trx) => {
      const categoryId = await insertCategory(trx, { name: input.name, color: input.color });
      await logAdminAction(trx, {
        adminId: viewer.id,
        action: 'category_created',
        targetId: categoryId,
        targetLabel: input.name,
        reason: input.reason,
        details: { color: input.color },
      });
      return categoryId;
    }),
  );
  return { id, name: input.name, color: input.color };
}

/**
 * PATCH /admin/categories/:id: renames and/or recolours a category, under the same rules as a
 * new one. Each change made is logged (renamed, recoloured) in the same transaction; asking for
 * what it already is changes and logs nothing.
 */
export async function updateCategoryById(
  db: Db,
  viewer: Viewer,
  categoryId: string,
  input: UpdateCategoryInput,
): Promise<Category> {
  assertCanManage(viewer);
  const notFound = new AppError('NOT_FOUND', 'This category doesn’t exist.');
  if (!z.uuid().safeParse(categoryId).success) throw notFound;

  return saving(() =>
    db.transaction().execute(async (trx) => {
      const current = await lockCategory(trx, categoryId);
      if (!current) throw notFound;
      const name = input.name ?? current.cat_name;
      const color = input.color ?? current.color;
      const renamed = name !== current.cat_name;
      const recoloured = color !== current.color;
      await assertFree(trx, {
        name: renamed ? name : null,
        color: recoloured ? color : null,
        exceptId: categoryId,
      });
      if (renamed || recoloured) await updateCategory(trx, categoryId, { name, color });

      const entry = { adminId: viewer.id, targetId: categoryId, targetLabel: name };
      if (renamed) {
        await logAdminAction(trx, {
          ...entry,
          action: 'category_renamed',
          reason: input.reason,
          details: { from: current.cat_name, to: name },
        });
      }
      if (recoloured) {
        await logAdminAction(trx, {
          ...entry,
          action: 'category_recoloured',
          reason: input.reason,
          details: { from: current.color, to: color },
        });
      }
      return { id: categoryId, name, color };
    }),
  );
}

function assertCanManage(viewer: Viewer): void {
  if (!canManageCategories(viewer)) {
    throw new AppError('FORBIDDEN', 'Only admins can change categories.');
  }
}

const NAME_TAKEN = 'A category with this name already exists.';
const COLOR_TAKEN = 'Another category uses this colour. Choose a free one.';

/** The friendly check before writing; the unique indexes settle any race (see `saving`). */
async function assertFree(
  db: Db,
  values: { name: string | null; color: CategoryColor | null; exceptId: string | null },
): Promise<void> {
  if (values.name === null && values.color === null) return;
  const clashes = await selectClashes(db, values);
  const fields: Record<string, string> = {};
  const nameKey = values.name?.toLowerCase();
  if (clashes.some((row) => row.cat_name.toLowerCase() === nameKey)) fields.name = NAME_TAKEN;
  if (clashes.some((row) => row.color === values.color)) fields.color = COLOR_TAKEN;
  if (Object.keys(fields).length > 0) throw validationError(fields);
}

/** Turns the database's rules into field errors, for a write that lost a race. */
async function saving<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (
      hasConstraint(error, 'categories_name_lower_key') ||
      hasConstraint(error, 'categories_cat_name_key')
    ) {
      throw validationError({ name: NAME_TAKEN });
    }
    if (hasConstraint(error, 'categories_color_key')) throw validationError({ color: COLOR_TAKEN });
    if (hasConstraint(error, 'categories_cat_name_display_check')) {
      throw validationError({ name: 'Use letters, numbers, spaces and simple punctuation.' });
    }
    throw error;
  }
}

function toCategory(row: { cat_id: string; cat_name: string; color: CategoryColor }): Category {
  return { id: row.cat_id, name: row.cat_name, color: row.color };
}
