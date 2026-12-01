import sharp from 'sharp';

import { AVATAR_LIMITS } from '../../../shared/limits.ts';
import { validationError } from './errors.ts';

/**
 * Profile photos: what is accepted, and the one shape every photo is turned into.
 *
 * The type is decided by the file's first bytes (its "magic number"), never by its name or
 * the MIME type the browser claims. Then sharp decodes it, which also rejects a file that only
 * starts like an image, and re-encodes it: turned upright from the camera's orientation tag,
 * every bit of metadata dropped (EXIF, GPS position, camera details, colour profiles),
 * cropped to a centred square and saved as WebP. Only that new file is ever stored or served.
 */

export type ImageType = 'jpeg' | 'png' | 'webp';

const SIGNATURES: { type: ImageType; bytes: (number | null)[] }[] = [
  { type: 'jpeg', bytes: [0xff, 0xd8, 0xff] },
  { type: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  // "RIFF", four bytes of length (any), "WEBP".
  {
    type: 'webp',
    bytes: [0x52, 0x49, 0x46, 0x46, null, null, null, null, 0x57, 0x45, 0x42, 0x50],
  },
];

/** The image type the bytes start with, or null for anything else. */
export function detectImageType(data: Uint8Array): ImageType | null {
  const match = SIGNATURES.find(
    ({ bytes }) =>
      data.length >= bytes.length && bytes.every((byte, i) => byte === null || data[i] === byte),
  );
  return match?.type ?? null;
}

/** Side of the square photo, in pixels. */
export const AVATAR_SIZE = 512;

/**
 * Refuses images with more pixels than this before decoding them, so a small file that
 * unpacks into an enormous image cannot exhaust the server's memory. 25 megapixels covers
 * ordinary phone photos (12 MP is 4000 × 3000).
 */
const MAX_INPUT_PIXELS = 25_000_000;

const NOT_AN_IMAGE = 'Choose a JPEG, PNG or WebP image.';
const UNREADABLE = 'This image couldn’t be read. It may be damaged; try another one.';

/**
 * The stored form of an uploaded photo: a 512 × 512 WebP without metadata. Throws
 * VALIDATION_FAILED (field `avatar`) for anything that is not a readable JPEG, PNG or WebP.
 * The size limit (AVATAR_LIMITS.maxBytes) is enforced while the upload is received.
 */
export async function toAvatarWebp(data: Buffer): Promise<Buffer> {
  const type = detectImageType(data);
  if (type === null) throw validationError({ avatar: NOT_AN_IMAGE });

  // Animated images keep only their first frame (sharp's default: one page).
  const image = sharp(data, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS });
  let metadata: Awaited<ReturnType<typeof image.metadata>>;
  try {
    metadata = await image.metadata();
  } catch {
    throw validationError({ avatar: UNREADABLE });
  }
  // The decoder must agree with the signature: a PNG header on JPEG data is not accepted.
  if (metadata.format !== type) throw validationError({ avatar: NOT_AN_IMAGE });
  if (metadata.width * metadata.height > MAX_INPUT_PIXELS) {
    throw validationError({
      avatar: 'This image is too large in pixels. Use one under 25 megapixels.',
    });
  }

  try {
    return await image
      .autoOrient()
      .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover', position: 'centre' })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw validationError({ avatar: UNREADABLE });
  }
}

/** Shown when the upload is over AVATAR_LIMITS.maxBytes. */
export const AVATAR_TOO_LARGE = `Choose an image under ${AVATAR_LIMITS.maxBytes / (1024 * 1024)} MB.`;
