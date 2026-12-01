import type { Logger } from 'pino';
import { z } from 'zod';

import type { Db, UserRole, UserStatus } from '../../db/schema.ts';
import type { AvatarUrl } from '../../lib/avatarStorage.ts';
import { paginate, type Cursor } from '../../lib/cursor.ts';
import { AppError, validationError, type FieldErrors } from '../../lib/errors.ts';
import type { Viewer } from '../../middleware/authenticate.ts';
import {
  canDemoteToMember,
  canPromoteToAmbassador,
  canReviewApplication,
  canUseAdminPanel,
} from '../../policies/permissions.ts';
import {
  listUserHistory,
  logAdminAction,
  type AdminActionDto,
} from '../adminLog/adminLog.service.ts';
import { listCategories, type Category } from '../categories/categories.service.ts';
import {
  closePendingRequestOf,
  countWaitingRequests,
} from '../categoryRequests/categoryRequests.service.ts';
import { notify } from '../notifications/notifications.service.ts';
import { findWeeklyHours } from '../profileOptions/profileOptions.service.ts';
import { listReferrals, type ReferralsDto } from '../referrals/referrals.service.ts';
import { getApplicationDetails, type ApplicationDetailsDto } from '../users/users.service.ts';
import {
  countMembers,
  countPendingByRole,
  findApprovedProfile,
  findMemberForAdmin,
  lockApplicant,
  makeAmbassador,
  makeMember,
  markReviewed,
  selectCategoriesOf,
  selectMembers,
  selectWeeklyHoursOf,
  type MemberFilter,
} from './members.repository.ts';
import { directoryCursor, type DirectoryCursor, type PromoteInput } from './members.schemas.ts';

/* ------------------------------------------------------------------ serializer */

/** A member's profile as other people see it. */
export interface PublicProfileDto extends ApplicationDetailsDto {
  id: string;
  name: string;
  occupation: string;
  role: UserRole;
  avatarUrl: string | null;
  /** An ambassador's 1 to 3 categories; empty for everyone else. */
  categories: Category[];
  phoneNumber: string;
  /** From Supabase Auth; null only if the Auth user has no email. */
  email: string | null;
  joinedAt: string;
}

interface ProfileRow {
  user_id: string;
  name: string;
  occupation: string;
  role: UserRole;
  avatar_key: string | null;
  phone_number: string;
  email: string | null;
  categories: Category[];
  created_at: Date;
}

/**
 * THE serializer for one person's profile shown to someone else. Every endpoint that
 * returns profile data goes through it (or takes a subset of its output), so privacy
 * rules, such as hiding phone or email, change here and nowhere else.
 * For now it returns every profile field, application answers included. The review note is
 * not profile data: only the person herself and admins see it.
 */
export function toPublicProfile(
  row: ProfileRow,
  details: ApplicationDetailsDto,
  avatarUrl: AvatarUrl,
): PublicProfileDto {
  return {
    ...details,
    id: row.user_id,
    name: row.name,
    occupation: row.occupation,
    role: row.role,
    avatarUrl: avatarUrl(row.avatar_key),
    categories: row.categories,
    phoneNumber: row.phone_number,
    email: row.email,
    joinedAt: row.created_at.toISOString(),
  };
}

/** A list row: the fields a row needs, a strict subset of the public profile. */
export type MemberSummaryDto = Pick<
  PublicProfileDto,
  'id' | 'name' | 'occupation' | 'role' | 'avatarUrl'
>;

function toMemberSummary(
  row: {
    user_id: string;
    name: string;
    occupation: string;
    role: UserRole;
    avatar_key: string | null;
  },
  avatarUrl: AvatarUrl,
): MemberSummaryDto {
  return {
    id: row.user_id,
    name: row.name,
    occupation: row.occupation,
    role: row.role,
    avatarUrl: avatarUrl(row.avatar_key),
  };
}

const userId = z.uuid();

/* --------------------------------------------------------------- directory */

export interface DirectoryDto {
  members: MemberSummaryDto[];
  nextCursor: string | null;
  /** How many match in each role, across all pages. */
  counts: Record<UserRole, number>;
}

/** One page of members in directory order, with the counts per role for the same filter. */
async function pageOfMembers(
  db: Db,
  filter: MemberFilter,
  page: { limit: number; cursor?: DirectoryCursor | undefined },
) {
  const [rows, groups] = await Promise.all([
    selectMembers(db, filter, page),
    countMembers(db, filter),
  ]);
  const { items, nextCursor } = paginate(rows, page.limit, (row) =>
    directoryCursor.encode({ k: row.role_rank, n: row.name_key, id: row.user_id }),
  );
  const counts: Record<UserRole, number> = { admin: 0, ambassador: 0, member: 0 };
  for (const { role, count } of groups) counts[role] = count;
  return { items, nextCursor, counts };
}

