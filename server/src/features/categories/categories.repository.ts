import { sql } from 'kysely';

import type { CategoryColor, Db } from '../../db/schema.ts';

export function selectCategories(db: Db) {
  return db
    .selectFrom('categories')
    .select(['cat_id', 'cat_name', 'color'])
    .orderBy('cat_name')
    .execute();
}

export async function countCategoriesByIds(db: Db, ids: readonly string[]): Promise<number> {
  const row = await db
    .selectFrom('categories')
    .select(sql<number>`count(*)::int`.as('count'))
    .where('cat_id', 'in', ids)
    .executeTakeFirstOrThrow();
  return row.count;
}

/** One category, locked until the transaction ends (renaming or recolouring it). */
export function lockCategory(trx: Db, categoryId: string) {
  return trx
    .selectFrom('categories')
    .select(['cat_id', 'cat_name', 'color'])
    .where('cat_id', '=', categoryId)
    .forNoKeyUpdate()
    .executeTakeFirst();
}

/**
 * Another category already using this name (ignoring case, categories_name_lower_key) or this
 * colour (categories_color_key). `exceptId`: the category being edited.
 */
export function selectClashes(
  db: Db,
  values: { name: string | null; color: CategoryColor | null; exceptId: string | null },
) {
  return db
    .selectFrom('categories')
    .select(['cat_id', 'cat_name', 'color'])
    .where((eb) =>
      eb.or([
        values.name === null
          ? eb.val(false)
          : eb(sql`lower(cat_name)`, '=', values.name.toLowerCase()),
        values.color === null ? eb.val(false) : eb('color', '=', values.color),
      ]),
    )
    .$if(values.exceptId !== null, (qb) => qb.where('cat_id', '<>', values.exceptId ?? ''))
    .execute();
}

export async function insertCategory(
  trx: Db,
  values: { name: string; color: CategoryColor },
): Promise<string> {
  const { cat_id } = await trx
    .insertInto('categories')
    .values({ cat_name: values.name, color: values.color })
    .returning('cat_id')
    .executeTakeFirstOrThrow();
  return cat_id;
}

export async function updateCategory(
  trx: Db,
  categoryId: string,
  values: { name: string; color: CategoryColor },
): Promise<void> {
  await trx
    .updateTable('categories')
    .set({ cat_name: values.name, color: values.color })
    .where('cat_id', '=', categoryId)
    .execute();
}
