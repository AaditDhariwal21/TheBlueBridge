import type { AdminAction, AdminActionDetails, AdminTargetType, Db } from '../../db/schema.ts';
import { encodeCursor, paginate, type Cursor } from '../../lib/cursor.ts';
import {
  insertAdminAction,
  selectAdminActions,
  selectLatestRoleChange,
  selectTargetActions,
} from './adminLog.repository.ts';

/** admin_action_logs_reason_check. */
export const ADMIN_REASON_MAX = 500;

/** Each action has one kind of target (admin_action_logs_target_type_check). */
const TARGET_TYPE: Record<AdminAction, AdminTargetType> = {
  member_approved: 'user',
  ambassador_approved: 'user',
  member_rejected: 'user',
  ambassador_rejected: 'user',
  member_promoted: 'user',
  ambassador_demoted: 'user',
  category_request_approved: 'user',
  category_request_rejected: 'user',
  query_topic_created: 'query_topic',
  query_topic_deleted: 'query_topic',
  category_created: 'category',
  category_renamed: 'category',
  category_recoloured: 'category',
  profile_edited: 'user',
};

export interface AdminActionEntry {
  adminId: string;
  /** Every admin action; profile_edited has its own writer, logProfileEdit. */
  action: Exclude<AdminAction, 'profile_edited'>;
  targetId: string;
  /** The target's name or title right now: the entry keeps it even if the target changes. */
  targetLabel: string;
  reason: string | null;
  /**
   * Role changes, category requests and categories only: what changed, or was asked
   * (admin_action_logs_details_check).
   */
  details?: AdminActionDetails;
}

/**
 * Records an admin action. Call it with the transaction that performs the action, so the
 * action and its entry commit or roll back together: an action can never happen without
 * its entry. Every new admin action plugs in here (and into ADMIN_ACTIONS and the
 * migrations' check constraints).
 */
export async function logAdminAction(trx: Db, entry: AdminActionEntry): Promise<void> {
  if (!trx.isTransaction) {
    throw new Error('logAdminAction must run inside the transaction of the action it records');
  }
  await insertAdminAction(trx, {
    ...entry,
    targetType: TARGET_TYPE[entry.action],
    details: entry.details ?? null,
  });
}

/**
 * Records that someone edited their own profile: "<name> edited their profile", nothing about
 * what changed (admin_action_logs_profile_self_check). The person is both actor and target.
 * Call it with the transaction that saves the profile.
 */
export async function logProfileEdit(trx: Db, user: { id: string; name: string }): Promise<void> {
  if (!trx.isTransaction) {
    throw new Error('logProfileEdit must run inside the transaction that saves the profile');
  }
  await insertAdminAction(trx, {
    adminId: user.id,
    action: 'profile_edited',
    targetType: TARGET_TYPE.profile_edited,
    targetId: user.id,
    targetLabel: user.name,
    reason: null,
    details: null,
  });
}

export interface AdminActionDto {
  id: string;
  action: AdminAction;
  /** Who acted: an admin, or for profile_edited the person who edited their profile. */
  admin: { id: string; name: string };
  target: { type: AdminTargetType; id: string; label: string };
  /** The admin's note or reason, when they gave one. */
  reason: string | null;
  /**
   * Role changes: the roles, the categories given or removed, and the hours. Category
   * requests: her categories before and the set asked for. Categories: the colour of a new
   * one, or the name or colour before and after. Else null.
   */
  details: AdminActionDetails | null;
  createdAt: string;
}

/** How many past decisions an applicant's record shows. */
const HISTORY_LIMIT = 50;

/**
 * Everything logged about one user, newest first: their approvals and rejections, each with
 * the admin and the note. Survives reapplying, which clears only the current note.
 */
export async function listUserHistory(db: Db, userId: string): Promise<AdminActionDto[]> {
  const rows = await selectTargetActions(db, userId, HISTORY_LIMIT);
  return rows.map(toActionDto);
}

export async function listAdminActions(
  db: Db,
  query: {
    limit: number;
    cursor?: Cursor | undefined;
    action?: AdminAction | undefined;
    adminId?: string | undefined;
  },
): Promise<{ entries: AdminActionDto[]; nextCursor: string | null }> {
  const rows = await selectAdminActions(db, query, query);
  const { items, nextCursor } = paginate(rows, query.limit, (row) =>
    encodeCursor({ createdAt: row.created_at_key, id: row.log_id }),
  );
  return { entries: items.map(toActionDto), nextCursor };
}

function toActionDto(row: Awaited<ReturnType<typeof selectTargetActions>>[number]): AdminActionDto {
  return {
    id: row.log_id,
    action: row.action,
    admin: { id: row.admin_id, name: row.admin_name },
    target: { type: row.target_type, id: row.target_id, label: row.target_label },
    reason: row.reason,
    details: row.details,
    createdAt: row.created_at.toISOString(),
  };
}

/** The note of a member's latest role change, as she sees it on her account. */
export interface RoleChangeNoteDto {
  note: string;
  createdAt: string;
}

/**
 * The note an admin left with this user's most recent promotion or demotion, for her own
 * account only: the note and its date, nothing else from the log (not the admin, not the
 * details). Null when she has had no role change, or the latest one came without a note.
 */
export async function getLatestRoleChangeNote(
  db: Db,
  userId: string,
): Promise<RoleChangeNoteDto | null> {
  const row = await selectLatestRoleChange(db, userId);
  if (!row?.reason) return null; // never empty (admin_action_logs_reason_check)
  return { note: row.reason, createdAt: row.created_at.toISOString() };
}
