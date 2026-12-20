import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  CATEGORY_COLORS,
  categoryNameKey,
  categoryNameProblem,
  normalizeCategoryName,
} from '../../../../shared/categories.ts';
import { SEED_CATEGORIES } from '../../db/seed.ts';
import { createCategoryBody, updateCategoryBody } from './categories.schemas.ts';

describe('category names', () => {
  it('are trimmed, single-spaced and capitalised word by word', () => {
    assert.equal(normalizeCategoryName('literature'), 'Literature');
    assert.equal(normalizeCategoryName('  women   in TECH '), 'Women In Tech');
    assert.equal(normalizeCategoryName('HEALTH\tand\nwellness'), 'Health And Wellness');
    assert.equal(normalizeCategoryName('arts & culture'), 'Arts & Culture');
    assert.equal(normalizeCategoryName('e-commerce'), 'E-commerce');
    assert.equal(normalizeCategoryName('   '), '');
  });

  it('compare ignoring case', () => {
    assert.equal(categoryNameKey('Health'), categoryNameKey('  hEALTH '));
    assert.notEqual(categoryNameKey('Health'), categoryNameKey('Healthcare'));
  });

  it('are 2 to 30 characters of letters, digits and simple punctuation', () => {
    assert.equal(categoryNameProblem('Tech'), null);
    assert.equal(categoryNameProblem('Ai'), null);
    assert.equal(categoryNameProblem('Arts & Culture (india)'), null);
    assert.equal(categoryNameProblem('हिन्दी'), null);
    assert.match(categoryNameProblem('') ?? '', /Enter a name/);
    assert.match(categoryNameProblem('A') ?? '', /at least 2/);
    assert.match(categoryNameProblem('A'.repeat(31)) ?? '', /under 31/);
    assert.equal(categoryNameProblem('A'.repeat(30)), null);
    assert.match(categoryNameProblem('Hi <script>') ?? '', /letters, numbers/);
    assert.match(categoryNameProblem('-Dash') ?? '', /letters, numbers/);
  });

  it('are normalized by the API before they are checked', () => {
    const parsed = createCategoryBody.parse({ name: '  personal   FINANCE ', color: 'teal' });
    assert.deepEqual(parsed, { name: 'Personal Finance', color: 'teal', reason: null });
    assert.equal(createCategoryBody.safeParse({ name: ' x ', color: 'teal' }).success, false);
    assert.equal(
      createCategoryBody.safeParse({ name: 'Ok', color: 'teal', extra: 1 }).success,
      false,
    );
  });
});

describe('the colour palette', () => {
  it('has exactly ten distinct colours', () => {
    assert.equal(CATEGORY_COLORS.length, 10);
    assert.equal(new Set(CATEGORY_COLORS).size, 10);
  });

  it('keeps every original category’s colour, first and in order', () => {
    assert.deepEqual(
      CATEGORY_COLORS.slice(0, 5),
      SEED_CATEGORIES.map((category) => category.color),
    );
  });

  it('is the only set of colours the API accepts', () => {
    for (const color of CATEGORY_COLORS) {
      assert.equal(createCategoryBody.safeParse({ name: 'Test', color }).success, true, color);
    }
    for (const color of ['#ff0000', 'navy', 'Pink', '']) {
      assert.equal(createCategoryBody.safeParse({ name: 'Test', color }).success, false, color);
    }
  });
});

describe('editing a category', () => {
  it('needs a new name or colour', () => {
    assert.equal(updateCategoryBody.safeParse({}).success, false);
    assert.equal(updateCategoryBody.safeParse({ reason: 'tidy' }).success, false);
    assert.deepEqual(updateCategoryBody.parse({ color: 'red' }), { color: 'red', reason: null });
    assert.deepEqual(updateCategoryBody.parse({ name: 'legal  aid', reason: ' typo ' }), {
      name: 'Legal Aid',
      reason: 'typo',
    });
  });
});
