import { cn } from '../../../../lib/cn';

/** Text only, full width: a blog in the feed, a query in its topic. */
export const CARD = 'flex flex-col border border-border bg-surface p-4 sm:p-6';

/**
 * A whole card that opens one thing. Its title holds the only link (`CARD_LINK`), stretched
 * over the card, so the entire surface is clickable while screen readers hear a concise link
 * name. Hover lifts it; focus is drawn around the card, not just the title.
 */
export const LINK_CARD = cn(
  CARD,
  'group relative cursor-pointer transition-[border-color,translate] duration-(--duration-base)',
  'hover:border-accent-soft active:translate-y-0 motion-safe:hover:-translate-y-0.5',
  'has-[a:focus-visible]:border-accent-soft has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-focus',
);
export const CARD_TITLE = 'mt-4 font-display font-semibold wrap-break-word text-primary';
export const CARD_LINK = 'outline-none after:absolute after:inset-0';
