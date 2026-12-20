import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import { sql } from 'kysely';

import { CATEGORY_COLORS } from '../../../shared/categories.ts';
import type { AdminActionDto } from '../../src/features/adminLog/adminLog.service.ts';
import type { Category, PaletteEntry } from '../../src/features/categories/categories.service.ts';
import { seedCategories } from '../../src/db/seed.ts';
import type { ErrorBody } from '../../src/middleware/errorHandler.ts';
import { createTestDatabase, skipWithoutDatabase, type TestDatabase } from '../support/database.ts';
import { categoryId, insertUser, type TestUser } from '../support/fixtures.ts';
import { startTestApp, type TestApp } from '../support/testApp.ts';
import { createTokenKit } from '../support/tokens.ts';

/** A saved category, or the error that refused it. */
type Saved = { category: Category } & Partial<ErrorBody>;

interface AdminCategories {
  categories: Category[];
  palette: PaletteEntry[];
}

/**
 * Admin-managed categories: names normalized and unique ignoring case, one palette colour each,
 * every change logged, never deleted; enforced by the API and the database alike.
 */
describe('categories', { skip: skipWithoutDatabase }, () => {
  let t: TestDatabase;
  let app: TestApp;
  let tokens: Awaited<ReturnType<typeof createTokenKit>>;
  let admin: TestUser;
  let ambassador: TestUser;

  before(async () => {
    t = await createTestDatabase();
    tokens = await createTokenKit();
  });
  after(async () => {
    await t.drop();
  });
  beforeEach(async () => {
    await t.reset();
    // Back to the five seeded categories: nothing references a category once reset has
    // removed every user and what they wrote.
    await t.db.deleteFrom('categories').execute();
    await seedCategories(t.db);
    admin = await insertUser(t.db, { role: 'admin', name: 'Admin Person' });
    ambassador = await insertUser(t.db, {
      role: 'ambassador',
      categories: ['Tech'],
      referredBy: admin,
    });
    app = await startTestApp({ db: t.db, verifyAccessToken: tokens.verifyAccessToken });
  });
  afterEach(async () => {
    await app.close();
  });

  const as = (user: TestUser) => tokens.sign(user.id);
  const create = async (body: unknown, user: TestUser = admin) =>
    app.post<Saved>('/admin/categories', body, await as(user));
  const update = async (id: string, body: unknown, user: TestUser = admin) =>
    app.patch<Saved>(`/admin/categories/${id}`, body, await as(user));
  async function logOf(action: string): Promise<AdminActionDto[]> {
    const res = await app.get<{ entries: AdminActionDto[] }>(
      `/admin/action-logs?action=${action}`,
      await as(admin),
    );
    assert.equal(res.status, 200);
    return res.body.entries;
  }

  it('lists the palette with who uses each colour', async () => {
    const res = await app.get<AdminCategories>('/admin/categories', await as(admin));
    assert.equal(res.status, 200);
    assert.deepEqual(
      res.body.palette.map((entry) => entry.color),
      [...CATEGORY_COLORS],
    );
    const used = res.body.palette.filter((entry) => entry.categoryId !== null);
    assert.deepEqual(
      used.map((entry) => entry.color),
      ['pink', 'green', 'blue', 'orange', 'black'],
    );
  });

  it('creates a category in display form, logged with its reason, and lists it publicly at once', async () => {
    const res = await create({
      name: '  women in   LEADERSHIP ',
      color: 'purple',
      reason: 'Asked for',
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual(
      { name: res.body.category.name, color: res.body.category.color },
      { name: 'Women In Leadership', color: 'purple' },
    );
    const publicList = await app.get<{ categories: Category[] }>('/categories');
    assert.ok(publicList.body.categories.some((c) => c.id === res.body.category.id));

    const [entry] = await logOf('category_created');
    assert.ok(entry);
    assert.equal(entry.target.type, 'category');
    assert.equal(entry.target.label, 'Women In Leadership');
    assert.equal(entry.reason, 'Asked for');
    assert.deepEqual(entry.details, { color: 'purple' });
    assert.equal(entry.admin.name, 'Admin Person');
  });

  it('refuses a name already used, ignoring case, and a colour already used', async () => {
    const dupe = await create({ name: 'hEALTH', color: 'teal' });
    assert.equal(dupe.status, 400);
    assert.ok(dupe.body.error?.fields?.name);

    const colour = await create({ name: 'Wellbeing', color: 'pink' });
    assert.equal(colour.status, 400);
    assert.ok(colour.body.error?.fields?.color);

    const bad = await create({ name: 'x', color: 'teal' });
    assert.ok(bad.body.error?.fields?.name);
    const notPalette = await create({ name: 'Arts', color: '#ff0000' });
    assert.ok(notPalette.body.error?.fields?.color);
    assert.equal((await logOf('category_created')).length, 0);
  });

  it('holds the rules in the database too', async () => {
    const insert = (name: string, color: string) =>
      sql`insert into public.categories (cat_name, color) values (${name}, ${color})`.execute(t.db);
    const constraintOf = async (promise: Promise<unknown>) => {
      try {
        await promise;
        return null;
      } catch (error) {
        return (error as { constraint?: string }).constraint ?? null;
      }
    };
    assert.equal(await constraintOf(insert('health', 'teal')), 'categories_cat_name_display_check');
    assert.equal(
      await constraintOf(insert('Women  In Tech', 'teal')),
      'categories_cat_name_display_check',
    );
    assert.equal(await constraintOf(insert('X', 'teal')), 'categories_cat_name_display_check');
    assert.equal(await constraintOf(insert('Health', 'teal')), 'categories_cat_name_key');
    assert.equal(await constraintOf(insert('Teal Things', 'blue')), 'categories_color_key');
    assert.equal(await constraintOf(insert('Navy', 'navy')), 'categories_color_check');
    // Case-insensitive: a name differing only in case can't exist even if written directly.
    await sql`alter table public.categories drop constraint categories_cat_name_display_check`.execute(
      t.db,
    );
    try {
      assert.equal(await constraintOf(insert('HEALTH', 'teal')), 'categories_name_lower_key');
    } finally {
      await sql`alter table public.categories add constraint categories_cat_name_display_check
        check (cat_name = public.category_display_name(cat_name)
               and char_length(cat_name) between 2 and 30)`.execute(t.db);
    }
    const { rows } = await sql<{ name: string }>`
      select public.category_display_name(${'  women   in TECH '}) as name`.execute(t.db);
    assert.equal(rows[0]?.name, 'Women In Tech');
  });

  it('renames and recolours, logging each change, and refuses clashes', async () => {
    const tech = await categoryId(t.db, 'Tech');
    const renamed = await update(tech, { name: 'technology', reason: 'Clearer' });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
    assert.equal(renamed.body.category.name, 'Technology');

    // Everything follows the id: her categories now read "Technology".
    const me = await app.get<{ user: { categories: Category[] } }>('/me', await as(ambassador));
    assert.deepEqual(
      me.body.user.categories.map((c) => c.name),
      ['Technology'],
    );

    const both = await update(tech, { name: 'Tech', color: 'teal' });
    assert.equal(both.status, 200);
    assert.deepEqual([both.body.category.name, both.body.category.color], ['Tech', 'teal']);
    const renames = await logOf('category_renamed');
    assert.deepEqual(
      renames.map((e) => [e.details, e.reason]),
      [
        [{ from: 'Technology', to: 'Tech' }, null],
        [{ from: 'Tech', to: 'Technology' }, 'Clearer'],
      ],
    );
    assert.deepEqual(
      (await logOf('category_recoloured')).map((e) => e.details),
      [{ from: 'blue', to: 'teal' }],
    );

    // Its own colour and name are fine; nothing changes, nothing is logged.
    const same = await update(tech, { name: 'TECH', color: 'teal' });
    assert.equal(same.status, 200);
    assert.equal((await logOf('category_renamed')).length, 2);

    assert.ok((await update(tech, { name: 'legal' })).body.error?.fields?.name);
    assert.ok((await update(tech, { color: 'pink' })).body.error?.fields?.color);
    assert.equal((await update(tech, {})).status, 400);
    assert.equal((await update(crypto.randomUUID(), { name: 'Nothing' })).status, 404);
    assert.equal((await update('not-a-uuid', { name: 'Nothing' })).status, 404);
  });

  it('runs out of colours once the palette is used, and never deletes', async () => {
    const free = CATEGORY_COLORS.slice(5);
    for (const [i, color] of free.entries()) {
      const res = await create({ name: `Extra ${'abcde'[i] ?? i}`, color });
      assert.equal(res.status, 201, color);
    }
    const res = await app.get<AdminCategories>('/admin/categories', await as(admin));
    assert.ok(res.body.palette.every((entry) => entry.categoryId !== null));
    const full = await create({ name: 'One Too Many', color: 'pink' });
    assert.ok(full.body.error?.fields?.color);

    const remove = await app.del(
      `/admin/categories/${await categoryId(t.db, 'Tech')}`,
      await as(admin),
    );
    assert.equal(remove.status, 404);
  });

  it('is for approved admins only, within the admin rate limit', async () => {
    assert.equal((await app.get('/admin/categories')).status, 401);
    assert.equal((await app.get('/admin/categories', await as(ambassador))).status, 403);
    assert.equal((await create({ name: 'Sneaky', color: 'teal' }, ambassador)).status, 403);
    const tech = await categoryId(t.db, 'Tech');
    assert.equal((await update(tech, { name: 'Sneaky' }, ambassador)).status, 403);
  });

  it('seeds only what is missing, never undoing an admin’s change', async () => {
    await update(await categoryId(t.db, 'Tech'), { name: 'Technology', color: 'teal' });
    await update(await categoryId(t.db, 'Finance'), { color: 'red' });
    // "Tech" is a free name again, and blue a free colour: only it comes back.
    assert.equal(await seedCategories(t.db), 1);
    const rows = await t.db.selectFrom('categories').select(['cat_name', 'color']).execute();
    assert.ok(rows.some((r) => r.cat_name === 'Technology' && r.color === 'teal'));
    assert.ok(rows.some((r) => r.cat_name === 'Finance' && r.color === 'red'));
    assert.ok(rows.some((r) => r.cat_name === 'Tech' && r.color === 'blue'));
  });
});
