import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

import type { R2Config } from '../config/env.ts';

/**
 * Where profile photos live: Cloudflare R2, through its S3-compatible API (AWS SDK v3).
 * Injected into the app (AppDeps.avatars), so tests use an in-memory fake.
 *
 * The database keeps only each photo's key; `urlOf` is the one place a key becomes a URL,
 * so moving the bucket behind a custom domain means changing R2_PUBLIC_BASE_URL, nothing else.
 */
export interface AvatarStorage {
  /** False when R2 is not configured: uploads are refused and no photo URLs are given. */
  readonly enabled: boolean;
  /** The public URL of a stored photo; null for no key (or when storage is off). */
  urlOf: AvatarUrl;
  /** Stores a processed photo under a new, never-reused key. */
  put(key: string, body: Buffer): Promise<void>;
  /** Deletes a photo. Deleting a key that does not exist succeeds. */
  remove(key: string): Promise<void>;
}

/** Turns a stored avatar key into its public URL (null stays null). */
export type AvatarUrl = (key: string | null) => string | null;

/**
 * Every key is new (avatars/<user id>/<random uuid>.webp), so a URL's content never changes
 * and browsers and Cloudflare may cache it for a year without revalidating.
 */
const CACHE_CONTROL = 'public, max-age=31536000, immutable';

export function createR2AvatarStorage(config: R2Config): AvatarStorage {
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    // R2 implements the S3 API but not every optional checksum; send them only when required.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 3,
    requestHandler: { connectionTimeout: 5_000, requestTimeout: 15_000 },
  });
  const base = config.publicBaseUrl;

  return {
    enabled: true,
    urlOf: (key) => (key === null ? null : `${base}/${key}`),
    async put(key, body) {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: body,
          ContentType: 'image/webp',
          ContentLength: body.length,
          CacheControl: CACHE_CONTROL,
        }),
      );
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
    },
  };
}

/** No R2 configured: photos are off. Existing keys show as initials until it is configured. */
export const DISABLED_AVATAR_STORAGE: AvatarStorage = {
  enabled: false,
  urlOf: () => null,
  put: () => Promise.reject(new Error('Avatar storage is not configured')),
  remove: () => Promise.reject(new Error('Avatar storage is not configured')),
};
