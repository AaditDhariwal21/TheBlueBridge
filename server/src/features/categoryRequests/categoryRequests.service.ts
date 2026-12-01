import type { Logger } from 'pino';
import { z } from 'zod';

import type { CategoryRequestStatus, Db, UserRole } from '../../db/schema.ts';
import type { AvatarUrl } from '../../lib/avatarStorage.ts';
import { encodeCursor, paginate, type Cursor } from '../../lib/cursor.ts';
import { AppError, validationError } from '../../lib/errors.ts';
import type { Viewer } from '../../middleware/authenticate.ts';
import {
  canRequestCategoryChange,
  canReviewCategoryRequest,
  canUseAdminPanel,
} from '../../policies/permissions.ts';
import { logAdminAction } from '../adminLog/adminLog.service.ts';
import { listCategories, type Category } from '../categories/categories.service.ts';
import { notify } from '../notifications/notifications.service.ts';
import {
  cancelPending,
  countPendingRequests,
  insertRequest,
  lockRequest,
  lockRequester,
  markDecided,
  replaceUserCategories,
  selectLatestRequest,
  selectPendingRequests,
  selectRequest,
  selectRequestOwner,
  selectRequestedIds,
  selectUserCategories,
} from './categoryRequests.repository.ts';

/**
 * An ambassador's request to change the categories she looks after. She keeps her current
 * categories and powers until an admin approves; approval replaces them with the requested
 * set in the same transaction as the decision and its log entry.
 */
