import type { Role, Status } from '../auth/types';
import type { MemberProfile, MemberSummary } from '../members/types';
import type { ReferralsDto } from '../referrals/types';

/** Shapes returned by /api/admin (server/src/features/members and adminLog). */

export interface PendingCounts {
  total: number;
  members: number;
  ambassadors: number;
}

/** GET /api/admin/overview: what waits for a decision. */
export interface AdminOverview {
  pending: PendingCounts;
  categoryRequests: { pending: number };
}

export interface AdminMemberSummary extends MemberSummary {
  status: Status;
}

export interface AdminMember {
  member: MemberProfile & {
    status: Status;
    reviewedAt: string | null;
    /** The latest decision's note, as she sees it ("Message from the Blue Bridge team"). */
    reviewNote: string | null;
  };
  /** Every logged decision and role change about her, newest first, with the admin and the note. */
  history: AdminActionEntry[];
  referredBy: { id: string; name: string; role: Role } | null;
  /** The people who joined with their code: the first page and the total. */
  referrals: ReferralsDto;
}

export type MemberStatusFilter = 'pending' | 'approved' | 'rejected';

export interface MemberFilters {
  q: string;
  status: MemberStatusFilter | null;
  role: Role | null;
}

export type AdminAction =
  | 'member_approved'
  | 'ambassador_approved'
  | 'member_rejected'
  | 'ambassador_rejected'
  | 'member_promoted'
  | 'ambassador_demoted'
  | 'category_request_approved'
  | 'category_request_rejected'
  | 'query_topic_created'
  | 'query_topic_deleted';

export interface AdminActionEntry {
  id: string;
  action: AdminAction;
  admin: { id: string; name: string };
  target: { type: 'user' | 'query_topic'; id: string; label: string };
  /** The note or reason the admin gave, if any. */
  reason: string | null;
  /**
   * Role changes: the roles, the categories given or removed, and the hours. Category
   * requests: her categories before and the set asked for. Else null.
   */
  details: RoleChangeDetails | CategoryChangeDetails | null;
  createdAt: string;
}

/** What a promotion or demotion changed, as named at the time. */
export interface RoleChangeDetails {
  fromRole: Role;
  toRole: Role;
  categories: { id: string; name: string }[];
  weeklyHours: { code: string; label: string } | null;
}

/** What a category change request asked for, as named when it was decided. */
export interface CategoryChangeDetails {
  requestId: string;
  from: { id: string; name: string }[];
  to: { id: string; name: string }[];
}

/** POST /api/admin/members/:id/promote */
export interface PromoteInput {
  categoryIds: string[];
  weeklyHours: string;
  note: string | null;
}
