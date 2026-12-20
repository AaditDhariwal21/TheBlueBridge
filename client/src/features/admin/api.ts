import { apiRequest } from '../../lib/api';
import type { Page } from '../../lib/usePagedList';
import { getAccessToken } from '../auth/session';
import type { Role } from '../auth/types';
import { toReferralsPage } from '../referrals/api';
import type { Referral, ReferralsDto } from '../referrals/types';
import type { Category } from '../categories/types';
import type {
  AdminAction,
  AdminCategories,
  CategoryInput,
  AdminActionEntry,
  AdminMember,
  AdminMemberSummary,
  AdminOverview,
  MemberFilters,
  PromoteInput,
} from './types';

/** Every call needs an approved admin; the API checks that on each request. */
async function adminRequest(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown; signal?: AbortSignal } = {},
): Promise<unknown> {
  return apiRequest(`/admin${path}`, { ...options, token: await getAccessToken() });
}

export const ADMIN_PAGE_SIZE = 20;

function pageParams(
  cursor: string | null,
  limit: number,
  extra: Record<string, string | null> = {},
): string {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor !== null) params.set('cursor', cursor);
  for (const [key, value] of Object.entries(extra)) if (value) params.set(key, value);
  return params.toString();
}

/** Every category with the palette, to add or edit one. */
export async function fetchAdminCategories(signal: AbortSignal): Promise<AdminCategories> {
  return (await adminRequest('/categories', { signal })) as AdminCategories;
}

/** Adds a category; the API stores the name in display form and answers with it. */
export async function createCategory(input: CategoryInput): Promise<Category> {
  const data = (await adminRequest('/categories', { method: 'POST', body: input })) as {
    category: Category;
  };
  return data.category;
}

/** Renames or recolours a category (only what is given changes). */
export async function updateCategory(
  id: string,
  input: Partial<Pick<CategoryInput, 'name' | 'color'>> & Pick<CategoryInput, 'reason'>,
): Promise<Category> {
  const data = (await adminRequest(`/categories/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: input,
  })) as { category: Category };
  return data.category;
}

export async function fetchOverview(signal: AbortSignal): Promise<AdminOverview> {
  return (await adminRequest('/overview', { signal })) as AdminOverview;
}

export async function fetchMembers(
  filters: MemberFilters,
  cursor: string | null,
  limit: number,
  signal: AbortSignal,
): Promise<Page<AdminMemberSummary, Record<Role, number>>> {
  const query = pageParams(cursor, limit, {
    q: filters.q || null,
    status: filters.status,
    role: filters.role,
  });
  const data = (await adminRequest(`/members?${query}`, { signal })) as {
    members: AdminMemberSummary[];
    nextCursor: string | null;
    counts: Record<Role, number>;
  };
  return { items: data.members, nextCursor: data.nextCursor, meta: data.counts };
}

const memberPath = (id: string) => `/members/${encodeURIComponent(id)}`;

export async function fetchMember(id: string, signal: AbortSignal): Promise<AdminMember> {
  return (await adminRequest(memberPath(id), { signal })) as AdminMember;
}

export async function fetchMemberReferrals(
  id: string,
  cursor: string | null,
  limit: number,
  signal: AbortSignal,
): Promise<Page<Referral>> {
  const data = (await adminRequest(`${memberPath(id)}/referrals?${pageParams(cursor, limit)}`, {
    signal,
  })) as ReferralsDto;
  return toReferralsPage(data);
}

/**
 * Approves a pending member or ambassador, with an optional note they'll see as a message
 * from the team; resolves to their updated record.
 */
export async function approveMember(id: string, note: string | null): Promise<AdminMember> {
  return (await adminRequest(`${memberPath(id)}/approve`, {
    method: 'POST',
    body: { note },
  })) as AdminMember;
}

/** Rejects a pending application with the required note that tells her why. */
export async function rejectMember(id: string, note: string): Promise<AdminMember> {
  return (await adminRequest(`${memberPath(id)}/reject`, {
    method: 'POST',
    body: { note },
  })) as AdminMember;
}

/**
 * Makes an approved member an ambassador, with her categories, weekly hours and an optional
 * note she'll see on her account; resolves to her updated record.
 */
export async function promoteMember(id: string, input: PromoteInput): Promise<AdminMember> {
  return (await adminRequest(`${memberPath(id)}/promote`, {
    method: 'POST',
    body: input,
  })) as AdminMember;
}

/** Makes an ambassador a member again (categories and hours cleared), with an optional note. */
export async function demoteMember(id: string, note: string | null): Promise<AdminMember> {
  return (await adminRequest(`${memberPath(id)}/demote`, {
    method: 'POST',
    body: { note },
  })) as AdminMember;
}

export async function fetchActivity(
  action: AdminAction | null,
  cursor: string | null,
  limit: number,
  signal: AbortSignal,
): Promise<Page<AdminActionEntry>> {
  const data = (await adminRequest(`/action-logs?${pageParams(cursor, limit, { action })}`, {
    signal,
  })) as { entries: AdminActionEntry[]; nextCursor: string | null };
  return { items: data.entries, nextCursor: data.nextCursor };
}