export interface CategoryRequestDto {
  id: string;
  status: CategoryRequestStatus;
  /** Her categories now (before approval: what she has; after: the new set). */
  current: Category[];
  /** The complete set she asked for, 1 to 3. */
  requested: Category[];
  /** The admin's note, shown to her like an application's review note. */
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

/** A request as the admin panel shows it: who asked, and who decided. */
export interface AdminCategoryRequestDto extends CategoryRequestDto {
  requester: {
    id: string;
    name: string;
    occupation: string;
    role: UserRole;
    avatarUrl: string | null;
  };
  reviewer: { id: string; name: string } | null;
}

const requestId = z.uuid();

const notFound = () => new AppError('NOT_FOUND', 'This request doesn’t exist.');

/* ------------------------------------------------------------------ her side */

/** Her latest request, waiting or decided; null when she has never asked. */
export async function getMyLatestRequest(
  db: Db,
  viewer: Viewer,
): Promise<CategoryRequestDto | null> {
  const row = await selectLatestRequest(db, viewer.id);
  return row ? toRequestDto(row) : null;
}

/**
 * Asks for a new set of categories (1 to 3, different from hers now). One waiting request at a
 * time: the database refuses a second (category_change_requests_one_pending_key). Her row is
 * locked first and her role checked again under the lock, so a demotion at the same moment
 * either comes first (and she is refused) or closes this request.
 */
export async function requestCategoryChange(
  deps: { db: Db; log: Logger },
  viewer: Viewer,
  categoryIds: readonly string[],
): Promise<CategoryRequestDto> {
  const { db } = deps;
  if (!canRequestCategoryChange(viewer)) {
    throw new AppError('FORBIDDEN', 'Only ambassadors can ask to change their categories.');
  }
  const known = new Set((await listCategories(db)).map((category) => category.id));
  if (!categoryIds.every((id) => known.has(id))) {
    throw validationError({ categoryIds: 'Choose categories from the list.' });
  }

  try {
    await db.transaction().execute(async (trx) => {
      const owner = await lockRequester(trx, viewer.id);
      if (!owner || !canRequestCategoryChange({ id: owner.user_id, ...owner })) {
        throw new AppError('CONFLICT', 'Only ambassadors can ask to change their categories.');
      }
      const current = await selectUserCategories(trx, viewer.id);
      if (
        sameSet(
          current.map((category) => category.id),
          categoryIds,
        )
      ) {
        throw validationError({
          categoryIds: 'That’s the set you have now. Add or remove at least one category.',
        });
      }
      await insertRequest(trx, { userId: viewer.id, categoryIds });
    });
  } catch (error) {
    if (hasConstraint(error, 'category_change_requests_one_pending_key')) {
      throw new AppError('CONFLICT', 'You already have a request waiting for an admin.');
    }
    throw error;
  }

  await notify(deps, { kind: 'category_request_opened', actorId: viewer.id });
  const latest = await getMyLatestRequest(db, viewer);
  if (!latest) throw new Error('Inserted category request not found');
  return latest;
}

/** Withdraws her waiting request. Anything already decided (or not hers) stays as it is. */
export async function cancelMyRequest(
  db: Db,
  viewer: Viewer,
  id: string,
): Promise<CategoryRequestDto | null> {
  if (!requestId.safeParse(id).success) throw notFound();
  if (!(await cancelPending(db, viewer.id, id))) {
    throw new AppError('CONFLICT', 'This request isn’t waiting any more. Reload to see it.');
  }
  return getMyLatestRequest(db, viewer);
}

/**
 * Called by a demotion, inside its transaction (her row already locked): a waiting request
 * means nothing once she is no longer an ambassador, so it is closed as cancelled.
 */
export async function closePendingRequestOf(trx: Db, userId: string): Promise<void> {
  await cancelPending(trx, userId);
}

/* ----------------------------------------------------------------- admin side */

/** The waiting requests, newest first, each with her current and requested categories. */
export async function listPendingRequests(
  db: Db,
  avatarUrl: AvatarUrl,
  page: { limit: number; cursor?: Cursor | undefined },
): Promise<{ requests: AdminCategoryRequestDto[]; nextCursor: string | null }> {
  const rows = await selectPendingRequests(db, page);
  const { items, nextCursor } = paginate(rows, page.limit, (row) =>
    encodeCursor({ createdAt: row.created_at_key, id: row.request_id }),
  );
  return { requests: items.map((row) => toAdminRequestDto(row, avatarUrl)), nextCursor };
}

/** For the admin overview. */
export function countWaitingRequests(db: Db): Promise<number> {
  return countPendingRequests(db);
}

interface Decision {
  status: 'approved' | 'rejected';
  note: string | null;
}

/** Approves: her categories become the requested set. Optional note for her. */
export function approveRequest(
  deps: { db: Db; avatarUrl: AvatarUrl; log: Logger },
  viewer: Viewer,
  id: string,
  note: string | null,
): Promise<AdminCategoryRequestDto> {
  return decide(deps, viewer, id, { status: 'approved', note });
}

/** Rejects: her categories stay as they are. Optional note for her. */
export function rejectRequest(
  deps: { db: Db; avatarUrl: AvatarUrl; log: Logger },
  viewer: Viewer,
  id: string,
  note: string | null,
): Promise<AdminCategoryRequestDto> {
  return decide(deps, viewer, id, { status: 'rejected', note });
}

/**
 * The decision, the category change (on approval) and the log entry are one transaction.
 * Locks: her row, then the request's, the same order as every other writer, so two admins
 * deciding at once are serialised and the second sees the first's result.
 * Idempotent: repeating the decision already made changes nothing and answers with the
 * request as it is (a double click, a retried request). The opposite decision, or deciding a
 * withdrawn request, is a conflict.
 */
async function decide(
  deps: { db: Db; avatarUrl: AvatarUrl; log: Logger },
  viewer: Viewer,
  id: string,
  decision: Decision,
): Promise<AdminCategoryRequestDto> {
  const { db } = deps;
  if (!canUseAdminPanel(viewer)) {
    throw new AppError('FORBIDDEN', 'Only admins can decide category requests.');
  }
  if (!requestId.safeParse(id).success) throw notFound();
  const owner = await selectRequestOwner(db, id);
  if (!owner) throw notFound();
  const categories = await listCategories(db);
  const named = (ids: readonly string[]) =>
    categories
      .filter((category) => ids.includes(category.id))
      .map(({ id, name }) => ({ id, name }));

  const decided = await db.transaction().execute(async (trx) => {
    const user = await lockRequester(trx, owner.user_id);
    const request = await lockRequest(trx, id);
    if (!user || !request) throw notFound();
    if (request.status === decision.status) return false; // already done: nothing to repeat
    if (!canReviewCategoryRequest(viewer, request)) {
      throw new AppError(
        'CONFLICT',
        request.status === 'cancelled'
          ? 'This request was withdrawn.'
          : 'This request was already decided. Reload to see it.',
      );
    }

    const before = await selectUserCategories(trx, user.user_id);
    const requestedIds = await selectRequestedIds(trx, id);
    if (decision.status === 'approved') {
      if (user.role !== 'ambassador' || user.status !== 'approved') {
        throw new AppError(
          'CONFLICT',
          'They aren’t an ambassador any more, so their categories can’t change.',
        );
      }
      await replaceUserCategories(trx, user.user_id, requestedIds);
    }
    await markDecided(trx, id, { ...decision, reviewerId: viewer.id });
    await logAdminAction(trx, {
      adminId: viewer.id,
      action:
        decision.status === 'approved' ? 'category_request_approved' : 'category_request_rejected',
      targetId: user.user_id,
      targetLabel: user.name,
      reason: decision.note,
      details: {
        requestId: id,
        from: before.map((category) => ({ id: category.id, name: category.name })),
        to: named(requestedIds),
      },
    });
    return true;
  });

  if (decided) {
    await notify(deps, {
      kind: 'category_request_decided',
      actorId: viewer.id,
      userId: owner.user_id,
      requestId: id,
      approved: decision.status === 'approved',
    });
  }
  const row = await selectRequest(db, id);
  if (!row) throw notFound();
  return toAdminRequestDto(row, deps.avatarUrl);
}

/* ------------------------------------------------------------------ mapping */

type Row = NonNullable<Awaited<ReturnType<typeof selectRequest>>>;

function toRequestDto(row: Row): CategoryRequestDto {
  return {
    id: row.request_id,
    status: row.status,
    current: row.current,
    requested: row.requested,
    reviewNote: row.review_note,
    reviewedAt: row.reviewed_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
  };
}

function toAdminRequestDto(row: Row, avatarUrl: AvatarUrl): AdminCategoryRequestDto {
  return {
    ...toRequestDto(row),
    requester: {
      id: row.user_id,
      name: row.user_name,
      occupation: row.user_occupation,
      role: row.user_role,
      avatarUrl: avatarUrl(row.user_avatar_key),
    },
    reviewer:
      row.reviewer_id === null || row.reviewer_name === null
        ? null
        : { id: row.reviewer_id, name: row.reviewer_name },
  };
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

function hasConstraint(error: unknown, constraint: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'constraint' in error &&
    error.constraint === constraint
  );
}
