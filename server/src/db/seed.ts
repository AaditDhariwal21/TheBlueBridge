import type { CategoryColor, Db } from './schema.ts';

/**
 * The first categories, for a new database. After that admins add, rename and recolour
 * categories in the admin panel, so the seed never changes an existing row: a category whose
 * name (ignoring case) or colour is already taken is skipped. Safe to run repeatedly.
 */
export const SEED_CATEGORIES = [
  { name: 'Health', color: 'pink' },
  { name: 'Finance', color: 'green' },
  { name: 'Tech', color: 'blue' },
  { name: 'Entrepreneurship', color: 'orange' },
  { name: 'Legal', color: 'black' },
] as const satisfies readonly { name: string; color: CategoryColor }[];

/** Returns how many categories were inserted. */
export async function seedCategories(db: Db): Promise<number> {
  const rows = await db
    .insertInto('categories')
    .values(SEED_CATEGORIES.map(({ name, color }) => ({ cat_name: name, color })))
    // No conflict target: skips a row that clashes with any unique rule (name, name ignoring
    // case, colour).
    .onConflict((oc) => oc.doNothing())
    .returning('cat_id')
    .execute();
  return rows.length;
}
