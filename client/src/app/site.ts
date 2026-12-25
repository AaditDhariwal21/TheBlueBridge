/** Site-wide constants. Copy that appears in more than one place lives here. */

export const SITE_NAME = 'The Blue Bridge';

/** Canonical origin without a trailing slash, e.g. "https://example.org". */
export const SITE_URL = (import.meta.env.VITE_SITE_URL ?? '').replace(/\/+$/, '');

export const OG_IMAGE = {
  path: '/og-image.jpg',
  alt: 'Two women meeting at the centre of a glowing bridge above the words The Blue Bridge',
} as const;

/** Explains who can join and how; every "Explore Membership" leads here. */
export const MEMBERSHIP_PATH = '/membership';

export const NAV_LINKS = [
  { to: '/', label: 'Home' },
  { to: '/community', label: 'Community' },
  { to: '/blogs', label: 'Insights' },
  { to: '/queries', label: 'Ask the Community' },
  { to: '/about', label: 'About Us' },
  { to: MEMBERSHIP_PATH, label: 'Membership' },
] as const;

export const COPYRIGHT = '© 2026 The Blue Bridge';

export const MOTTO = ['Connection', 'Community', 'Confluence'] as const;
