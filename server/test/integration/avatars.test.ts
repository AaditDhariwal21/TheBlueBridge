import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import sharp from 'sharp';

import { DISABLED_AVATAR_STORAGE } from '../../src/lib/avatarStorage.ts';
import type { MeDto } from '../../src/features/users/users.service.ts';
import {
  createTestDatabase,
  pgError,
  skipWithoutDatabase,
  type TestDatabase,
} from '../support/database.ts';
import {
  createFakeAvatarStorage,
  FAKE_AVATAR_BASE,
  type FakeAvatarStorage,
} from '../support/fakeAvatarStorage.ts';
import {
  categoryId,
  insertBlog,
  insertComment,
  insertUser,
  type TestUser,
} from '../support/fixtures.ts';
import { startTestApp, type TestApp } from '../support/testApp.ts';
import { createTokenKit } from '../support/tokens.ts';

const KEY = /^avatars\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/;

function photo(format: 'jpeg' | 'png' | 'webp' | 'gif' = 'png', width = 300, height = 200) {
  return sharp({ create: { width, height, channels: 3, background: '#335599' } })
    .toFormat(format)
    .toBuffer();
}

function form(data: Buffer, options: { name?: string; type?: string; field?: string } = {}) {
  const body = new FormData();
  body.append(
    options.field ?? 'avatar',
    new Blob([new Uint8Array(data)], { type: options.type ?? 'image/png' }),
    options.name ?? 'me.png',
  );
  return body;
}

/**
 * Profile photos: upload, replace and remove one's own; content-based validation; the stored
 * object; the old object deleted (best effort); and the photo's URL wherever the person shows.
 */
