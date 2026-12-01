import { sql } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';

import type { Db } from '../../db/schema.ts';
import { keysetBefore, type Cursor } from '../../lib/cursor.ts';

/**
 * The requester's row, locked until the transaction ends (FOR NO KEY UPDATE, like every role
 * or category change), so a request, its decision and a demotion of the same person are
 * serialised. Always taken before the request's own lock: one order everywhere, no deadlock.
 */
export function lockRequester(trx: Db, userId: string) {
  return trx
    .selectFrom('users')
    .select(['user_id', 'name', 'role', 'status'])
    .where('user_id', '=', userId)
    .forNoKeyUpdate()
    .executeTakeFirst();
}

/** A user's categories as { id, name, color }, alphabetical. */
export function selectUserCategories(db: Db, userId: string) {
  return db
    .selectFrom('user_categories as uc')
    .innerJoin('categories as c', 'c.cat_id', 'uc.cat_id')
    .select(['c.cat_id as id', 'c.cat_name as name', 'c.color'])
    .where('uc.user_id', '=', userId)
    .orderBy('c.cat_name')
    .execute();
}

/** A new waiting request and the categories it asks for. Returns its id. */
export async function insertRequest(
  trx: Db,
  values: { userId: string; categoryIds: readonly string[] },
): Promise<string> {
  const { request_id } = await trx
    .insertInto('category_change_requests')
    .values({ user_id: values.userId })
    .returning('request_id')
    .executeTakeFirstOrThrow();
  await trx
    .insertInto('category_change_request_categories')
    .values(values.categoryIds.map((cat_id) => ({ request_id, cat_id })))
    .execute();
  return request_id;
}

/** Every field a request is shown with, its requested categories, and who decided it. */
function requests(db: Db) {
  return db
    .selectFrom('category_change_requests as r')
    .innerJoin('users as u', 'u.user_id', 'r.user_id')
    .leftJoin('users as reviewer', 'reviewer.user_id', 'r.reviewed_by')
    .select((eb) => [
      'r.request_id',
      'r.user_id',
      'r.status',
      'r.review_note',
      'r.reviewed_at',
      'r.created_at',
      sql<string>`r.created_at::text`.as('created_at_key'),
      'u.name as user_name',
      'u.occupation as user_occupation',
      'u.role as user_role',
      'u.avatar_key as user_avatar_key',
      'reviewer.user_id as reviewer_id',
      'reviewer.name as reviewer_name',
      // The requested set, alphabetical (the primary key finds one request's rows).
      jsonArrayFrom(
        eb
          .selectFrom('category_change_request_categories as rc')
          .innerJoin('categories as c', 'c.cat_id', 'rc.cat_id')
          .select(['c.cat_id as id', 'c.cat_name as name', 'c.color'])
          .whereRef('rc.request_id', '=', 'r.request_id')
          .orderBy('c.cat_name'),
      ).as('requested'),
      // Her categories now (user_categories primary key).
      jsonArrayFrom(
        eb
          .selectFrom('user_categories as uc')
          .innerJoin('categories as c', 'c.cat_id', 'uc.cat_id')
          .select(['c.cat_id as id', 'c.cat_name as name', 'c.color'])
          .whereRef('uc.user_id', '=', 'r.user_id')
          .orderBy('c.cat_name'),
      ).as('current'),
    ]);
}

export function selectRequest(db: Db, requestId: string) {
  return requests(db).where('r.request_id', '=', requestId).executeTakeFirst();
}

/** One person's latest request, waiting or decided (category_change_requests_user_idx). */
export function selectLatestRequest(db: Db, userId: string) {
  return requests(db)
    .where('r.user_id', '=', userId)
    .orderBy('r.created_at', 'desc')
    .orderBy('r.request_id', 'desc')
    .limit(1)
    .executeTakeFirst();
}

/**
 * The waiting requests, newest first (category_change_requests_pending_idx, backwards).
 * Fetches limit + 1.
 */
export function selectPendingRequests(
  db: Db,
  page: { limit: number; cursor?: Cursor | undefined },
) {
  let query = requests(db).where('r.status', '=', 'pending');
  if (page.cursor !== undefined) {
    query = query.where(keysetBefore('r.created_at', 'r.request_id', page.cursor));
  }
  return query
    .orderBy('r.created_at', 'desc')
    .orderBy('r.request_id', 'desc')
    .limit(page.limit + 1)
    .execute();
}

/** How many wait (category_change_requests_pending_idx). */
export async function countPendingRequests(db: Db): Promise<number> {
  const row = await db
    .selectFrom('category_change_requests')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('status', '=', 'pending')
    .executeTakeFirstOrThrow();
  return row.n;
}

/** The request's owner and status, locked until the transaction ends. */
export function lockRequest(trx: Db, requestId: string) {
  return trx
    .selectFrom('category_change_requests')
    .select(['request_id', 'user_id', 'status'])
    .where('request_id', '=', requestId)
    .forUpdate()
    .executeTakeFirst();
}

/** The owner of a request, read without a lock (to know whose row to lock first). */
export function selectRequestOwner(db: Db, requestId: string) {
  return db
    .selectFrom('category_change_requests')
    .select('user_id')
    .where('request_id', '=', requestId)
    .executeTakeFirst();
}

/** The category ids a request asks for. */
export async function selectRequestedIds(db: Db, requestId: string): Promise<string[]> {
  const rows = await db
    .selectFrom('category_change_request_categories')
    .select('cat_id')
    .where('request_id', '=', requestId)
    .execute();
  return rows.map((row) => row.cat_id);
}

/** Records the decision and the note she will see. */
export async function markDecided(
  trx: Db,
  requestId: string,
  decision: { status: 'approved' | 'rejected'; reviewerId: string; note: string | null },
): Promise<void> {
  await trx
    .updateTable('category_change_requests')
    .set({
      status: decision.status,
      reviewed_by: decision.reviewerId,
      reviewed_at: sql<Date>`now()`,
      review_note: decision.note,
    })
    .where('request_id', '=', requestId)
    .execute();
}

/**
 * Withdraws her waiting request, if she has one (category_change_requests_one_pending_key).
 * True when one was withdrawn.
 */
export async function cancelPending(db: Db, userId: string, requestId?: string): Promise<boolean> {
  let query = db
    .updateTable('category_change_requests')
    .set({ status: 'cancelled' })
    .where('user_id', '=', userId)
    .where('status', '=', 'pending');
  if (requestId !== undefined) query = query.where('request_id', '=', requestId);
  const result = await query.executeTakeFirst();
  return result.numUpdatedRows > 0n;
}

/**
 * Replaces her categories with the approved set: the old links go, the new ones come. The
 * database still checks the result (ambassadors only, at most 3: user_categories_rules).
 */
export async function replaceUserCategories(
  trx: Db,
  userId: string,
  categoryIds: readonly string[],
): Promise<void> {
  await trx.deleteFrom('user_categories').where('user_id', '=', userId).execute();
  await trx
    .insertInto('user_categories')
    .values(categoryIds.map((cat_id) => ({ user_id: userId, cat_id })))
    .execute();
}
