import type { ColumnType, Generated, GeneratedAlways, Kysely } from 'kysely';

import type { CategoryColor } from '../../../shared/categories.ts';
import type { RichDoc } from '../lib/richText.ts';

export type { CategoryColor };

/**
 * Kysely's view of the database. Hand-maintained: the SQL migrations in
 * ./migrations are the source of truth, and this file must match them.
 * Column names stay snake_case here; repositories map rows to camelCase DTOs.
 */

export type UserRole = 'member' | 'ambassador' | 'admin';
export type UserStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
/** Who can see a query (0018). Chosen when it is asked; never changes. */
export type QueryVisibility = 'public' | 'private';
/** Kept by the database (0018): answered while a live reply by someone else exists. */
export type QueryStatus = 'unanswered' | 'answered';

export const USER_ROLES = ['member', 'ambassador', 'admin'] as const satisfies UserRole[];
export const USER_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'suspended',
] as const satisfies UserStatus[];
export const QUERY_VISIBILITIES = ['public', 'private'] as const satisfies QueryVisibility[];
export const QUERY_STATUSES = ['unanswered', 'answered'] as const satisfies QueryStatus[];

/**
 * What the API records in the admin action log (admin_action_logs_action_check). Entries
 * written before 0018 may hold LEGACY_ADMIN_ACTIONS instead (features/adminLog reads them
 * under the current names).
 */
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
  | 'query_topic_deleted'
  | 'category_created'
  | 'category_renamed'
  | 'category_recoloured'
  | 'profile_edited';
export const ADMIN_ACTIONS = [
  'member_approved',
  'ambassador_approved',
  'member_rejected',
  'ambassador_rejected',
  'member_promoted',
  'ambassador_demoted',
  'category_request_approved',
  'category_request_rejected',
  'query_topic_created',
  'query_topic_deleted',
  'category_created',
  'category_renamed',
  'category_recoloured',
  'profile_edited',
] as const satisfies AdminAction[];
export type AdminTargetType = 'user' | 'query_topic' | 'category';

/**
 * What a role change altered, kept with its log entry (admin_action_logs.details, 0014): the
 * categories given (promotion) or removed (demotion) and the hours offered, as they were named
 * at the time.
 */
export interface RoleChangeDetails {
  fromRole: UserRole;
  toRole: UserRole;
  categories: { id: string; name: string }[];
  weeklyHours: { code: string; label: string } | null;
}

/**
 * What a category change request asked for, kept with the log entry of its decision
 * (admin_action_logs.details, 0016): her categories before and the requested set, named as
 * they were at the time.
 */
export interface CategoryChangeDetails {
  requestId: string;
  from: { id: string; name: string }[];
  to: { id: string; name: string }[];
}

/**
 * A category's colour when it was created, or what a rename or recolour changed (0019): the
 * name or colour before and after.
 */
export type CategoryEditDetails = { color: CategoryColor } | { from: string; to: string };

/**
 * What `admin_action_logs.details` holds: a role change, a category request, a category
 * created, renamed or recoloured, or nothing.
 */
export type AdminActionDetails = RoleChangeDetails | CategoryChangeDetails | CategoryEditDetails;

export type CategoryRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

/** What a notification reports (notifications_type_check, 0017 and 0018). */
export type NotificationType =
  | 'blog_comment'
  | 'comment_reply'
  | 'new_query'
  | 'new_private_query'
  | 'query_reply'
  | 'answer_reply'
  | 'application_approved'
  | 'application_rejected'
  | 'promoted'
  | 'demoted'
  | 'category_request_approved'
  | 'category_request_rejected'
  | 'pending_profiles'
  | 'pending_category_requests';
export const NOTIFICATION_TYPES = [
  'blog_comment',
  'comment_reply',
  'new_query',
  'new_private_query',
  'query_reply',
  'answer_reply',
  'application_approved',
  'application_rejected',
  'promoted',
  'demoted',
  'category_request_approved',
  'category_request_rejected',
  'pending_profiles',
  'pending_category_requests',
] as const satisfies NotificationType[];

export interface CategoriesTable {
  cat_id: Generated<string>;
  cat_name: string;
  color: CategoryColor;
}

