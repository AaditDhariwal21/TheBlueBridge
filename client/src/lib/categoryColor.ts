import type { CategoryColor } from '../../../shared/categories';

/**
 * A category's colour, exactly as the API sends it: one of the palette in
 * shared/categories.ts (CATEGORY_COLORS). Each maps to one design token in
 * styles/tokens.css. Full class names are spelled out so Tailwind can find them; every map
 * is typed to cover the whole palette, so a new colour can't be forgotten here.
 */
export type { CategoryColor };

/** How each colour is named to people (the admin panel's colour picker). */
export const CATEGORY_COLOR_LABEL: Record<CategoryColor, string> = {
  pink: 'Pink',
  green: 'Green',
  blue: 'Blue',
  orange: 'Orange',
  black: 'Black',
  purple: 'Purple',
  teal: 'Teal',
  yellow: 'Yellow',
  red: 'Red',
  brown: 'Brown',
};

export const CATEGORY_BG: Record<CategoryColor, string> = {
  pink: 'bg-category-pink',
  green: 'bg-category-green',
  blue: 'bg-category-blue',
  orange: 'bg-category-orange',
  black: 'bg-category-black',
  purple: 'bg-category-purple',
  teal: 'bg-category-teal',
  yellow: 'bg-category-yellow',
  red: 'bg-category-red',
  brown: 'bg-category-brown',
};

/** Light tint: chip backgrounds. */
export const CATEGORY_TINT_BG: Record<CategoryColor, string> = {
  pink: 'bg-category-pink-tint',
  green: 'bg-category-green-tint',
  blue: 'bg-category-blue-tint',
  orange: 'bg-category-orange-tint',
  black: 'bg-category-black-tint',
  purple: 'bg-category-purple-tint',
  teal: 'bg-category-teal-tint',
  yellow: 'bg-category-yellow-tint',
  red: 'bg-category-red-tint',
  brown: 'bg-category-brown-tint',
};

/** A selected filter chip's border on its tint: a little darker, full colour on hover. */
export const CATEGORY_CHIP_BORDER: Record<CategoryColor, string> = {
  pink: 'border-category-pink/50 hover:border-category-pink',
  green: 'border-category-green/50 hover:border-category-green',
  blue: 'border-category-blue/50 hover:border-category-blue',
  orange: 'border-category-orange/50 hover:border-category-orange',
  black: 'border-category-black/35 hover:border-category-black',
  purple: 'border-category-purple/50 hover:border-category-purple',
  teal: 'border-category-teal/50 hover:border-category-teal',
  yellow: 'border-category-yellow/60 hover:border-category-yellow',
  red: 'border-category-red/50 hover:border-category-red',
  brown: 'border-category-brown/45 hover:border-category-brown',
};
