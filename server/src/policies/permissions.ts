import type { QueryVisibility, UserRole, UserStatus } from '../db/schema.ts';

/**
 * Who may do what. Pure functions with no I/O, so every endpoint asks the same
 * question the same way and the rules are unit-tested in one place.
 *
 * - Only `approved` accounts have any role power. Everyone else (visitors,
 *   represented as null, and pending/rejected/suspended users) can only browse.
 * - member:     writes discussion blogs, comments and replies, asks queries.
 * - ambassador: member powers, plus answers queries and moderates, but only in
 *               their own categories (1 to 3). Inside a topic of Queries only: an
 *               ambassador never removes a whole topic.
 * - admin:      ambassador powers in every category; the only role that starts
 *               and removes topics of Queries (one per category), approves applications,
 *               promotes members to ambassador and back, and uses the admin panel.
 * - Queries are public or private. A public query is for everyone signed in. A private query, with its
 *   answers and replies, is for its author, the approved ambassadors of its topic's category
 *   and approved admins only (canViewQuery); for anyone else it does not exist. Every read and
 *   write of a query goes through canViewQuery first, and lists apply the same rule through
 *   privateQueryAudience.
 * - The author of a query, of any role, may reply under their own query.
 * - A public query may be asked anonymously (never a private one). Who asked it, and who wrote
 *   the asker's own replies under it, is shown to nobody else (seesAnonymousAuthors), admins
 *   included; the asker sees that it is hers.
 * - A rejected applicant may reapply (back to pending).
 * - Any approved account changes its own profile photo, and nobody else's.
 * - Any approved account edits its own profile (not its email, phone or role), without
 *   approval; nobody edits anyone else's.
 * - Only admins add categories and rename or recolour them. Nobody deletes one.
 * - An approved ambassador may ask to change her categories (1 to 3); only an admin decides,
 *   while the request waits. Members cannot ask to become ambassadors this way.
 * - Everyone reads only their own notifications; approved admins also see the admin queues
 *   (applications and category requests waiting).
 * - On an approved account the role changes only between member and ambassador, by another
 *   admin (canPromoteToAmbassador, canDemoteToMember). Nobody becomes or stops being an admin
 *   through the API, and no admin changes their own role.
 */

export interface Actor {
  readonly id: string;
  readonly role: UserRole;
  readonly status: UserStatus;
}

/** An actor whose own categories are known. Needed for category-scoped checks. */
export interface ScopedActor extends Actor {
  readonly categoryIds: readonly string[];
}

export function isApproved(actor: Actor | null): actor is Actor {
  return actor?.status === 'approved';
}

/** Write a discussion blog. */
export function canWriteBlog(actor: Actor | null): boolean {
  return isApproved(actor);
}

/** Comment on a discussion blog, or reply to a comment there. */
export function canComment(actor: Actor | null): boolean {
  return isApproved(actor);
}

/** Ask a query, public or private, in any topic. */
export function canAskQuery(actor: Actor | null): boolean {
  return isApproved(actor);
}

/** Ask anonymously: only a public query (queries_anonymous_public_check). */
export function canAskAnonymously(visibility: QueryVisibility): boolean {
  return visibility === 'public';
}

/**
 * The roles that may see who asked an anonymous query (and who wrote the asker's replies
 * under it). Nobody, for now, admins included. Adding a role here is the one deliberate change
 * that reveals them to it: every read of a query or reply asks seesAnonymousAuthors.
 */
const SEES_ANONYMOUS_AUTHORS: readonly UserRole[] = [];

/** Whether the actor sees who is behind anonymous queries and their asker's replies. */
export function seesAnonymousAuthors(actor: Actor | null): boolean {
  return isApproved(actor) && SEES_ANONYMOUS_AUTHORS.includes(actor.role);
}

/** What decides who may see and act on a query. */
export interface QueryAccess {
  readonly authorId: string;
  /** Its topic's category. */
  readonly categoryId: string;
  readonly visibility: QueryVisibility;
}

/**
 * Who may read private queries, as data rather than a yes/no, so that lists, counts and
 * notifications filter in SQL by exactly the rule canViewQuery applies to one query (the
 * queries repository compiles it: privateQueryFilter).
 * - `all`: approved admins.
 * - `scoped`: one's own private queries (`authorId`; null for a visitor), and for an approved
 *   ambassador those in her categories. Pending, rejected and suspended accounts, and members,
 *   see only their own.
 */
export type PrivateQueryAudience =
  | { readonly kind: 'all' }
  | {
      readonly kind: 'scoped';
      readonly authorId: string | null;
      readonly categoryIds: readonly string[];
    };

export function privateQueryAudience(actor: ScopedActor | null): PrivateQueryAudience {
  if (isApproved(actor) && actor.role === 'admin') return { kind: 'all' };
  return {
    kind: 'scoped',
    authorId: actor?.id ?? null,
    categoryIds: isApproved(actor) && actor.role === 'ambassador' ? actor.categoryIds : [],
  };
}