describe('profile photos', { skip: skipWithoutDatabase }, () => {
  let t: TestDatabase;
  let app: TestApp;
  let storage: FakeAvatarStorage;
  let tokens: Awaited<ReturnType<typeof createTokenKit>>;
  let admin: TestUser;
  let member: TestUser;

  before(async () => {
    t = await createTestDatabase();
    tokens = await createTokenKit();
  });
  after(async () => {
    await t.drop();
  });
  beforeEach(async () => {
    await t.reset();
    admin = await insertUser(t.db, { role: 'admin', name: 'Root Admin' });
    member = await insertUser(t.db, { name: 'Meera Member', referredBy: admin });
    storage = createFakeAvatarStorage();
    app = await startTestApp({
      db: t.db,
      verifyAccessToken: tokens.verifyAccessToken,
      avatars: storage,
    });
  });
  afterEach(async () => {
    await app.close();
  });

  const as = (user: TestUser) => tokens.sign(user.id);
  const upload = async (body: FormData, user = member) =>
    app.postForm<{ user: MeDto }>('/me/avatar', body, await as(user));
  const keyOf = async (user: TestUser) =>
    (
      await t.db
        .selectFrom('users')
        .select('avatar_key')
        .where('user_id', '=', user.id)
        .executeTakeFirstOrThrow()
    ).avatar_key;

  it('stores an upload as a 512 × 512 WebP under a new key, and returns its URL', async () => {
    const res = await upload(form(await photo('jpeg'), { type: 'image/jpeg', name: 'me.jpg' }));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const key = await keyOf(member);
    assert.match(key ?? '', KEY);
    assert.ok(key?.startsWith(`avatars/${member.id}/`));
    assert.equal(res.body.user.avatarUrl, `${FAKE_AVATAR_BASE}/${key}`);

    const stored = storage.objects.get(key ?? '');
    assert.ok(stored);
    const meta = await sharp(stored).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ['webp', 512, 512]);
  });

  it('replaces a photo and deletes the old object', async () => {
    await upload(form(await photo()));
    const first = await keyOf(member);
    await upload(form(await photo('webp'), { type: 'image/webp' }));
    const second = await keyOf(member);
    assert.notEqual(first, second);
    assert.deepEqual(storage.removed, [first]);
    assert.deepEqual([...storage.objects.keys()], [second]);
  });

  it('removes a photo: back to initials, object deleted', async () => {
    await upload(form(await photo()));
    const key = await keyOf(member);
    const res = await app.del<{ user: MeDto }>('/me/avatar', await as(member));
    assert.equal(res.status, 200);
    assert.equal(res.body.user.avatarUrl, null);
    assert.equal(await keyOf(member), null);
    assert.deepEqual(storage.removed, [key]);
  });

  it('keeps the new photo when the old one cannot be deleted', async () => {
    await upload(form(await photo()));
    storage.failRemovals = true;
    const res = await upload(form(await photo()));
    assert.equal(res.status, 200);
    assert.match(res.body.user.avatarUrl ?? '', /\.webp$/);
    const removed = await app.del('/me/avatar', await as(member));
    assert.equal(removed.status, 200);
    assert.equal(await keyOf(member), null);
  });

  it('judges the file by its content, never its name or claimed type', async () => {
    const cases: [string, FormData][] = [
      [
        'text named .png',
        form(Buffer.from('hello, not an image'), { name: 'x.png', type: 'image/png' }),
      ],
      [
        'svg',
        form(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), { type: 'image/svg+xml' }),
      ],
      ['gif', form(await photo('gif'), { type: 'image/gif' })],
      ['damaged png', form(Buffer.concat([(await photo()).subarray(0, 8), Buffer.alloc(300, 1)]))],
    ];
    for (const [name, body] of cases) {
      const res = await upload(body);
      assert.equal(res.status, 400, name);
      assert.ok(
        (res.body as unknown as { error: { fields: { avatar?: string } } }).error.fields.avatar,
        name,
      );
    }
    // A real PNG sent as "application/octet-stream" named photo.txt is fine.
    const res = await upload(
      form(await photo(), { type: 'application/octet-stream', name: 'photo.txt' }),
    );
    assert.equal(res.status, 200);
    assert.equal(storage.objects.size, 1, 'nothing stored for the refused files');
  });

  it('refuses files over 2 MB, a missing file, another field, or two files', async () => {
    const big = Buffer.concat([await photo(), Buffer.alloc(2 * 1024 * 1024)]);
    const tooBig = await upload(form(big));
    assert.equal(tooBig.status, 413);

    const empty = new FormData();
    assert.equal((await upload(empty)).status, 400);
    assert.equal((await upload(form(await photo(), { field: 'picture' }))).status, 400);

    const two = form(await photo());
    two.append('avatar', new Blob([new Uint8Array(await photo())]), 'b.png');
    assert.equal((await upload(two)).status, 400);

    const json = await app.post(
      '/me/avatar',
      { avatar: 'data:image/png;base64,AAAA' },
      await as(member),
    );
    assert.equal(json.status, 400);
    assert.equal(storage.objects.size, 0);
  });

  it('is for approved accounts only, each changing only their own', async () => {
    assert.equal((await app.postForm('/me/avatar', form(await photo()))).status, 401);
    const pending = await insertUser(t.db, { status: 'pending', referredBy: admin });
    assert.equal((await upload(form(await photo()), pending)).status, 403);
    assert.equal((await app.del('/me/avatar', await as(pending))).status, 403);
    // There is no way to set someone else's photo.
    for (const path of [`/members/${member.id}/avatar`, `/admin/members/${member.id}/avatar`]) {
      assert.equal((await app.postForm(path, form(await photo()), await as(admin))).status, 404);
    }
    // And the database keeps every key under its owner's prefix.
    const error = await pgError(
      t.db
        .updateTable('users')
        .set({ avatar_key: `avatars/${admin.id}/${crypto.randomUUID()}.webp` })
        .where('user_id', '=', member.id)
        .execute(),
    );
    assert.equal(error.constraint, 'users_avatar_key_check');
  });

  it('says photos are unavailable when storage is not configured', async () => {
    await app.close();
    app = await startTestApp({
      db: t.db,
      verifyAccessToken: tokens.verifyAccessToken,
      avatars: DISABLED_AVATAR_STORAGE,
    });
    const res = await upload(form(await photo()));
    assert.equal(res.status, 503);
    assert.equal(
      (await app.get<{ user: MeDto }>('/me', await as(member))).body.user.avatarUrl,
      null,
    );
  });

  it('rate-limits uploads per account', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await upload(new FormData())).status);
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(400));
    assert.equal(statuses[10], 429);
  });

  it('shows the photo wherever the person appears, in the same queries', async () => {
    await upload(form(await photo()));
    const url = `${FAKE_AVATAR_BASE}/${(await keyOf(member)) ?? ''}`;
    const tech = await categoryId(t.db, 'Tech');
    const blog = await insertBlog(t.db, { authorId: member.id, categoryIds: [tech] });
    await insertComment(t.db, { blogId: blog, authorId: member.id });
    const token = await as(admin);

    const feed = await app.get<{ blogs: { author: { avatarUrl: string | null } }[] }>('/blogs');
    assert.equal(feed.body.blogs[0]?.author.avatarUrl, url);
    const single = await app.get<{ blog: { author: { avatarUrl: string | null } } }>(
      `/blogs/${blog}`,
    );
    assert.equal(single.body.blog.author.avatarUrl, url);
    const thread = await app.get<{ comments: { author: { avatarUrl: string | null } | null }[] }>(
      `/blogs/${blog}/comments`,
    );
    assert.equal(thread.body.comments[0]?.author?.avatarUrl, url);
    const directory = await app.get<{ members: { id: string; avatarUrl: string | null }[] }>(
      '/members',
      token,
    );
    assert.equal(directory.body.members.find((m) => m.id === member.id)?.avatarUrl, url);
    const profile = await app.get<{ member: { avatarUrl: string | null } }>(
      `/members/${member.id}`,
      token,
    );
    assert.equal(profile.body.member.avatarUrl, url);
    const referrals = await app.get<{ referrals: { id: string; avatarUrl: string | null }[] }>(
      '/me/referrals',
      token,
    );
    assert.equal(referrals.body.referrals.find((r) => r.id === member.id)?.avatarUrl, url);
  });
});
