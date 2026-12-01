import { apiRequest } from '../../lib/api';
import type { Page } from '../../lib/usePagedList';
import { getAccessToken } from '../auth/session';
import type { AdminCategoryRequest, CategoryRequest } from './types';

/** Cache key of her latest request (lib/queryCache.ts). */
export const MY_REQUEST_KEY = 'me/category-request';
/** Cache key of the admin queue. */
export const PENDING_REQUESTS_KEY = 'admin/category-requests';
export const REQUESTS_PAGE_SIZE = 20;

async function authed(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal } = {},
): Promise<unknown> {
  return apiRequest(path, { ...options, token: await getAccessToken() });
}

/* ------------------------------------------------------------------ ambassador */

/** Her latest request, waiting or decided; null if she has never asked. */
export async function fetchMyRequest(signal: AbortSignal): Promise<CategoryRequest | null> {
  const data = (await authed('/me/category-requests/latest', { signal })) as {
    request: CategoryRequest | null;
  };
  return data.request;
}

/** Asks for this complete set of categories (1 to 3); resolves to the waiting request. */
export async function requestCategories(categoryIds: string[]): Promise<CategoryRequest> {
  const data = (await authed('/me/category-requests', {
    method: 'POST',
    body: { categoryIds },
  })) as { request: CategoryRequest };
  return data.request;
}

/** Withdraws her waiting request; resolves to her latest request (the withdrawn one). */
export async function withdrawRequest(id: string): Promise<CategoryRequest | null> {
  const data = (await authed(`/me/category-requests/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    body: {},
  })) as { request: CategoryRequest | null };
  return data.request;
}

/* ----------------------------------------------------------------------- admin */

export async function fetchPendingRequests(
  cursor: string | null,
  limit: number,
  signal: AbortSignal,
): Promise<Page<AdminCategoryRequest>> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor !== null) params.set('cursor', cursor);
  const data = (await authed(`/admin/category-requests?${params}`, { signal })) as {
    requests: AdminCategoryRequest[];
    nextCursor: string | null;
  };
  return { items: data.requests, nextCursor: data.nextCursor };
}

/** Approves or rejects, with an optional note she will see; resolves to the decided request. */
export async function decideRequest(
  id: string,
  decision: 'approve' | 'reject',
  note: string | null,
): Promise<AdminCategoryRequest> {
  const data = (await authed(`/admin/category-requests/${encodeURIComponent(id)}/${decision}`, {
    method: 'POST',
    body: { note },
  })) as { request: AdminCategoryRequest };
  return data.request;
}
