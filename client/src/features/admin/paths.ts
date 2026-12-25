import { isCategoryColor } from '../../../../shared/categories';
import { CATEGORY_COLOR_LABEL } from '../../lib/categoryColor';
import type {
  AdminAction,
  AdminActionEntry,
  CategoryEditDetails,
  RoleChangeDetails,
} from './types';

export const ADMIN_PATH = '/adminpanel';

export const pendingMembersPath = `${ADMIN_PATH}/members?status=pending`;

export const categoryRequestsPath = `${ADMIN_PATH}/category-requests`;

/** What waits for a decision: the only sections that carry a count. */
export type AdminBadge = 'applications' | 'categoryRequests';

export type AdminIconName =
  'applications' | 'directory' | 'categoryRequests' | 'queryTopics' | 'categories' | 'activity';

export interface AdminSection {
  id: AdminIconName;
  title: string;
  /** One plain line: what an admin can do there (the hub's cards). */
  description: string;
  to: string;
  /** A count of what waits, on the hub's card and in the sidebar. */
  badge?: AdminBadge;
}

/**
 * Every power of the panel, grouped by purpose: the hub's cards and the sections' sidebar.
 * Applications is the Community Directory filtered to pending applications (as notifications
 * link to it); everything else is its own page.
 */
export const ADMIN_GROUPS: readonly { title: string; sections: readonly AdminSection[] }[] = [
  {
    title: 'People',
    sections: [
      {
        id: 'applications',
        title: 'Applications',
        description: 'Approve or decline people waiting to join.',
        to: pendingMembersPath,
        badge: 'applications',
      },
      {
        id: 'directory',
        title: 'Community Directory',
        description: 'Everyone by role and status: who invited whom, promote or demote.',
        to: `${ADMIN_PATH}/members`,
      },
      {
        id: 'categoryRequests',
        title: 'Category requests',
        description: 'Ambassadors asking to change their categories: approve or decline.',
        to: categoryRequestsPath,
        badge: 'categoryRequests',
      },
    ],
  },
  {
    title: 'Community',
    sections: [
      {
        id: 'queryTopics',
        title: 'Query topics',
        description: 'Start a category’s topic in Ask the Community, or remove one.',
        to: `${ADMIN_PATH}/query-topics`,
      },
    ],
  },
  {
    title: 'Configuration',
    sections: [
      {
        id: 'categories',
        title: 'Categories',
        description: 'Add a category, or rename or recolour one.',
        to: `${ADMIN_PATH}/categories`,
      },
    ],
  },
  {
    title: 'Activity',
    sections: [
      {
        id: 'activity',
        title: 'Activity log',
        description: 'Every admin decision and profile edit, with who and when.',
        to: `${ADMIN_PATH}/activity`,
      },
    ],
  },
];

/**
 * The section a location belongs to. Applications and the directory share a page: the
 * pending filter in the URL tells them apart.
 */
export function sectionAt(pathname: string, search: string): AdminSection | null {
  const pending = new URLSearchParams(search).get('status') === 'pending';
  for (const group of ADMIN_GROUPS) {
    for (const section of group.sections) {
      const [path = '', query] = section.to.split('?');
      if (pathname !== path && !pathname.startsWith(`${path}/`)) continue;
      if (path.endsWith('/members') && pending !== (query !== undefined)) continue;
      return section;
    }
  }
  return null;
}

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
  category_created: { verb: 'added the category', filter: 'Category added' },
  category_renamed: { verb: 'renamed the category', filter: 'Category renamed' },
  category_recoloured: { verb: 'recoloured the category', filter: 'Category recoloured' },
  // Her own action: "<name> edited their profile", with no target or detail.
  profile_edited: { verb: 'edited their profile', filter: 'Profile edited' },
};

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * What a logged change did, in a line: a role change ("Now ambassador for Legal and Tech · 6–10
 * hours a week", "Now a member · was ambassador for Finance and Tech") or a category request
 * ("Asked for Legal and Tech · had Finance and Tech").
 */
export function describeDetails(
  action: AdminAction,
  details: NonNullable<AdminActionEntry['details']>,
): string {
  if ('color' in details) return `Colour: ${CATEGORY_COLOR_LABEL[details.color]}`;
  if (isCategoryEdit(details)) {
    const { from, to } = details;
    return action === 'category_recoloured'
      ? `${colourName(from)} → ${colourName(to)}`
      : `Was “${from}” · now “${to}”`;
  }
  if ('requestId' in details) {
    const asked = LIST.format(details.to.map((category) => category.name));
    const had = LIST.format(details.from.map((category) => category.name));
    return had ? `Asked for ${asked} · had ${had}` : `Asked for ${asked}`;
  }
  return describeRoleChange(details);
}

function isCategoryEdit(
  details: NonNullable<AdminActionEntry['details']>,
): details is CategoryEditDetails {
  return 'from' in details && typeof details.from === 'string';
}

const colourName = (color: string) =>
  isCategoryColor(color) ? CATEGORY_COLOR_LABEL[color] : color;

function describeRoleChange(details: RoleChangeDetails): string {
  const names = LIST.format(details.categories.map((category) => category.name));
  if (details.toRole === 'ambassador') {
    const hours = details.weeklyHours ? ` · ${details.weeklyHours.label} a week` : '';
    return `Now ambassador for ${names}${hours}`;
  }
  return names ? `Now a member · was ambassador for ${names}` : 'Now a member';
}
