import type { Role, Status } from './types';

/**
 * Client mirror of server/src/policies/permissions.ts, used only to decide
 * which controls to show. The API enforces the real rules; keep the two in
 * step when a rule changes.
 */

export interface Actor {
  readonly id: string;
  readonly role: Role;
  readonly status: Status;
  /** The actor's own categories (ambassadors: 1 to 3; everyone else: none). */
  readonly categoryIds: readonly string[];
}

function isApproved(actor: Actor | null): actor is Actor {
  return actor?.status === 'approved';
}

export function canWriteBlog(actor: Actor | null): boolean {
  return isApproved(actor);
}

export function canComment(actor: Actor | null): boolean {
  return isApproved(actor);
}

/** Ask a query, public or private, in any topic: any approved account. */
export function canAskQuery(actor: Actor | null): boolean {
  return isApproved(actor);
}

/** What the query rules need to know about a query. */
export interface QueryAccess {
  readonly authorId: string;
  /** Its topic's category. */
  readonly categoryId: string;
  readonly visibility: 'public' | 'private';
}

/**
 * See a query with its answers: everyone signed in for a public one. A private one: its author, the
 * approved ambassadors of its topic's category, and approved admins.
 */
export function canViewQuery(actor: Actor | null, query: QueryAccess): boolean {
  if (actor === null) return false;
  if (query.visibility === 'public') return true;
  if (actor.id === query.authorId) return true;
  return isApproved(actor) && hasCategoryPower(actor, [query.categoryId]);
}

/** Answer a query or reply in its thread: its author, the topic's ambassadors, admins. */
export function canReplyToQuery(actor: Actor | null, query: QueryAccess): boolean {
  if (!isApproved(actor) || !canViewQuery(actor, query)) return false;
  return actor.id === query.authorId || hasCategoryPower(actor, [query.categoryId]);
}

/** Remove a query or any reply under it: the topic's ambassadors and admins. */
export function canModerateQuery(actor: Actor | null, query: QueryAccess): boolean {
  return (
    isApproved(actor) && canViewQuery(actor, query) && hasCategoryPower(actor, [query.categoryId])
  );
}

/** Remove a blog, or a comment on a blog tagged with these categories. */
export function canModerate(actor: Actor | null, categoryIds: readonly string[]): boolean {
  return isApproved(actor) && hasCategoryPower(actor, categoryIds);
}

/** The admin panel (/adminpanel): approved admins only. */
export function canUseAdminPanel(actor: Pick<Actor, 'role' | 'status'> | null): boolean {
  return actor?.status === 'approved' && actor.role === 'admin';
}

/** Start a topic of Queries (one live per category). Admins only. */
export function canStartQueryTopic(actor: Actor | null): boolean {
  return canUseAdminPanel(actor);
}

/** Remove a topic with every query in it. Admins only; ambassadors moderate inside it. */
export function canRemoveQueryTopic(actor: Actor | null): boolean {
  return canUseAdminPanel(actor);
}

/** Approve or reject an application: an admin, for a pending member or ambassador. */
export function canReviewApplication(
  actor: Pick<Actor, 'role' | 'status'> | null,
  applicant: { readonly role: Role; readonly status: Status },
): boolean {
  return canUseAdminPanel(actor) && applicant.status === 'pending' && applicant.role !== 'admin';
}

interface RoleChangeTarget {
  readonly id: string;
  readonly role: Role;
  readonly status: Status;
}

/** Promote an approved member to ambassador: another approved admin only. */
export function canPromoteToAmbassador(
  actor: Pick<Actor, 'id' | 'role' | 'status'> | null,
  target: RoleChangeTarget,
): boolean {
  return canChangeRole(actor, target) && target.role === 'member';
}

/** Demote an approved ambassador to member: another approved admin only. */
export function canDemoteToMember(
  actor: Pick<Actor, 'id' | 'role' | 'status'> | null,
  target: RoleChangeTarget,
): boolean {
  return canChangeRole(actor, target) && target.role === 'ambassador';
}

function canChangeRole(
  actor: Pick<Actor, 'id' | 'role' | 'status'> | null,
  target: RoleChangeTarget,
): boolean {
  return (
    actor !== null &&
    canUseAdminPanel(actor) &&
    actor.id !== target.id &&
    target.status === 'approved'
  );
}

/** Upload, replace or remove one's own profile photo: any approved account. */
export function canChangeAvatar(actor: Pick<Actor, 'status'> | null): boolean {
  return actor?.status === 'approved';
}

/** Edit one's own profile (no review): approved accounts. Mirrors the server's canEditProfile. */
export function canEditProfile(actor: Pick<Actor, 'status'> | null): boolean {
  return actor?.status === 'approved';
}

/** Ask an admin to change one's categories: approved ambassadors only. */
export function canRequestCategoryChange(actor: Pick<Actor, 'role' | 'status'> | null): boolean {
  return actor?.status === 'approved' && actor.role === 'ambassador';
}

/** Send a new application after a rejection. Admins are never applicants. */
export function canReapply(actor: Pick<Actor, 'role' | 'status'> | null): boolean {
  return actor?.status === 'rejected' && actor.role !== 'admin';
}

/** Admins everywhere; ambassadors where any of the categories is one of their own. */
function hasCategoryPower(actor: Actor, categoryIds: readonly string[]): boolean {
  if (actor.role === 'admin') return true;
  return actor.role === 'ambassador' && categoryIds.some((id) => actor.categoryIds.includes(id));
}