/**
 * Approved members, admins first, then ambassadors, then members, each by name. Optionally
 * searched (name or occupation) and limited to some roles; the order stays the same.
 */
export async function listDirectory(
  db: Db,
  avatarUrl: AvatarUrl,
  query: {
    limit: number;
    cursor?: DirectoryCursor | undefined;
    q?: string | undefined;
    roles?: UserRole[] | undefined;
  },
): Promise<DirectoryDto> {
  const { items, nextCursor, counts } = await pageOfMembers(
    db,
    { status: 'approved', q: query.q, roles: query.roles },
    query,
  );
  return { members: items.map((row) => toMemberSummary(row, avatarUrl)), nextCursor, counts };
}

/** How many approved people the community has (admins, ambassadors and members). Public. */
export async function getCommunitySize(db: Db): Promise<number> {
  const groups = await countMembers(db, { status: 'approved' });
  return groups.reduce((total, group) => total + group.count, 0);
}

/** An approved member's full profile. Unknown, unapproved and malformed ids all get one 404. */
export async function getMemberProfile(
  db: Db,
  avatarUrl: AvatarUrl,
  id: string,
): Promise<PublicProfileDto> {
  const [row, details] = userId.safeParse(id).success
    ? await Promise.all([findApprovedProfile(db, id), getApplicationDetails(db, id)])
    : [];
  if (!row || !details) {
    throw new AppError('NOT_FOUND', 'This member doesn’t exist or isn’t active.');
  }
  return toPublicProfile(row, details, avatarUrl);
}

/* ------------------------------------------------------------------- admin */

export interface AdminMemberSummaryDto extends MemberSummaryDto {
  status: UserStatus;
}

export interface AdminMemberDto {
  member: PublicProfileDto & {
    status: UserStatus;
    reviewedAt: string | null;
    /** The latest review's note, as the member sees it. */
    reviewNote: string | null;
  };
  /** Every logged decision about them (approvals, rejections), newest first, with notes. */
  history: AdminActionDto[];
  /** Whose referral code they joined with; null for the root admin. */
  referredBy: { id: string; name: string; role: UserRole } | null;
  /** The people who joined with their code: the first page and the totals. */
  referrals: ReferralsDto;
}

const REFERRALS_FIRST_PAGE = 10;

/** Everyone, in directory order, optionally filtered by status, role and search. */
export async function listMembersForAdmin(
  db: Db,
  avatarUrl: AvatarUrl,
  query: {
    limit: number;
    cursor?: DirectoryCursor | undefined;
    q?: string | undefined;
    status?: UserStatus | undefined;
    role?: UserRole | undefined;
  },
): Promise<{
  members: AdminMemberSummaryDto[];
  nextCursor: string | null;
  counts: Record<UserRole, number>;
}> {
  const filter = {
    status: query.status,
    q: query.q,
    roles: query.role === undefined ? undefined : [query.role],
  };
  const { items, nextCursor, counts } = await pageOfMembers(db, filter, query);
  return {
    members: items.map((row) => ({ ...toMemberSummary(row, avatarUrl), status: row.status })),
    nextCursor,
    counts,
  };
}

export async function getMemberForAdmin(
  db: Db,
  avatarUrl: AvatarUrl,
  id: string,
): Promise<AdminMemberDto> {
  if (!userId.safeParse(id).success) throw new AppError('NOT_FOUND', 'This member doesn’t exist.');
  const [row, details, history] = await Promise.all([
    findMemberForAdmin(db, id),
    getApplicationDetails(db, id),
    listUserHistory(db, id),
  ]);
  if (!row || !details) throw new AppError('NOT_FOUND', 'This member doesn’t exist.');
  return {
    member: {
      ...toPublicProfile(row, details, avatarUrl),
      status: row.status,
      reviewedAt: row.reviewed_at?.toISOString() ?? null,
      reviewNote: row.review_note,
    },
    history,
    referredBy:
      row.referrer_id === null || row.referrer_name === null || row.referrer_role === null
        ? null
        : { id: row.referrer_id, name: row.referrer_name, role: row.referrer_role },
    referrals: await listReferrals(db, avatarUrl, row.user_id, { limit: REFERRALS_FIRST_PAGE }),
  };
}

