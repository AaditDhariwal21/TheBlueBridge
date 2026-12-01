import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useToast } from '../../components/ui/toast';
import { ApiError, retryTransient } from '../../lib/api';
import { clearQueryCache, onRevalidate } from '../../lib/queryCache';
import { expectSignInSummary } from '../notifications/signInSummary';
import { fetchMe } from './api';
import {
  AuthContext,
  type AuthContextValue,
  type AuthState,
  type SignInResult,
} from './authContext';
import { chooseSessionStorage, forgetStoredSessions, hasStoredSession } from './authStorage';
import { authConfigured, getSupabase } from './supabase';
import { getAccessToken, getCurrentSession } from './session';
import type { Me } from './types';

/**
 * How long to keep retrying the profile when the API is briefly unreachable
 * (dev server restarting, a deploy, a sleeping host waking up): ~30 s in total.
 */
const PROFILE_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 15_000];

type Profile =
  | { status: 'loading'; userId: string }
  | { status: 'ready'; userId: string; me: Me }
  | { status: 'error'; userId: string };

/**
 * Session state from supabase-js, plus the API profile (GET /api/me) for the
 * signed-in user. The profile is fetched when the user changes, not on every
 * token refresh. A session whose user has no profile is signed out.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  // undefined until supabase-js reports the stored session (INITIAL_SESSION).
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [notice, setNotice] = useState<'noAccount' | undefined>(undefined);
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const toast = useToast();
  /** What to say once the next profile arrives (set by signIn and checkApproval). */
  const announce = useRef<'signedIn' | 'checked' | null>(null);
  /** The last profile status seen, to notice an approval when it happens. */
  const lastSeen = useRef<{ userId: string; status: Me['status'] } | null>(null);

  useEffect(() => {
    const loading = getSupabase();
    if (!loading) return;
    let unsubscribe: (() => void) | undefined;
    let unmounted = false;
    void loading.then((supabase) => {
      if (unmounted) return;
      // Only record the change here: supabase-js advises against awaiting its own
      // calls inside this callback.
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        // Signed out here, in another tab, or because the session ran out: leave no copy of it
        // in either storage, and forget the "Remember me" choice (authStorage.ts).
        if (event === 'SIGNED_OUT') forgetStoredSessions();
        // Another tab's sign-in or refresh is broadcast here too; a tab that holds no session
        // of its own (one that isn't remembered stays in its tab) stays signed out.
        setUserId(session && hasStoredSession() ? session.user.id : null);
      });
      unsubscribe = () => {
        data.subscription.unsubscribe();
      };
    });
    return () => {
      unmounted = true;
      unsubscribe?.();
    };
  }, []);

  // Cached API data belongs to whoever was signed in: another account (or none) starts afresh.
  const cachedFor = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (userId === undefined) return;
    if (cachedFor.current !== undefined && cachedFor.current !== userId) clearQueryCache();
    cachedFor.current = userId;
  }, [userId]);

  /** Toasts for a fresh profile: welcome after signing in, and news about the application. */
  const greet = useCallback(
    (me: Me) => {
      const firstName = me.name.split(' ')[0] ?? me.name;
      const previous = lastSeen.current;
      const reason = announce.current;
      announce.current = null;
      lastSeen.current = { userId: me.id, status: me.status };

      const decided = previous?.userId === me.id && previous.status === 'pending';
      if (decided && me.status === 'approved') {
        toast.success(`Your account is approved, ${firstName}. Welcome to The Blue Bridge!`);
      } else if (decided && me.status === 'rejected') {
        toast.info('There’s news about your application. See the message from our team.');
      } else if (reason === 'signedIn') {
        if (me.status === 'approved') toast.success(`Welcome back, ${firstName}.`);
        else if (me.status === 'pending') {
          toast.info('You’re signed in. Your account is waiting for an admin’s approval.');
        } else toast.info('You’re signed in.');
      } else if (reason === 'checked' && me.status === 'pending') {
        toast.info('Still waiting for approval. We’ll let you in as soon as an admin approves.');
      }
    },
    [toast],
  );

  useEffect(() => {
    if (typeof userId !== 'string') return;
    const stale = new AbortController(); // aborted when the user changes or on unmount

    void (async () => {
      // Follow the session this tab actually holds (it may differ from a broadcast one, or be
      // gone already): signed out, or that user, rather than waiting on a profile forever.
      const session = await getCurrentSession().catch(() => null);
      if (session?.user.id !== userId) {
        setUserId(session?.user.id ?? null);
        return;
      }
      const token = session.access_token;
      try {
        const me = await retryTransient(
          () => fetchMe(token),
          PROFILE_RETRY_DELAYS_MS,
          stale.signal,
        );
        if (stale.signal.aborted) return;
        setProfile({ status: 'ready', userId, me });
        greet(me);
      } catch (error) {
        if (stale.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) {
          // Valid Supabase login, but not a member of this site.
          setNotice('noAccount');
          await (await getSupabase())?.auth.signOut({ scope: 'local' });
          return;
        }
        setProfile({ status: 'error', userId });
      }
    })();

    return () => {
      stale.abort();
    };
  }, [userId, reloadKey, greet]);

  // A background refresh: the current profile stays on screen until the fresh one arrives;
  // a failure keeps it (the next refresh tries again).
  useEffect(() => {
    if (refreshKey === 0 || typeof userId !== 'string') return;
    const stale = new AbortController();
    void (async () => {
      const token = await getAccessToken().catch(() => null);
      if (token === null) return;
      try {
        const me = await fetchMe(token, stale.signal);
        if (stale.signal.aborted) return;
        setProfile({ status: 'ready', userId, me });
        greet(me);
      } catch {
        // Kept as it is.
      }
    })();
    return () => {
      stale.abort();
    };
  }, [refreshKey, userId, greet]);

  const signIn = useCallback(
    async (email: string, password: string, remember: boolean): Promise<SignInResult> => {
      const supabase = await getSupabase();
      if (!supabase) return { ok: false, reason: 'unavailable' };
      setNotice(undefined);
      // Before signing in, so supabase-js saves the new session in the chosen storage.
      const restoreChoice = chooseSessionStorage(remember);
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (!error) {
        announce.current = 'signedIn';
        expectSignInSummary(); // "You have N new notifications", once, for this sign-in
        return { ok: true };
      }
      restoreChoice();
      return {
        ok: false,
        reason: error.code === 'invalid_credentials' ? 'invalid' : 'unavailable',
      };
    },
    [],
  );

  const signOut = useCallback(async () => {
    const result = await (await getSupabase())?.auth.signOut();
    lastSeen.current = null;
    if (result?.error) toast.error('Signing out didn’t finish. Please try again.');
    else toast.success('You’re signed out. See you soon.');
  }, [toast]);

  const reload = useCallback(() => {
    setProfile((current) => current && { status: 'loading', userId: current.userId });
    setReloadKey((key) => key + 1);
  }, []);

  const refresh = useCallback(() => {
    setRefreshKey((key) => key + 1);
  }, []);

  const setMe = useCallback((me: Me) => {
    lastSeen.current = { userId: me.id, status: me.status };
    setProfile({ status: 'ready', userId: me.id, me });
  }, []);

  const checkApproval = useCallback(() => {
    announce.current = 'checked';
    refresh();
  }, [refresh]);

  // With the rest of the app's data (lib/queryCache.ts): when the tab comes back into view,
  // regains focus or the network returns, refresh the profile, or retry it if it failed.
  const profileStatus = profile?.status;
  useEffect(() => {
    if (typeof userId !== 'string') return;
    return onRevalidate(profileStatus === 'error' ? reload : refresh);
  }, [userId, profileStatus, reload, refresh]);

  const state = useMemo((): AuthState => {
    if (!authConfigured) return { status: 'signedOut', notice: 'notConfigured' };
    if (userId === undefined) return { status: 'loading' };
    if (userId === null) return notice ? { status: 'signedOut', notice } : { status: 'signedOut' };
    if (profile?.userId !== userId || profile.status === 'loading') return { status: 'loading' };
    if (profile.status === 'error') return { status: 'error' };
    return { status: 'signedIn', me: profile.me };
  }, [userId, profile, notice]);

  const value = useMemo<AuthContextValue>(
    () => ({ state, signIn, signOut, reload, refresh, setMe, checkApproval }),
    [state, signIn, signOut, reload, refresh, setMe, checkApproval],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
