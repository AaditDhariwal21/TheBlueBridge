/**
 * Where supabase-js keeps the session, following the "Remember me" choice made at sign-in:
 *
 * - remembered: localStorage, so the session survives closing the browser;
 * - not remembered: sessionStorage, so it ends with the browser session. sessionStorage
 *   belongs to one tab, so such a session doesn't carry into a new tab (that tab is simply
 *   signed out).
 *
 * The choice itself is a small flag in localStorage, so it holds across reloads and token
 * refreshes. No flag means "remembered": sessions saved before this option existed are in
 * localStorage and stay signed in.
 *
 * Every storage call is guarded. With storage blocked (private mode, site data disabled) the
 * session is kept in memory for this page, as supabase-js does on its own, instead of failing.
 */

/** Present only for a session that is not remembered. */
const REMEMBER_FLAG = 'tbb-auth-remember';
const NOT_REMEMBERED = 'no';

type Area = 'local' | 'session';

const memory = new Map<string, string>();

function storageOf(area: Area): Storage | null {
  try {
    return area === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null; // some browsers throw on mere access when storage is blocked
  }
}

function chosenArea(): Area {
  try {
    return storageOf('local')?.getItem(REMEMBER_FLAG) === NOT_REMEMBERED ? 'session' : 'local';
  } catch {
    return 'local';
  }
}

/** supabase-js's own keys: sb-<project>-auth-token and its -code-verifier and -user companions. */
function isAuthKey(key: string): boolean {
  return /^sb-.+-auth-token/.test(key);
}

/** The session itself (sb-<project>-auth-token). */
function isSessionKey(key: string | null): boolean {
  return key !== null && /^sb-.+-auth-token$/.test(key);
}

function clearSessionsIn(area: Area): void {
  try {
    const storage = storageOf(area);
    if (!storage) return;
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(
      (key): key is string => key !== null && isAuthKey(key),
    );
    for (const key of keys) storage.removeItem(key);
  } catch {
    // Nothing to clear where storage can't be read.
  }
}

/** The storage adapter given to supabase-js (auth.storage). */
export const authStorage = {
  getItem(key: string): string | null {
    try {
      const value = storageOf(chosenArea())?.getItem(key);
      if (value !== null && value !== undefined) return value;
    } catch {
      // Fall through to memory.
    }
    return memory.get(key) ?? null;
  },
  setItem(key: string, value: string): void {
    try {
      const storage = storageOf(chosenArea());
      if (storage) {
        storage.setItem(key, value);
        memory.delete(key);
        return;
      }
    } catch {
      // Blocked or full: keep it in memory instead.
    }
    memory.set(key, value);
  },
  /** Removed from everywhere, so no copy of a session outlives it in the other storage. */
  removeItem(key: string): void {
    memory.delete(key);
    for (const area of ['local', 'session'] as const) {
      try {
        storageOf(area)?.removeItem(key);
      } catch {
        // Nothing stored there.
      }
    }
  },
};

/**
 * Whether this tab holds a session at all (in the chosen storage, or in memory). Read
 * synchronously, so the auth listener can ignore sessions broadcast from other tabs.
 */
export function hasStoredSession(): boolean {
  if ([...memory.keys()].some(isSessionKey)) return true;
  try {
    const storage = storageOf(chosenArea());
    if (!storage) return false;
    return Array.from({ length: storage.length }, (_, i) => storage.key(i)).some(isSessionKey);
  } catch {
    return false;
  }
}

/**
 * Call just before signing in: the new session goes where `remember` says, and any session
 * left in the other storage is cleared. Returns a function that puts the previous choice back,
 * for when the sign-in fails.
 */
export function chooseSessionStorage(remember: boolean): () => void {
  const previous = chosenArea();
  setFlag(remember ? 'local' : 'session');
  clearSessionsIn(remember ? 'session' : 'local');
  return () => {
    setFlag(previous);
  };
}

/** After signing out (here or in another tab): no session anywhere, and the default choice. */
export function forgetStoredSessions(): void {
  memory.clear();
  clearSessionsIn('local');
  clearSessionsIn('session');
  setFlag('local');
}

function setFlag(area: Area): void {
  try {
    const local = storageOf('local');
    if (area === 'local') local?.removeItem(REMEMBER_FLAG);
    else local?.setItem(REMEMBER_FLAG, NOT_REMEMBERED);
  } catch {
    // Without localStorage the session lives in memory anyway.
  }
}
