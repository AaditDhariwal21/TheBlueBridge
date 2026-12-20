import { useCallback } from 'react';

import {
  getSnapshot,
  setQueryData,
  updateQueriesWhere,
  updateQueryData,
} from '../../../lib/queryCache';
import { usePagedList, type ListData, type PagedList } from '../../../lib/usePagedList';
import { useQuery } from '../../../lib/useQuery';
import { useAuth } from '../../auth/authContext';
import type { Comment } from '../../blogs/model/types';
import type { ItemStatus, ThreadResult } from '../../blogs/state/hooks';
import * as api from '../api';
import type { QueriesView } from '../lib/paths';
import type {
  NewQueryInput,
  NewTopicInput,
  Query,
  QueryActivityItem,
  QueryStatus,
  QueryTopic,
  QueryVisibility,
} from '../model/types';

/**
 * The only way UI components read or change Queries data, through the app's query cache
 * (lib/queryCache.ts): shown at once when cached, loaded again on every mount and when the tab
 * regains focus, and updated in place by the actions here.
 *
 * Lists and threads are cached per viewer (the key starts with their id), on top of the cache
 * being cleared whenever the signed-in user changes (AuthProvider): what one account may see is
 * never shown to another, not even for a frame.
 */

const KEYS = {
  topics: (viewer: string) => `queries/topics/${viewer}`,
  listPrefix: (viewer: string) => `queries/list/${viewer}/`,
  list: (viewer: string, tab: QueryVisibility, topicId: string, status: QueryStatus | null) =>
    `queries/list/${viewer}/${tab}?topic=${topicId}&status=${status ?? ''}`,
  thread: (viewer: string, id: string) => `queries/thread/${viewer}/${id}`,
  myActivity: (viewer: string) => `me/${viewer}/queries`,
  memberActivity: (id: string) => `members/${id}/queries`,
};

export const QUERIES_PAGE_SIZE = 10;

/** Who is looking, for cache keys (Queries are for signed-in people only). */
function useViewer(): { key: string } {
  const { state } = useAuth();
  return { key: state.status === 'signedIn' ? state.me.id : 'visitor' };
}

/** Keeps a topic's counts in step when a query is asked (1) or removed (-1). */
function countQuery(viewer: string, query: Query, change: 1 | -1): void {
  updateQueryData<QueryTopic[]>(KEYS.topics(viewer), (topics) =>
    topics.map((topic) => {
      if (topic.id !== query.topic.id) return topic;
      if (query.visibility === 'public') {
        return { ...topic, publicCount: Math.max(0, topic.publicCount + change) };
      }
      return { ...topic, privateCount: Math.max(0, topic.privateCount + change) };
    }),
  );
}

/** The filters a cached list was loaded with, read back from its key. */
function filtersOf(key: string) {
  const [path = '', search = ''] = key.split('?');
  const params = new URLSearchParams(search);
  return {
    tab: path.slice(path.lastIndexOf('/') + 1) as QueryVisibility,
    topicId: params.get('topic') ?? '',
    status: params.get('status') ?? '',
  };
}

/** Whether a query belongs in a list loaded with these filters. */
const belongs = (query: Query, key: string) => {
  const { tab, topicId, status } = filtersOf(key);
  return (
    query.visibility === tab &&
    topicId === query.topic.id &&
    (status === '' || status === query.status)
  );
};

/**
 * Puts a changed query into every cached list of this viewer. One just answered stays in an
 * "Unanswered" list, with its new status, until that list next loads, so it doesn't vanish from
 * under the person answering it.
 */
function updateLists(viewer: string, query: Query): void {
  const prefix = KEYS.listPrefix(viewer);
  updateQueriesWhere<ListData<Query>>(
    (key) => key.startsWith(prefix),
    (list) => ({ ...list, items: list.items.map((q) => (q.id === query.id ? query : q)) }),
  );
}

function removeFromLists(viewer: string, matches: (query: Query) => boolean): void {
  updateQueriesWhere<ListData<Query>>(
    (key) => key.startsWith(KEYS.listPrefix(viewer)),
    (list) => ({ ...list, items: list.items.filter((q) => !matches(q)) }),
  );
}

/* ------------------------------------------------------------------- topics */

const NO_TOPICS: QueryTopic[] = [];

export function useQueryTopics(): {
  topics: QueryTopic[];
  status: 'loading' | 'ready' | 'error';
  retry: () => void;
} {
  const viewer = useViewer();
  const { data, status, retry } = useQuery(KEYS.topics(viewer.key), api.listTopics);
  return { topics: data ?? NO_TOPICS, status, retry };
}

/** Admins. Rejects on failure, e.g. 409 when the category already has a topic. */
export function useStartTopic(): (input: NewTopicInput) => Promise<QueryTopic> {
  const viewer = useViewer();
  return useCallback(
    async (input) => {
      const topic = await api.startTopic(input);
      updateQueryData<QueryTopic[]>(KEYS.topics(viewer.key), (topics) => [
        ...topics.filter((t) => t.id !== topic.id),
        topic,
      ]);
      return topic;
    },
    [viewer.key],
  );
}

/** Admins: removes a topic with every query in it. Rejects on failure. */
export function useRemoveTopic(): (id: string, reason: string | null) => Promise<void> {
  const viewer = useViewer();
  return useCallback(
    async (id, reason) => {
      await api.removeTopic(id, reason);
      updateQueryData<QueryTopic[]>(KEYS.topics(viewer.key), (topics) =>
        topics.filter((t) => t.id !== id),
      );
      removeFromLists(viewer.key, (query) => query.topic.id === id);
    },
    [viewer.key],
  );
}

/* -------------------------------------------------------------------- lists */

