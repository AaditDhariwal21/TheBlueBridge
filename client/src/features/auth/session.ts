import type { Session } from '@supabase/supabase-js';

import { ApiError } from '../../lib/api';
import { getSupabase } from './supabase';

/** The session this tab holds (refreshed by supabase-js if needed), or null. */
export async function getCurrentSession(): Promise<Session | null> {
  const supabase = await getSupabase();
  return supabase ? (await supabase.auth.getSession()).data.session : null;
}

/** The current access token, for authenticated API calls. */
export async function getAccessToken(): Promise<string> {
  const session = await getCurrentSession();
  if (!session) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  return session.access_token;
}
