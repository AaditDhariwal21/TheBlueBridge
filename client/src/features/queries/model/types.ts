import type { Role } from '../../auth/types';
import type { User } from '../../blogs/model/types';
import type { Category } from '../../categories/types';

/**
 * Queries as the UI uses them: members ask, the ambassadors of the topic answer. A query is
 * public (everyone signed in) or private (only its author, the topic's ambassadors and admins),
 * chosen when it is asked and never changed. The HTTP layer (api.ts) maps API responses into
 * these shapes. Timestamps are ISO-8601 strings, as they arrive over the wire.
 */

export type QueryVisibility = 'public' | 'private';
export type QueryStatus = 'unanswered' | 'answered';

/** Where queries are asked: one topic per category, started by admins. */
export interface QueryTopic {
  id: string;
  title: string;
  description: string;
  category: Category;
  /** False while no approved ambassador covers its category (admins still answer). */
  hasAmbassadors: boolean;
  publicCount: number;
  /** The private queries in it the viewer may see. */
  privateCount: number;
  createdAt: string;
}

/** Someone who asked or answered, with their role, so answers show who answered. */
export interface QueryPerson extends User {
  role: Role;
}

/**
 * How an anonymous asker is shown, on her query and her replies under it: the API sends no
 * identity for them, to anyone (the asker learns a query is hers from `mine`).
 */
export const ANONYMOUS_AUTHOR = {
  id: 'anonymous',
  name: 'Anonymous',
  profession: '',
  avatarUrl: null,
  anonymous: true,
} as const satisfies User;

export interface Query {
  id: string;
  topic: { id: string; title: string; category: Category };
  visibility: QueryVisibility;
  status: QueryStatus;
  body: string;
  /** Who asked; null when asked anonymously (show ANONYMOUS_AUTHOR). */
  author: QueryPerson | null;
  /** Asked anonymously (public queries only); can't change. */
  anonymous: boolean;
  /** Asked by the viewer. */
  mine: boolean;
  createdAt: string;
  /** Live answers and replies under it. */
  replyCount: number;
}

/** An item of someone's Queries activity: a query they asked, or a reply they posted. */
export interface QueryActivityItem {
  kind: 'query' | 'reply';
  id: string;
  queryId: string;
  /** Her anonymous query, or her reply under one (only ever listed on her own account). */
  anonymous: boolean;
  body: string;
  createdAt: string;
  visibility: QueryVisibility;
  status: QueryStatus;
  category: Category;
}

export interface NewQueryInput {
  topicId: string;
  visibility: QueryVisibility;
  /** Public queries only. */
  anonymous: boolean;
  body: string;
}

export interface NewTopicInput {
  categoryId: string;
  title: string;
  description: string;
}
