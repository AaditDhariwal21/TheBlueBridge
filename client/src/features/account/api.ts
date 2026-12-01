import { apiRequest } from '../../lib/api';
import { getAccessToken } from '../auth/session';
import type { Me } from '../auth/types';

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
