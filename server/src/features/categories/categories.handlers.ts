import type { RequestHandler } from 'express';

import type { Db } from '../../db/schema.ts';
import { parseInput } from '../../lib/validation.ts';
import { viewerOf } from '../../middleware/authenticate.ts';
import { createCategoryBody, updateCategoryBody } from './categories.schemas.ts';
import {
  createCategory,
  listCategories,
  listCategoriesForAdmin,
  updateCategoryById,
} from './categories.service.ts';

export function listCategoriesHandler(deps: { db: Db }): RequestHandler {
  return async (_req, res) => {
    res.json({ categories: await listCategories(deps.db) });
  };
}

/** Admins: `{ categories, palette }`. */
export function listAdminCategoriesHandler({ db }: { db: Db }): RequestHandler {
  return async (_req, res) => {
    res.json(await listCategoriesForAdmin(db));
  };
}

/** Admins: body `{ name, color, reason? }`. */
export function createCategoryHandler({ db }: { db: Db }): RequestHandler {
  return async (req, res) => {
    const input = parseInput(createCategoryBody, req.body);
    res.status(201).json({ category: await createCategory(db, viewerOf(req), input) });
  };
}

/** Admins: body `{ name?, color?, reason? }`. */
export function updateCategoryHandler({ db }: { db: Db }): RequestHandler<{ categoryId: string }> {
  return async (req, res) => {
    const input = parseInput(updateCategoryBody, req.body);
    const category = await updateCategoryById(db, viewerOf(req), req.params.categoryId, input);
    res.json({ category });
  };
}
