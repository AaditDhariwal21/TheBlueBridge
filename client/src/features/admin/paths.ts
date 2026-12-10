import type { AdminAction, AdminActionEntry, RoleChangeDetails } from './types';

export const ADMIN_PATH = '/adminpanel';

/** The panel's sections, in navigation order. */
export const ADMIN_SECTIONS = [
  { to: ADMIN_PATH, label: 'Overview', end: true },
  { to: `${ADMIN_PATH}/members`, label: 'Community Directory', end: false },
  { to: `${ADMIN_PATH}/category-requests`, label: 'Category requests', end: false },
  { to: `${ADMIN_PATH}/query-topics`, label: 'Query topics', end: false },
  { to: `${ADMIN_PATH}/activity`, label: 'Activity log', end: false },
] as const;

export const pendingMembersPath = `${ADMIN_PATH}/members?status=pending`;

export const categoryRequestsPath = `${ADMIN_PATH}/category-requests`;

/** How each logged action reads: "<admin> approved member <name>". */
export const ACTION_LABELS: Record<AdminAction, { verb: string; filter: string }> = {
  member_approved: { verb: 'approved member', filter: 'Member approved' },
  ambassador_approved: { verb: 'approved ambassador', filter: 'Ambassador approved' },
  member_rejected: { verb: 'did not approve member', filter: 'Member not approved' },
  ambassador_rejected: { verb: 'did not approve ambassador', filter: 'Ambassador not approved' },
  member_promoted: { verb: 'promoted member', filter: 'Member promoted' },
  ambassador_demoted: { verb: 'demoted ambassador', filter: 'Ambassador demoted' },
  category_request_approved: {
    verb: 'approved a category request from ambassador',
    filter: 'Category change approved',
  },
  category_request_rejected: {
    verb: 'did not approve a category request from ambassador',
    filter: 'Category change not approved',
  },
  query_topic_created: { verb: 'started the query topic', filter: 'Query topic started' },
  query_topic_deleted: { verb: 'removed the query topic', filter: 'Query topic removed' },
};

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * What a logged change did, in a line: a role change ("Now ambassador for Legal and Tech · 6–10
 * hours a week", "Now a member · was ambassador for Finance and Tech") or a category request
 * ("Asked for Legal and Tech · had Finance and Tech").
 */
export function describeDetails(details: NonNullable<AdminActionEntry['details']>): string {
  if ('requestId' in details) {
    const asked = LIST.format(details.to.map((category) => category.name));
    const had = LIST.format(details.from.map((category) => category.name));
    return had ? `Asked for ${asked} · had ${had}` : `Asked for ${asked}`;
  }
  return describeRoleChange(details);
}

function describeRoleChange(details: RoleChangeDetails): string {
  const names = LIST.format(details.categories.map((category) => category.name));
  if (details.toRole === 'ambassador') {
    const hours = details.weeklyHours ? ` · ${details.weeklyHours.label} a week` : '';
    return `Now ambassador for ${names}${hours}`;
  }
  return names ? `Now a member · was ambassador for ${names}` : 'Now a member';
}