export interface UsersTable {
  user_id: string;
  name: string;
  phone_number: string;
  occupation: string;
  role: UserRole;
  status: Generated<UserStatus>;
  /** Never written by the API (0001); profile photos use avatar_key. */
  avatar_url: string | null;
  /** The profile photo's object key in R2 (0015); null when there is none. */
  avatar_key: string | null;
  referral_code_id: string | null;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  /** The latest approval or rejection note (0012); null when there is none. */
  review_note: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  /** 0 admin, 1 ambassador, 2 member: the member directory's order (0008). */
  role_rank: GeneratedAlways<number>;
  /*
   * The application (0013). Null for users who joined before it existed; the API requires
   * them on every new application.
   */
  maiden_name: string | null;
  city: string | null;
  state: string | null;
  /** ISO 3166-1 alpha-2. */
  country_code: string | null;
  school_pass_year: number | null;
  school_name: string | null;
  /** A year such as "2012", or "NA". */
  college_pass_year: string | null;
  college_name: string | null;
  highest_degree: string | null;
  profession: string | null;
  linkedin_url: string | null;
  journey_stage_id: number | null;
  journey_stage_other: string | null;
  connection_other: string | null;
  join_reason_other: string | null;
  /** Ambassadors only. */
  weekly_hours_id: number | null;
}

export interface ReferralCodesTable {
  referral_code_id: Generated<string>;
  user_id: string;
  code: string;
  created_at: Generated<Date>;
}

export interface BlogsTable {
  blog_id: Generated<string>;
  user_id: string;
  /**
   * Expand/contract (0018): rows of type 'query' are legacy query containers, copied into the
   * Queries tables and kept only for the previous backend until the contract step drops them
   * and this column. The API never writes it (the default is 'discussion') and reads
   * discussions only.
   */
  type: ColumnType<'discussion' | 'query', never, never>;
  title: string;
  /** Plain text; for formatted blogs, derived from `content`. */
  body: string;
  /** jsonb: written as a JSON string, read back parsed. */
  content: ColumnType<RichDoc | null, string | null, string | null>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  deleted_at: Date | null;
  deleted_by: string | null;
  /** tsvector of title (weight A) and body (B), for Feed search (0009). Read as text. */
  search_vector: GeneratedAlways<string>;
}

export interface CommentsTable {
  comment_id: Generated<string>;
  blog_id: string;
  /** Null only once a deleted comment has been scrubbed by the purge (0011). */
  user_id: string | null;
  parent_comment_id: string | null;
  /** Null only once a deleted comment has been scrubbed by the purge (0011). */
  body: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  deleted_at: Date | null;
  deleted_by: string | null;
}

/** A topic of Queries: one live per category at a time, started by an admin (0018). */
export interface QueryTopicsTable {
  topic_id: Generated<string>;
  /** Never changes (query_topics_category_immutable). */
  cat_id: string;
  title: string;
  description: string;
  created_by: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  deleted_at: Date | null;
  deleted_by: string | null;
}

/**
 * A query (0018). Visibility, anonymity, topic and author never change (queries_*_immutable).
 */
export interface QueriesTable {
  query_id: Generated<string>;
  topic_id: ColumnType<string, string, never>;
  user_id: ColumnType<string, string, never>;
  visibility: ColumnType<QueryVisibility, QueryVisibility, never>;
  /**
   * Asked anonymously (0020): public queries only (queries_anonymous_public_check). Who asked,
   * and who wrote the asker's follow-ups, is never sent to anyone else (queries.repository.ts).
   */
  is_anonymous: ColumnType<boolean, boolean | undefined, never>;
  /** Written only by the database's triggers. */
  status: ColumnType<QueryStatus, never, never>;
  body: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  deleted_at: Date | null;
  deleted_by: string | null;
}

/** An answer or follow-up under a query, threaded like comments (0018). */
export interface QueryRepliesTable {
  reply_id: Generated<string>;
  query_id: ColumnType<string, string, never>;
  parent_reply_id: ColumnType<string | null, string | null, never>;
  /** Null only once a deleted reply has been scrubbed by the purge. */
  user_id: string | null;
  /** Null only once a deleted reply has been scrubbed by the purge. */
  body: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  deleted_at: Date | null;
  deleted_by: string | null;
}

export interface BlogsCategoriesTable {
  blog_id: string;
  cat_id: string;
}

export interface UserCategoriesTable {
  user_id: string;
  cat_id: string;
}

/** A profile option set (0013): jodhpur_connections, journey_stages, join_reasons, weekly_hours_options. */
interface OptionColumns {
  code: string;
  label: string;
  sort_order: number;
  active: Generated<boolean>;
}