/** Everyone who joined with this member's code, page by page. */
export async function listMemberReferrals(
  db: Db,
  avatarUrl: AvatarUrl,
  id: string,
  page: { limit: number; cursor?: Cursor | undefined },
): Promise<ReferralsDto> {
  if (!userId.safeParse(id).success) throw new AppError('NOT_FOUND', 'This member doesn’t exist.');
  return listReferrals(db, avatarUrl, id, page);
}

/** What an admin action needs: the database, photo URLs, and the request's logger. */
export interface AdminActionDeps {
  db: Db;
  avatarUrl: AvatarUrl;
  log: Logger;
}

/**
 * Approves a pending member or ambassador, with an optional note for them. The role stays
 * what they applied for.
 */
export function approveMember(
  deps: AdminActionDeps,
  viewer: Viewer,
  id: string,
  note: string | null,
): Promise<AdminMemberDto> {
  return reviewApplication(deps, viewer, id, { status: 'approved', note });
}

/**
 * Rejects a pending application with a note that tells the applicant why. She can still sign
 * in, read the note and reapply (POST /me/reapply).
 */
export function rejectMember(
  deps: AdminActionDeps,
  viewer: Viewer,
  id: string,
  note: string,
): Promise<AdminMemberDto> {
  return reviewApplication(deps, viewer, id, { status: 'rejected', note });
}

/**
 * The decision and its log entry (with the note) are one transaction, with the applicant's
 * row locked first, so two admins deciding at once are serialised and the second sees the
 * first's result. She is notified once it has committed.
 */
async function reviewApplication(
  deps: AdminActionDeps,
  viewer: Viewer,
  id: string,
  decision: { status: 'approved' | 'rejected'; note: string | null },
): Promise<AdminMemberDto> {
  const { db } = deps;
  if (!canUseAdminPanel(viewer)) {
    throw new AppError('FORBIDDEN', 'Only admins can review applications.');
  }
  if (!userId.safeParse(id).success) throw new AppError('NOT_FOUND', 'This member doesn’t exist.');
  await db.transaction().execute(async (trx) => {
    const applicant = await lockApplicant(trx, id);
    if (!applicant) throw new AppError('NOT_FOUND', 'This member doesn’t exist.');
    if (!canReviewApplication(viewer, applicant)) {
      throw new AppError('CONFLICT', 'This account isn’t waiting for a decision.');
    }
    await markReviewed(trx, id, { ...decision, reviewerId: viewer.id });
    await logAdminAction(trx, {
      adminId: viewer.id,
      action: REVIEW_ACTIONS[decision.status][applicant.role === 'ambassador' ? 1 : 0],
      targetId: id,
      targetLabel: applicant.name,
      reason: decision.note,
    });
  });
  await notify(deps, {
    kind: 'application_reviewed',
    actorId: viewer.id,
    userId: id,
    approved: decision.status === 'approved',
  });
  return getMemberForAdmin(db, deps.avatarUrl, id);
}

/** What the log calls each decision: [for a member, for an ambassador]. */
const REVIEW_ACTIONS = {
  approved: ['member_approved', 'ambassador_approved'],
  rejected: ['member_rejected', 'ambassador_rejected'],
} as const;

/**
 * Promotes an approved member to ambassador, with the categories she will look after (1 to 3)
 * and the hours a week she offers, agreed with her beforehand. The optional note is shown on
 * her account and kept in the log. The role, categories, hours and log entry are one
 * transaction, with her row locked first and her role checked again under the lock, so a
 * double submit or two admins at once cannot promote twice: the second gets CONFLICT.
 */
