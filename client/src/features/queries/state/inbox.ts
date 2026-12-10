import { useSearchParams } from 'react-router';

import { useBlogActor } from '../../blogs/state/viewer';
import { VIEW_PARAMS } from '../lib/paths';
import type { QueryStatus } from '../model/types';

/** The status filter in the URL: one status, both (`all`), or absent for the list's default. */
const ALL_STATUSES = 'all';

/**
 * Whether the viewer sees only her own private queries in this category's topic, for wording
 * only (the API decides what she gets): its ambassadors and admins see everyone's.
 */
export function useSeesOwnPrivateOnly(categoryId: string): boolean {
  const actor = useBlogActor();
  if (actor?.status !== 'approved' || actor.role === 'member') return true;
  return actor.role === 'ambassador' && !actor.categoryIds.includes(categoryId);
}

/** A list's status filter, kept in the URL so "back" returns to the same view. */
export function useStatusFilter(
  byDefault: QueryStatus | null,
): [QueryStatus | null, (status: QueryStatus | null) => void] {
  const [params, setParams] = useSearchParams();
  const param = params.get(VIEW_PARAMS.status);
  const status =
    param === 'answered' || param === 'unanswered'
      ? param
      : param === ALL_STATUSES
        ? null
        : byDefault;
  const setStatus = (next: QueryStatus | null) => {
    const search = new URLSearchParams(params);
    if (next === byDefault) search.delete(VIEW_PARAMS.status);
    else search.set(VIEW_PARAMS.status, next ?? ALL_STATUSES);
    setParams(search, { replace: true });
  };
  return [status, setStatus];
}
