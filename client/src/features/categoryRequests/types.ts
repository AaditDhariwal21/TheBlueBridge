import type { Role } from '../auth/types';
import type { Category } from '../categories/types';

/** Shapes returned by the API (server/src/features/categoryRequests). */

export type CategoryRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

/** An ambassador's request to change her categories. */
export interface CategoryRequest {
  id: string;
  status: CategoryRequestStatus;
  /** Her categories now (after an approval: the new set). */
  current: Category[];
  /** The complete set she asked for, 1 to 3. */
  requested: Category[];
  /** The admin's note, shown to her as a message from the team. */
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

/** A waiting request as the admin panel lists it. */
export interface AdminCategoryRequest extends CategoryRequest {
  requester: { id: string; name: string; occupation: string; role: Role; avatarUrl: string | null };
  reviewer: { id: string; name: string } | null;
}

/** What a request adds and removes, compared with the categories she has now. */
export function requestDiff(request: Pick<CategoryRequest, 'current' | 'requested'>): {
  added: Category[];
  removed: Category[];
  kept: Category[];
} {
  const has = (list: Category[], c: Category) => list.some((other) => other.id === c.id);
  return {
    added: request.requested.filter((c) => !has(request.current, c)),
    removed: request.current.filter((c) => !has(request.requested, c)),
    kept: request.requested.filter((c) => has(request.current, c)),
  };
}
