import { Router } from 'express';

import type { Db } from '../../db/schema.ts';
import { listCategoriesHandler } from './categories.handlers.ts';

/**
 * Public: every category, read fresh on each request (no caching), so one an admin adds or
 * renames shows everywhere at once. Admins manage them under /admin/categories.
 */
export function categoriesRoutes(deps: { db: Db }): Router {
  const router = Router();
  router.get('/categories', listCategoriesHandler(deps));
  return router;
}