/**
 * See a query with its answers and replies. Public: everyone signed in. Private: its
 * author, the approved ambassadors of its topic's category and approved admins. The actor's
 * role, status and categories must be read from the database for this request.
 */
export function canViewQuery(actor: ScopedActor | null, query: QueryAccess): boolean {
  if (actor === null) return false;
  if (query.visibility === 'public') return true;
  const audience = privateQueryAudience(actor);
  return (
    audience.kind === 'all' ||
    audience.authorId === query.authorId ||
    audience.categoryIds.includes(query.categoryId)
  );
}

/**
 * Post under a query: an answer, or a reply anywhere in its thread. Approved ambassadors of its
 * topic's category and approved admins (answers), and its approved author (follow-ups).
 */
export function canReplyToQuery(actor: ScopedActor | null, query: QueryAccess): boolean {
  if (!isApproved(actor) || !canViewQuery(actor, query)) return false;
  return actor.id === query.authorId || hasCategoryPower(actor, [query.categoryId]);
}

/**
 * Remove a query, or an answer or reply under it: approved ambassadors of its topic's category
 * and approved admins. Authors do not remove their own (as with comments).
 */
export function canModerateQuery(actor: ScopedActor | null, query: QueryAccess): boolean {
  return (
    isApproved(actor) && canViewQuery(actor, query) && hasCategoryPower(actor, [query.categoryId])
  );
}

/** Delete a discussion blog, or a comment on a blog tagged with these categories. */
export function canModerate(
  actor: ScopedActor | null,
  blogCategoryIds: readonly string[],
): boolean {
  return isApproved(actor) && hasCategoryPower(actor, blogCategoryIds);
}

/** The admin panel and every /api/admin endpoint: approved admins only. */
export function canUseAdminPanel(actor: Actor | null): boolean {
  return isApproved(actor) && actor.role === 'admin';
}

/** Start a category's topic of Queries (the database allows one live per category). Admins only. */
export function canStartQueryTopic(actor: Actor | null): boolean {
  return canUseAdminPanel(actor);
}

/** Remove a whole topic with all its queries, private ones included. Admins only. */
export function canRemoveQueryTopic(actor: Actor | null): boolean {
  return canUseAdminPanel(actor);
}

/** Approve or reject an application: an admin, for a pending member or ambassador. */
export function canReviewApplication(
  actor: Actor | null,
  applicant: { readonly role: UserRole; readonly status: UserStatus },
): boolean {
  return canUseAdminPanel(actor) && applicant.status === 'pending' && applicant.role !== 'admin';
}

/** A user whose role an admin may change: id, role and status are what count. */
type RoleChangeTarget = Pick<Actor, 'id' | 'role' | 'status'>;

/** Promote an approved member to ambassador: another approved admin only. */
export function canPromoteToAmbassador(actor: Actor | null, target: RoleChangeTarget): boolean {
  return canChangeRole(actor, target) && target.role === 'member';
}

/** Demote an approved ambassador to member: another approved admin only. */
export function canDemoteToMember(actor: Actor | null, target: RoleChangeTarget): boolean {
  return canChangeRole(actor, target) && target.role === 'ambassador';
}

/**
 * Edit one's own profile (everything from the application except email, phone and role):
 * any approved account, with no approval. Pending and rejected applicants change their
 * answers only by (re)applying.
 */
export function canEditProfile(actor: Actor | null): boolean {
  return isApproved(actor);
}

/** Add a category, or rename or recolour one: approved admins. Categories are never deleted. */
export function canManageCategories(actor: Actor | null): boolean {
  return canUseAdminPanel(actor);
}

/** Upload, replace or remove one's own profile photo: any approved account. */
export function canChangeAvatar(actor: Actor | null): boolean {
  return isApproved(actor);
}

/** Ask an admin to change one's categories: approved ambassadors only. */
export function canRequestCategoryChange(actor: Actor | null): boolean {
  return isApproved(actor) && actor.role === 'ambassador';
}

/** Approve or reject an ambassador's category change request: an admin, while it waits. */
export function canReviewCategoryRequest(
  actor: Actor | null,
  request: { readonly status: string },
): boolean {
  return canUseAdminPanel(actor) && request.status === 'pending';
}

/** Hear about the admin queues (applications and category requests waiting): admins. */
export function seesAdminQueues(actor: Actor | null): boolean {
  return canUseAdminPanel(actor);
}

/** Send a new application after a rejection. Admins are never applicants. */
export function canReapply(actor: Actor | null): boolean {
  return actor?.status === 'rejected' && actor.role !== 'admin';
}

function canChangeRole(actor: Actor | null, target: RoleChangeTarget): boolean {
  return (
    actor !== null &&
    canUseAdminPanel(actor) &&
    actor.id !== target.id &&
    target.status === 'approved'
  );
}

/** Admins everywhere; ambassadors where any of the categories is one of their own. */
function hasCategoryPower(actor: ScopedActor, categoryIds: readonly string[]): boolean {
  if (actor.role === 'admin') return true;
  if (actor.role !== 'ambassador') return false;
  return categoryIds.some((id) => actor.categoryIds.includes(id));
}
