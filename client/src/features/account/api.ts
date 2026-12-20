import { apiRequest } from '../../lib/api';
import { getAccessToken } from '../auth/session';
import type { Me } from '../auth/types';
import type { ProfileInput } from '../application/types';

/**
 * Saves her edited profile (approved accounts). Live at once, with no review; resolves to the
 * updated profile.
 */
export async function updateProfile(input: ProfileInput): Promise<Me> {
  const data = (await apiRequest('/me/profile', {
    method: 'PUT',
    body: input,
    token: await getAccessToken(),
  })) as { user: Me };
  return data.user;
}

/**
 * Uploads a new profile photo (multipart, field `avatar`). The server checks it, crops it to a
 * square and stores it; resolves to the updated profile.
 */
export async function uploadAvatar(file: File): Promise<Me> {
  const body = new FormData();
  body.append('avatar', file);
  const data = (await apiRequest('/me/avatar', {
    method: 'POST',
    body,
    token: await getAccessToken(),
  })) as { user: Me };
  return data.user;
}

/** Back to initials; resolves to the updated profile. */
export async function removeAvatar(): Promise<Me> {
  const data = (await apiRequest('/me/avatar', {
    method: 'DELETE',
    token: await getAccessToken(),
  })) as { user: Me };
  return data.user;
}
