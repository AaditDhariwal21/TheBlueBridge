/**
 * Input limits shared by the API (server/) and the client (client/). This is the one place
 * each limit is defined: the server validates with them, the client mirrors them for quick
 * feedback and in its helper text. Database check constraints are looser backstops.
 */

/** Supabase hashes with bcrypt, which reads only the first 72 bytes. */
export const PASSWORD_LIMITS = { min: 6, maxBytes: 72 } as const;

export const EMAIL_MAX = 254;

/** Blogs and their comments. */
export const BLOG_LIMITS = {
  titleMin: 8,
  titleMax: 140,
  bodyMin: 20,
  bodyMax: 12_000,
  maxCategories: 5,
  commentMax: 2_000,
} as const;

/** Queries: topics (started by admins), queries and the replies under them. */
export const QUERY_LIMITS = {
  topicTitleMin: 3,
  topicTitleMax: 80,
  topicDescriptionMin: 10,
  topicDescriptionMax: 500,
  bodyMax: 2_000,
  replyMax: 2_000,
} as const;

/** The membership application (sign-up and reapply). */
export const PROFILE_LIMITS = {
  nameMax: 100,
  maidenNameMax: 100,
  occupationMax: 100,
  professionMax: 100,
  cityMax: 100,
  stateMax: 100,
  schoolNameMax: 150,
  collegeNameMax: 150,
  degreeMax: 100,
  /** The free text that goes with an "Other" answer. */
  otherMax: 200,
  linkedinUrlMax: 300,
  /** Choices in a multi-select question (Jodhpur connection, reasons for joining). */
  maxChoices: 10,
  /** An ambassador's categories. */
  ambassadorCategoriesMin: 1,
  ambassadorCategoriesMax: 3,
} as const;

/** The note an admin writes when approving or rejecting an application. */
export const REVIEW_NOTE_MAX = 500;

/** How "not applicable" is written and stored (college pass-out year, degree). */
export const NOT_APPLICABLE = 'NA';

/** The answer code that asks for free text ("Other") in every option-set question. */
export const OTHER_OPTION = 'other';

/** Pass-out years: from 1940 to a few years ahead (current students). */
export function passYearRange(now: Date = new Date()): { min: number; max: number } {
  return { min: 1940, max: now.getFullYear() + 8 };
}

/** Profile photos (POST /api/me/avatar). The server re-encodes every photo as a WebP. */
export const AVATAR_LIMITS = {
  /** The largest file accepted: 2 MB. */
  maxBytes: 2 * 1024 * 1024,
  /** What the server accepts, decided by the file's content (never its name). */
  mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
} as const;

/** Notifications per page in the account page's panel (GET /api/me/notifications). */
export const NOTIFICATIONS_PAGE_SIZE = 20;
