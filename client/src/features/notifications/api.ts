import { NOTIFICATIONS_PAGE_SIZE } from '../../../../shared/limits';
import { apiRequest } from '../../lib/api';
import { load, setQueryData } from '../../lib/queryCache';
import type { Page } from '../../lib/usePagedList';
import { getAccessToken } from '../auth/session';
import type { NotificationItem } from './types';

export { NOTIFICATIONS_PAGE_SIZE };

/**
 * Asks for notifications about Queries too. The API leaves them out for clients that don't
 * say they can show them (tabs opened before Queries shipped).
 */
const INCLUDE = 'include=queries';

/** Cache keys (lib/queryCache.ts). Cleared with everything else when the user changes. */
export const UNREAD_COUNT_KEY = 'notifications/unread-count';
export const NOTIFICATIONS_KEY = 'notifications/list';

/** The bell's number: unread notifications. */
export async function fetchUnreadCount(signal: AbortSignal): Promise<number> {
  const data = (await apiRequest(`/me/notifications/unread-count?${INCLUDE}`, {
    token: await getAccessToken(),
    signal,
  })) as { count: number };
  return data.count;
}

/** One page of the signed-in person's notifications, latest activity first. */
export async function fetchNotifications(
  cursor: string | null,
  limit: number,
  signal: AbortSignal,
): Promise<Page<NotificationItem>> {
  const params = new URLSearchParams({ limit: String(limit), include: 'queries' });
  if (cursor !== null) params.set('cursor', cursor);
  const data = (await apiRequest(`/me/notifications?${params}`, {
    token: await getAccessToken(),
    signal,
  })) as { notifications: NotificationItem[]; nextCursor: string | null };
  return { items: data.notifications, nextCursor: data.nextCursor };
}

/**
 * Marks exactly these notifications as read, each at the version that was shown (one that
 * changed since stays unread on the server). Resolves to the new unread count.
 */
export async function markNotificationsRead(
  shown: readonly Pick<NotificationItem, 'id' | 'version'>[],
): Promise<number> {
  const data = (await apiRequest(`/me/notifications/read?${INCLUDE}`, {
    method: 'POST',
    body: { notifications: shown.map(({ id, version }) => ({ id, version })) },
    token: await getAccessToken(),
  })) as { count: number };
  return data.count;
}

/** Puts a known count on the bell (e.g. what marking as read returned). */
export function setUnreadCount(count: number): void {
  setQueryData(UNREAD_COUNT_KEY, count);
}

/** Asks for the count again now, e.g. after an admin decision empties a queue. */
export function refreshUnreadCount(): void {
  void load(UNREAD_COUNT_KEY, fetchUnreadCount);
}
