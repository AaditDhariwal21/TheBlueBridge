import { useCallback, useEffect, useRef, useState } from 'react';

import { useDocumentVisible } from '../../lib/useDocumentVisible';
import { usePagedList } from '../../lib/usePagedList';
import {
  fetchNotifications,
  markNotificationsRead,
  NOTIFICATIONS_KEY,
  NOTIFICATIONS_PAGE_SIZE,
  setUnreadCount,
} from './api';
import type { NotificationItem } from './types';

const versionOf = (n: Pick<NotificationItem, 'id' | 'version'>) => `${n.id}@${n.version}`;

/**
 * The signed-in person's notifications, newest first, 20 at a time, read on view: while a view
 * using this is mounted and the tab is visible, exactly the unread ones it has loaded are
 * marked read, each at the version shown (never "mark everything", so one that arrives
 * meanwhile stays unread). `isFresh` keeps them highlighted for as long as the view is open;
 * next time they look like the rest. Used by the account page's panel and the bell's menu.
 */
export function useNotificationFeed() {
  const list = usePagedList(NOTIFICATIONS_KEY, fetchNotifications, {
    pageSize: NOTIFICATIONS_PAGE_SIZE,
  });
  const { items, update } = list;
  const visible = useDocumentVisible();
  /** Unread when shown while this view is open. */
  const [seenUnread, setSeenUnread] = useState<ReadonlySet<string>>(new Set());
  /** id@version pairs already sent, so a re-render never sends one twice. */
  const sent = useRef(new Set<string>());

  useEffect(() => {
    if (!visible) return;
    const shown = items.filter((n) => !n.read && !sent.current.has(versionOf(n)));
    if (shown.length === 0) return;
    for (const n of shown) sent.current.add(versionOf(n));
    const marked = new Set(shown.map(versionOf));
    markNotificationsRead(shown).then(
      (count) => {
        setUnreadCount(count);
        setSeenUnread((previous) => new Set([...previous, ...shown.map((n) => n.id)]));
        update((current) =>
          current.map((n) => (marked.has(versionOf(n)) ? { ...n, read: true } : n)),
        );
      },
      () => {
        // Not marked: they stay unread and are tried again when the list next changes.
        for (const key of marked) sent.current.delete(key);
      },
    );
  }, [items, visible, update]);

  const isFresh = useCallback(
    (n: NotificationItem) => !n.read || seenUnread.has(n.id),
    [seenUnread],
  );

  return { list, isFresh };
}

export type NotificationFeed = ReturnType<typeof useNotificationFeed>;
