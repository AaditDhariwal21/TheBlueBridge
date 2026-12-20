import { useQuery } from '../../lib/useQuery';
import { fetchOverview } from './api';
import type { AdminBadge } from './paths';

/** What waits for a decision, for the badges (one cached request for the hub and sidebar). */
export function useAdminCounts() {
  const overview = useQuery('admin/overview', fetchOverview);
  const counts: Partial<Record<AdminBadge, number>> = overview.data
    ? {
        applications: overview.data.pending.total,
        categoryRequests: overview.data.categoryRequests.pending,
      }
    : {};
  return { counts, status: overview.status, retry: overview.retry };
}
