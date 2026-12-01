import type { AvatarStorage } from '../../src/lib/avatarStorage.ts';

/** Public base of the fake bucket: photo URLs in tests are this plus the key. */
export const FAKE_AVATAR_BASE = 'https://avatars.test';

export interface FakeAvatarStorage extends AvatarStorage {
  /** What is stored now, by key. */
  readonly objects: Map<string, Buffer>;
  /** Every key deleted, in order (including ones that did not exist). */
  readonly removed: string[];
  /** Makes the next `remove` calls fail (e.g. R2 unreachable), until set back to false. */
  failRemovals: boolean;
}

/** An in-memory stand-in for the R2 bucket. */
export function createFakeAvatarStorage(): FakeAvatarStorage {
  const objects = new Map<string, Buffer>();
  const removed: string[] = [];
  const storage: FakeAvatarStorage = {
    enabled: true,
    objects,
    removed,
    failRemovals: false,
    urlOf: (key) => (key === null ? null : `${FAKE_AVATAR_BASE}/${key}`),
    put: (key, body) => {
      objects.set(key, body);
      return Promise.resolve();
    },
    remove: (key) => {
      if (storage.failRemovals) return Promise.reject(new Error('storage unavailable'));
      removed.push(key);
      objects.delete(key);
      return Promise.resolve();
    },
  };
  return storage;
}
