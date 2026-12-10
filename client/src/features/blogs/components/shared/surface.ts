/** A side panel in the Blogs area: white, square, a hairline border (the cards' border), no shadow. */
export const PANEL = 'border border-border bg-surface';

/** A side panel's heading: the same display title, size and weight in every panel. */
export const PANEL_TITLE = 'font-display text-panel-title font-semibold text-balance text-primary';

/**
 * A sticky side column of panels (Blogs, Queries): 88px from the top (the header plus 20px);
 * scrolls, with a thin bar, only if it must.
 */
export const SIDE_COLUMN =
  'sticky top-22 flex max-h-[calc(100dvh-5.5rem)] flex-col gap-4 overflow-y-auto overscroll-contain pb-8 [scrollbar-color:var(--color-border)_transparent] [scrollbar-width:thin]';