export interface JodhpurConnectionsTable extends OptionColumns {
  connection_id: GeneratedAlways<number>;
}
export interface JourneyStagesTable extends OptionColumns {
  journey_stage_id: GeneratedAlways<number>;
}
export interface JoinReasonsTable extends OptionColumns {
  join_reason_id: GeneratedAlways<number>;
}
export interface WeeklyHoursOptionsTable extends OptionColumns {
  weekly_hours_id: GeneratedAlways<number>;
}

export interface UserJodhpurConnectionsTable {
  user_id: string;
  connection_id: number;
}

export interface UserJoinReasonsTable {
  user_id: string;
  join_reason_id: number;
}

/** One run of public.purge_soft_deleted() (0011). Written only by that function. */
export interface PurgeRunsTable {
  run_id: GeneratedAlways<string>;
  started_at: Date;
  finished_at: Date;
  cutoff: Date;
  blogs_deleted: number;
  blog_comments_deleted: number;
  comments_deleted: number;
  comments_scrubbed: number;
  /** 0018. */
  query_topics_deleted: number;
  queries_deleted: number;
  query_replies_deleted: number;
  query_replies_scrubbed: number;
  complete: boolean;
}

/** Append-only (0007): every column is insert-only, so an update does not type-check. */
type InsertOnly<T> = ColumnType<T, T, never>;

/**
 * The activity log: admins' actions, and members' own profile edits (0021). Append-only.
 */
export interface AdminActionLogsTable {
  log_id: ColumnType<string, string | undefined, never>;
  /** Who acted: an admin, or for profile_edited the person who edited (also the target). */
  admin_id: InsertOnly<string>;
  action: InsertOnly<AdminAction>;
  target_type: InsertOnly<AdminTargetType>;
  /** A plain id, deliberately not a foreign key (see the migration). */
  target_id: InsertOnly<string>;
  /** The target's name or title when the action happened. */
  target_label: InsertOnly<string>;
  reason: InsertOnly<string | null>;
  /** Role changes (0014), category requests (0016) and categories (0019); jsonb, written as a JSON string. */
  details: ColumnType<AdminActionDetails | null, string | null | undefined, never>;
  created_at: ColumnType<Date, Date | undefined, never>;
}

/** An ambassador's request to change her categories (0016). */
export interface CategoryChangeRequestsTable {
  request_id: Generated<string>;
  user_id: string;
  status: Generated<CategoryRequestStatus>;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  review_note: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

/** The complete set of categories a request asks for (1 to 3). */
export interface CategoryChangeRequestCategoriesTable {
  request_id: string;
  cat_id: string;
}

/** In-app notifications (0017; query targets 0018). One target column per type. */
export interface NotificationsTable {
  notification_id: Generated<string>;
  recipient_id: string;
  type: NotificationType;
  actor_id: string | null;
  blog_id: string | null;
  comment_id: string | null;
  category_request_id: string | null;
  topic_id: string | null;
  query_id: string | null;
  reply_id: string | null;
  count: Generated<number>;
  read_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

/**
 * Supabase Auth's users (schema auth), read-only. The API reads email from here to show
 * profiles and never copies it into public.
 */
export interface AuthUsersTable {
  id: ColumnType<string, never, never>;
  email: ColumnType<string | null, never, never>;
}

export interface Database {
  categories: CategoriesTable;
  users: UsersTable;
  referral_codes: ReferralCodesTable;
  blogs: BlogsTable;
  comments: CommentsTable;
  blogs_categories: BlogsCategoriesTable;
  query_topics: QueryTopicsTable;
  queries: QueriesTable;
  query_replies: QueryRepliesTable;
  user_categories: UserCategoriesTable;
  admin_action_logs: AdminActionLogsTable;
  jodhpur_connections: JodhpurConnectionsTable;
  journey_stages: JourneyStagesTable;
  join_reasons: JoinReasonsTable;
  weekly_hours_options: WeeklyHoursOptionsTable;
  user_jodhpur_connections: UserJodhpurConnectionsTable;
  user_join_reasons: UserJoinReasonsTable;
  purge_runs: PurgeRunsTable;
  category_change_requests: CategoryChangeRequestsTable;
  category_change_request_categories: CategoryChangeRequestCategoriesTable;
  notifications: NotificationsTable;
  'auth.users': AuthUsersTable;
}

/** A connection or an open transaction; repositories accept either. */
export type Db = Kysely<Database>;