/** A topic's tab with its status filter, newest first, a page at a time. */
export function useQueryList({ tab, topicId, status = null }: QueriesView): PagedList<Query> {
  const viewer = useViewer();
  const fetchPage = useCallback(
    (cursor: string | null, limit: number, signal: AbortSignal) =>
      api.listQueries({ visibility: tab, topicId, status, cursor, limit }, signal),
    [tab, topicId, status],
  );
  return usePagedList(KEYS.list(viewer.key, tab, topicId, status), fetchPage, {
    pageSize: QUERIES_PAGE_SIZE,
  });
}

/** Asks a query; it shows at once in the lists it belongs to. Rejects on failure. */
export function useAskQuery(): (input: NewQueryInput) => Promise<Query> {
  const viewer = useViewer();
  return useCallback(
    async (input) => {
      const query = await api.askQuery(input);
      setQueryData(KEYS.thread(viewer.key, query.id), { query, replies: [] });
      countQuery(viewer.key, query, 1);
      updateQueriesWhere<ListData<Query>>(
        (key) => key.startsWith(KEYS.listPrefix(viewer.key)) && belongs(query, key),
        (list) => ({ ...list, items: [query, ...list.items.filter((q) => q.id !== query.id)] }),
      );
      return query;
    },
    [viewer.key],
  );
}

/** Moderators: removes a query with its thread. Rejects on failure. */
export function useRemoveQuery(): (query: Query) => Promise<void> {
  const viewer = useViewer();
  return useCallback(
    async (query) => {
      await api.removeQuery(query.id);
      setQueryData(KEYS.thread(viewer.key, query.id), null);
      removeFromLists(viewer.key, (q) => q.id === query.id);
      countQuery(viewer.key, query, -1);
    },
    [viewer.key],
  );
}

/* ------------------------------------------------------------------ a query */

export interface QueryPageResult {
  query: Query | undefined;
  status: ItemStatus;
  retry: () => void;
  /** Its answers and replies, for the thread view. */
  thread: ThreadResult;
}

const NO_REPLIES: Comment[] = [];

/** Answered = a live reply by someone other than the asker (as the database decides it). */
function statusOf(replies: readonly Comment[]): QueryStatus {
  return replies.some((r) => !r.removed && !r.byAsker) ? 'answered' : 'unanswered';
}

/** A query with its thread; `missing` when it doesn't exist or the viewer may not see it. */
export function useQueryPage(id: string): QueryPageResult {
  const viewer = useViewer();
  const key = KEYS.thread(viewer.key, id);
  const loaded = useQuery(key, (signal) => api.getQueryThread(id, signal));
  const data = loaded.data;

  /** Applies a change to the cached thread and keeps the query's status and count in step. */
  const change = useCallback(
    (update: (replies: Comment[]) => Comment[], delta: number) => {
      const current = getSnapshot(key).data as api.QueryThread | null | undefined;
      if (!current) return;
      const replies = update(current.replies);
      const query = {
        ...current.query,
        replyCount: Math.max(0, current.query.replyCount + delta),
        status: statusOf(replies),
      };
      setQueryData(key, { query, replies });
      updateLists(viewer.key, query);
    },
    [key, viewer.key],
  );

  const post = useCallback(
    async (parentId: string | null, body: string) => {
      const reply = await api.replyToQuery(id, { parentId, body });
      change((replies) => [...replies, reply], 1);
      return reply;
    },
    [id, change],
  );

  const remove = useCallback(
    async (replyId: string) => {
      await api.removeReply(id, replyId);
      const wasLive = data?.replies.some((r) => r.id === replyId && !r.removed) ?? false;
      // Like the API: a removed reply keeps no text or author.
      change(
        (replies) =>
          replies.map((r) =>
            r.id === replyId
              ? {
                  ...r,
                  removed: true,
                  body: null,
                  author: null,
                  authorRole: null,
                  byAsker: false,
                }
              : r,
          ),
        wasLive ? -1 : 0,
      );
    },
    [id, change, data],
  );

  const status: ItemStatus = loaded.status !== 'ready' ? loaded.status : data ? 'ready' : 'missing';
  return {
    query: data?.query,
    status,
    retry: loaded.retry,
    thread: {
      comments: data?.replies ?? NO_REPLIES,
      status: loaded.status,
      retry: loaded.retry,
      post,
      remove,
    },
  };
}

/* ----------------------------------------------------------------- activity */

const ACTIVITY_PAGE_SIZE = 5;
/** On someone's profile: a glimpse first, then full pages on "Show more". */
const PROFILE_FIRST_PAGE = 2;

const fetchMyActivity = (cursor: string | null, limit: number, signal: AbortSignal) =>
  api.listMyActivity({ cursor, limit }, signal);

/**
 * What the signed-in person asked and replied, newest first, their private queries included
 * (cached under their id).
 */
export function useMyQueryActivity(): PagedList<QueryActivityItem> {
  const viewer = useViewer();
  return usePagedList(KEYS.myActivity(viewer.key), fetchMyActivity, {
    pageSize: ACTIVITY_PAGE_SIZE,
  });
}

/** Someone's public queries and replies, for their profile (the API sends nothing private). */
export function useMemberQueryActivity(authorId: string): PagedList<QueryActivityItem> {
  const fetchPage = useCallback(
    (cursor: string | null, limit: number, signal: AbortSignal) =>
      api.listMemberActivity({ authorId, cursor, limit }, signal),
    [authorId],
  );
  return usePagedList(KEYS.memberActivity(authorId), fetchPage, {
    pageSize: ACTIVITY_PAGE_SIZE,
    firstPageSize: PROFILE_FIRST_PAGE,
  });
}
