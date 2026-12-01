import type { AdminAction, RoleChangeDetails } from './types';

export const ADMIN_PATH = '/adminpanel';

/** The panel's sections, in navigation order. */
export const ADMIN_SECTIONS = [
  { to: ADMIN_PATH, label: 'Overview', end: true },
  { to: `${ADMIN_PATH}/members`, label: 'Community Directory', end: false },
  { to: `${ADMIN_PATH}/query-blogs`, label: 'Query Blogs', end: false },
  { to: `${ADMIN_PATH}/activity`, label: 'Activity log', end: false },
] as const;

export const pendingMembersPath = `${ADMIN_PATH}/members?status=pending`;

/** How each logged action reads: "<admin> approved member <name>". */
export const ACTION_LABELS: Record<AdminAction, { verb: string; filter: string }> = {
  member_approved: { verb: 'approved member', filter: 'Member approved' },
  ambassador_approved: { verb: 'approved ambassador', filter: 'Ambassador approved' },
  member_rejected: { verb: 'did not approve member', filter: 'Member not approved' },
  ambassador_rejected: { verb: 'did not approve ambassador', filter: 'Ambassador not approved' },
  member_promoted: { verb: 'promoted member', filter: 'Member promoted' },
  ambassador_demoted: { verb: 'demoted ambassador', filter: 'Ambassador demoted' },
  query_blog_created: { verb: 'started the Query Blog', filter: 'Query Blog started' },
  query_blog_deleted: { verb: 'removed the Query Blog', filter: 'Query Blog removed' },
};

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * What a role change did, in a line: "Now ambassador for Legal and Tech · 6–10 hours a week",
 * or "Now a member · was ambassador for Finance and Tech".
 */
export function describeRoleChange(details: RoleChangeDetails): string {
  const names = LIST.format(details.categories.map((category) => category.name));
  if (details.toRole === 'ambassador') {
    const hours = details.weeklyHours ? ` · ${details.weeklyHours.label} a week` : '';
    return `Now ambassador for ${names}${hours}`;
  }
  return names ? `Now a member · was ambassador for ${names}` : 'Now a member';
}
