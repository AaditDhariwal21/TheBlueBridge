import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import sharp from 'sharp';

import { AppError } from './errors.ts';
import { AVATAR_SIZE, detectImageType, toAvatarWebp } from './avatarImage.ts';

/** A real image of the given size and format, made in memory. */
function image(format: 'jpeg' | 'png' | 'webp' | 'gif', width = 120, height = 80): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 20, g: 40, b: 120 } },
  })
    .toFormat(format)
    .toBuffer();
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof AppError, 'expected an AppError');
    return error;
  }
  throw new Error('expected a rejection');
}

describe('detectImageType', () => {
  it('recognises JPEG, PNG and WebP by their first bytes', async () => {
    assert.equal(detectImageType(await image('jpeg')), 'jpeg');
    assert.equal(detectImageType(await image('png')), 'png');
    assert.equal(detectImageType(await image('webp')), 'webp');
  });

  it('refuses everything else, however it is named', async () => {
    assert.equal(detectImageType(await image('gif')), null);
    assert.equal(detectImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
    assert.equal(detectImageType(Buffer.from('%PDF-1.7')), null);
    assert.equal(detectImageType(Buffer.from('RIFF0000WAVE')), null); // RIFF, but audio
    assert.equal(detectImageType(Buffer.alloc(0)), null);
    assert.equal(detectImageType(Buffer.from([0xff, 0xd8])), null); // too short
  });
});

describe('toAvatarWebp', () => {
  it('turns each accepted format into a 512 × 512 WebP', async () => {
    for (const format of ['jpeg', 'png', 'webp'] as const) {
      const output = await toAvatarWebp(await image(format, 900, 300));
      const meta = await sharp(output).metadata();
      assert.equal(meta.format, 'webp', format);
      assert.equal(meta.width, AVATAR_SIZE, format);
      assert.equal(meta.height, AVATAR_SIZE, format);
    }
  });

  it('drops every bit of metadata (EXIF, GPS, colour profile)', async () => {
    const withExif = await sharp(await image('jpeg', 400, 200))
      .withMetadata({
        orientation: 6,
        exif: { IFD0: { Make: 'Camera', Model: 'Secret' }, IFD3: { GPSLatitude: '26/1 17/1 0/1' } },
      })
      .jpeg()
      .toBuffer();
    assert.ok((await sharp(withExif).metadata()).exif, 'the input has EXIF');

    const meta = await sharp(await toAvatarWebp(withExif)).metadata();
    assert.equal(meta.exif, undefined);
    assert.equal(meta.icc, undefined);
    assert.equal(meta.xmp, undefined);
    assert.equal(meta.orientation, undefined);
  });

  it('turns a photo upright from its orientation tag before cropping', async () => {
    // Left half white, right half black; orientation 6 = rotate 90° clockwise to display, which
    // puts the white half on top.
    const left = await sharp({
      create: { width: 200, height: 100, channels: 3, background: '#000000' },
    })
      .composite([
        {
          input: { create: { width: 100, height: 100, channels: 3, background: '#ffffff' } },
          left: 0,
          top: 0,
        },
      ])
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const { data } = await sharp(await toAvatarWebp(left))
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixel = (x: number, y: number) => data[(y * AVATAR_SIZE + x) * 3] ?? -1;
    assert.ok(pixel(256, 40) > 200, 'top is white');
    assert.ok(pixel(256, 470) < 60, 'bottom is black');
  });

  it('refuses files that are not JPEG, PNG or WebP, whatever they claim', async () => {
    for (const data of [
      await image('gif'),
      Buffer.from('just some text pretending to be a photo.png'),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'),
    ]) {
      const error = await rejection(toAvatarWebp(data));
      assert.equal(error.code, 'VALIDATION_FAILED');
      assert.equal(error.fields?.avatar, 'Choose a JPEG, PNG or WebP image.');
    }
  });

  it('refuses a damaged image that only starts like one', async () => {
    const png = await image('png');
    const truncated = png.subarray(0, 40);
    const garbage = Buffer.concat([png.subarray(0, 8), Buffer.alloc(500, 7)]);
    for (const data of [truncated, garbage]) {
      const error = await rejection(toAvatarWebp(data));
      assert.equal(error.code, 'VALIDATION_FAILED');
      assert.match(error.fields?.avatar ?? '', /couldn’t be read/);
    }
  });

  it('refuses a header of one type on data of another', async () => {
    const jpeg = await image('jpeg');
    // A PNG signature glued onto JPEG data.
    const disguised = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      jpeg,
    ]);
    const error = await rejection(toAvatarWebp(disguised));
    assert.equal(error.code, 'VALIDATION_FAILED');
  });

  it('refuses an image with too many pixels before decoding it', async () => {
    // Small on disk (one colour compresses well), 36 megapixels decoded.
    const huge = await sharp({
      create: { width: 6000, height: 6000, channels: 3, background: '#ffffff' },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    assert.ok(huge.length < 2 * 1024 * 1024, 'fits the upload limit');
    const error = await rejection(toAvatarWebp(huge));
    assert.equal(error.code, 'VALIDATION_FAILED');
  });
});
