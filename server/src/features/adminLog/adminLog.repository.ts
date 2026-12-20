import { sql } from 'kysely';

import type { AdminAction, AdminActionDetails, AdminTargetType, Db } from '../../db/schema.ts';
import { keysetBefore, type Cursor } from '../../lib/cursor.ts';

export async function insertAdminAction(
  db: Db,
  entry: {
    adminId: string;
    action: AdminAction;
    targetType: AdminTargetType;
    targetId: string;
    targetLabel: string;
    reason: string | null;
    details: AdminActionDetails | null;
  },
): Promise<void> {
  await db
    .insertInto('admin_action_logs')
    .values({
      admin_id: entry.adminId,
      action: entry.action,
      target_type: entry.targetType,
      target_id: entry.targetId,
      target_label: entry.targetLabel,
      reason: entry.reason,
      details: entry.details === null ? null : JSON.stringify(entry.details),
    })
    .execute();
}

/**
 * The log is append-only, so entries written before 0018 keep the names topics of Queries had
 * then (action 'query_blog_created' / 'query_blog_deleted', target type 'blog', with the topic's
 * id). They are read, and filtered, under the current names.
 */
const LEGACY_NAMES: Partial<Record<AdminAction, string>> = {
  query_topic_created: 'query_blog_created',
  query_topic_deleted: 'query_blog_deleted',
};
const currentAction = sql<AdminAction>`case l.action
  when 'query_blog_created' then 'query_topic_created'
  when 'query_blog_deleted' then 'query_topic_deleted'
  else l.action end`;
const currentTargetType = sql<AdminTargetType>`case l.target_type
  when 'blog' then 'query_topic' else l.target_type end`;

function entries(db: Db) {
  return db
    .selectFrom('admin_action_logs as l')
    .innerJoin('users as admin', 'admin.user_id', 'l.admin_id')
    .select([
      'l.log_id',
      currentAction.as('action'),
      currentTargetType.as('target_type'),
      'l.target_id',
      'l.target_label',
      'l.reason',
      'l.details',
      'l.created_at',
      sql<string>`l.created_at::text`.as('created_at_key'),
      'admin.user_id as admin_id',
      'admin.name as admin_name',
    ]);
}

/**
 * Newest first, optionally for one action and/or one admin (admin_action_logs_recent_idx,
 * _admin_idx, _action_idx). Fetches limit + 1.
 */
export function selectAdminActions(
  db: Db,
  filter: { action?: AdminAction | undefined; adminId?: string | undefined },
  page: { limit: number; cursor?: Cursor | undefined },
) {
  let query = entries(db);
  const { action } = filter;
  if (action !== undefined) {
    const legacy = LEGACY_NAMES[action];
    // A single name keeps the ordered scan of _action_idx; the two topic actions also match
    // their old name, a small set sorted after the lookup.
    query =
      legacy === undefined
        ? query.where('l.action', '=', action)
        : query.where(sql<boolean>`l.action in (${action}, ${legacy})`);
  }
  if (filter.adminId !== undefined) query = query.where('l.admin_id', '=', filter.adminId);
  if (page.cursor !== undefined) {
    query = query.where(keysetBefore('l.created_at', 'l.log_id', page.cursor));
  }
  return query
    .orderBy('l.created_at', 'desc')
    .orderBy('l.log_id', 'desc')
    .limit(page.limit + 1)
    .execute();
}

/**
 * Entries about one target, newest first (admin_action_logs_target_idx): the decisions and
 * changes admins made. A person's own profile edits are left out (the log lists them).
 */
export function selectTargetActions(db: Db, targetId: string, limit: number) {
  return entries(db)
    .where('l.target_id', '=', targetId)
    .where('l.action', '<>', 'profile_edited')
    .orderBy('l.created_at', 'desc')
    .orderBy('l.log_id', 'desc')
    .limit(limit)
    .execute();
}

/**
 * The latest role change (promotion or demotion) of one user: just its note and time
 * (admin_action_logs_target_idx: her entries newest first, filtered by action).
 */
export function selectLatestRoleChange(db: Db, userId: string) {
  return db
    .selectFrom('admin_action_logs')
    .select(['reason', 'created_at'])
    .where('target_id', '=', userId)
    .where('action', 'in', ['member_promoted', 'ambassador_demoted'])
    .orderBy('created_at', 'desc')
    .orderBy('log_id', 'desc')
    .limit(1)
    .executeTakeFirst();
}