export async function promoteMember(
  deps: AdminActionDeps,
  viewer: Viewer,
  id: string,
  input: PromoteInput,
): Promise<AdminMemberDto> {
  const { db } = deps;
  if (!canUseAdminPanel(viewer)) throw new AppError('FORBIDDEN', 'Only admins can change roles.');
  if (!userId.safeParse(id).success) throw new AppError('NOT_FOUND', 'This member doesn’t exist.');

  const [categories, hours] = await Promise.all([
    listCategories(db),
    findWeeklyHours(db, input.weeklyHours),
  ]);
  const chosen = categories.filter((category) => input.categoryIds.includes(category.id));
  const fields: FieldErrors = {};
  if (chosen.length !== input.categoryIds.length) {
    fields.categoryIds = 'Choose categories from the list.';
  }
  if (!hours) fields.weeklyHours = 'Choose from the list.';
  if (!hours || Object.keys(fields).length > 0) throw validationError(fields);

  await db.transaction().execute(async (trx) => {
    const target = await lockApplicant(trx, id);
    if (!target) throw new AppError('NOT_FOUND', 'This member doesn’t exist.');
    if (!canPromoteToAmbassador(viewer, { id: target.user_id, ...target })) {
      throw roleChangeRefusal(viewer, target, 'member');
    }
    await makeAmbassador(trx, id, {
      categoryIds: chosen.map((category) => category.id),
      weeklyHoursId: hours.id,
    });
    await logAdminAction(trx, {
      adminId: viewer.id,
      action: 'member_promoted',
      targetId: id,
      targetLabel: target.name,
      reason: input.note,
      details: {
        fromRole: 'member',
        toRole: 'ambassador',
        categories: chosen.map((category) => ({ id: category.id, name: category.name })),
        weeklyHours: { code: hours.code, label: hours.label },
      },
    });
  });
  await notify(deps, {
    kind: 'role_changed',
    actorId: viewer.id,
    userId: id,
    toRole: 'ambassador',
  });
  return getMemberForAdmin(db, deps.avatarUrl, id);
}

/**
 * Demotes an approved ambassador to member: her category links are deleted and her hours
 * cleared, so she is a plain member; her blogs, comments and answers stay. A category change
 * request she had waiting is closed (cancelled). The log entry keeps what she had. One
 * transaction, locked and re-checked like promoteMember.
 */
export async function demoteAmbassador(
  deps: AdminActionDeps,
  viewer: Viewer,
  id: string,
  note: string | null,
): Promise<AdminMemberDto> {
  const { db } = deps;
  if (!canUseAdminPanel(viewer)) throw new AppError('FORBIDDEN', 'Only admins can change roles.');
  if (!userId.safeParse(id).success) throw new AppError('NOT_FOUND', 'This member doesn’t exist.');

  await db.transaction().execute(async (trx) => {
    const target = await lockApplicant(trx, id);
    if (!target) throw new AppError('NOT_FOUND', 'This member doesn’t exist.');
    if (!canDemoteToMember(viewer, { id: target.user_id, ...target })) {
      throw roleChangeRefusal(viewer, target, 'ambassador');
    }
    const categories = await selectCategoriesOf(trx, id);
    const hours = await selectWeeklyHoursOf(trx, id);
    await closePendingRequestOf(trx, id);
    await makeMember(trx, id);
    await logAdminAction(trx, {
      adminId: viewer.id,
      action: 'ambassador_demoted',
      targetId: id,
      targetLabel: target.name,
      reason: note,
      details: { fromRole: 'ambassador', toRole: 'member', categories, weeklyHours: hours ?? null },
    });
  });
  await notify(deps, { kind: 'role_changed', actorId: viewer.id, userId: id, toRole: 'member' });
  return getMemberForAdmin(db, deps.avatarUrl, id);
}

/** Why a role change was refused, for a target read under the lock. */
function roleChangeRefusal(
  viewer: Viewer,
  target: { user_id: string; role: UserRole; status: UserStatus },
  expected: 'member' | 'ambassador',
): AppError {
  if (target.user_id === viewer.id) {
    return new AppError('FORBIDDEN', 'You can’t change your own role.');
  }
  if (target.role === 'admin') {
    return new AppError('FORBIDDEN', 'An admin’s role can’t be changed here.');
  }
  if (target.status !== 'approved') {
    return new AppError('CONFLICT', 'Only approved accounts can be promoted or demoted.');
  }
  const was = expected === 'member' ? 'a member' : 'an ambassador';
  return new AppError(
    'CONFLICT',
    `They aren’t ${was} any more: their role may have just been changed. Reload to see it.`,
  );
}

export interface AdminOverviewDto {
  /** Applications waiting, by the role applied for. */
  pending: { total: number; members: number; ambassadors: number };
  /** Ambassadors' category change requests waiting. */
  categoryRequests: { pending: number };
}

/** For the admin overview: what waits for a decision. */
export async function getAdminOverview(db: Db): Promise<AdminOverviewDto> {
  const [groups, waitingRequests] = await Promise.all([
    countPendingByRole(db),
    countWaitingRequests(db),
  ]);
  const pending = { total: 0, members: 0, ambassadors: 0 };
  for (const { role, count } of groups) {
    pending.total += count;
    if (role === 'member') pending.members += count;
    if (role === 'ambassador') pending.ambassadors += count;
  }
  return { pending, categoryRequests: { pending: waitingRequests } };
}
