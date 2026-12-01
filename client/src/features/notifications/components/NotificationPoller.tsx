import { useEffect } from 'react';
import { useNavigate } from 'react-router';

import { useToast } from '../../../components/ui/toast';
import { useQuery } from '../../../lib/useQuery';
import { useAuth } from '../../auth/authContext';
import { accountSectionPath } from '../../auth/paths';
import { fetchUnreadCount, refreshUnreadCount, UNREAD_COUNT_KEY } from '../api';
import { unreadSummary } from '../describe';
import { takeSignInSummary } from '../signInSummary';

/** About every 45 s, spread ±5 s so open tabs don't all ask at the same moment. */
const POLL_MS = 45_000;
const JITTER_MS = 5_000;

const nextDelay = () => POLL_MS - JITTER_MS + Math.random() * 2 * JITTER_MS;

/**
 * Keeps the unread count fresh while someone is signed in: mounted once (RootLayout), it owns
 * the count's loader (the bell only reads it). Loaded on sign-in, again about every 45 s while
 * the tab is visible (paused while hidden), and at once when the tab comes back or regains
 * focus (lib/queryCache.ts). Polling through the API, never Supabase Realtime: every read goes
 * through the server's permission checks.
 */
export function NotificationPoller() {
  const { state } = useAuth();
  if (state.status !== 'signedIn') return null;
  // A new person signing in starts a new poller (and the cache was cleared for them).
  return <Poller key={state.me.id} />;
}

function Poller() {
  const unread = useQuery(UNREAD_COUNT_KEY, fetchUnreadCount);
  const toast = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    let timer = 0;
    const stop = () => {
      window.clearTimeout(timer);
    };
    const start = () => {
      stop();
      const tick = () => {
        refreshUnreadCount();
        timer = window.setTimeout(tick, nextDelay());
      };
      timer = window.setTimeout(tick, nextDelay());
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') start();
      else stop();
    };
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Once per sign-in: say how many are waiting, with a way to see them.
  const count = unread.data;
  useEffect(() => {
    if (count === undefined || !takeSignInSummary() || count === 0) return;
    toast.info(unreadSummary(count), {
      action: {
        label: 'View notifications',
        onClick: () => {
          void navigate(accountSectionPath('notifications'));
        },
      },
    });
  }, [count, toast, navigate]);

  return null;
}
