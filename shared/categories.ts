/**
 * Categories: the colour palette and the name rules, shared by the API (server/) and the
 * client (client/). The database mirrors both (0019_category_management.sql:
 * categories_color_check, public.category_display_name), so they hold everywhere.
 */

/**
 * The palette categories are coloured from, in the order the admin panel offers it. Each
 * category has its own colour (categories_color_key), so this is also the most categories
 * there can be. The first five are the original categories' colours. Each name maps to one
 * design token (client/src/styles/tokens.css, `--color-category-<name>`).
 *
 * Extending it takes a migration (categories_color_check), the tokens and the client's
 * colour maps (client/src/lib/categoryColor.ts, typed to cover every entry).
 */
export const CATEGORY_COLORS = [
  'pink',
  'green',
  'blue',
  'orange',
  'black',
  'purple',
  'teal',
  'yellow',
  'red',
  'brown',
] as const;

export type CategoryColor = (typeof CATEGORY_COLORS)[number];

const KNOWN_COLORS: ReadonlySet<string> = new Set(CATEGORY_COLORS);

export function isCategoryColor(value: string): value is CategoryColor {
  return KNOWN_COLORS.has(value);
}

/** A category's name, after normalizing (categories_cat_name_display_check). */
export const CATEGORY_NAME_LIMITS = { min: 2, max: 30 } as const;

/**
 * Letters and digits in any script, joined by spaces and a little punctuation (& ' - . , / ( )
 * +), starting with a letter or digit. Checked after normalizing.
 */
const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} &'’\-.,/()+]*$/u;

/**
 * A category's name in its one stored form: trimmed, inner whitespace collapsed to single
 * spaces, and each space-separated word with its first letter capitalised and the rest in
 * lower case ("  women   in TECH " → "Women In Tech"). Same rule as the database's
 * public.category_display_name.
 */
export function normalizeCategoryName(value: string): string {
  return value
    .trim()
    .split(/\s+/u)
    .filter((word) => word !== '')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

/** What makes two names the same category: case is ignored (categories_name_lower_key). */
export function categoryNameKey(name: string): string {
  return normalizeCategoryName(name).toLowerCase();
}

/** Why a (normalized) name can't be used, or null when it can. */
export function categoryNameProblem(name: string): string | null {
  const { min, max } = CATEGORY_NAME_LIMITS;
  if (name.length === 0) return 'Enter a name.';
  if (name.length < min) return `Use at least ${min} characters.`;
  if (name.length > max) return `Keep the name under ${max + 1} characters.`;
  if (!NAME_PATTERN.test(name)) {
    return 'Use letters, numbers, spaces and simple punctuation (& - ’ . , / ( ) +).';
  }
  return null;
}
