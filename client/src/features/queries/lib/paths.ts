/** URL builders for Queries. The route patterns live in app/routes.ts. */

import type { QueryStatus, QueryVisibility } from '../model/types';

export const QUERIES_PATH = '/queries';

/** The Public and Private tabs of a topic. */
export type QueriesTab = QueryVisibility;

export interface QueriesView {
  tab: QueriesTab;
  topicId: string;
  /** One status, or both (null). */
  status?: QueryStatus | null;
}

/** Query params of a list; absent ones mean the defaults (the Public tab). */
export const VIEW_PARAMS = { tab: 'tab', status: 'status' } as const;

export const queryPath = (id: string) => `${QUERIES_PATH}/${encodeURIComponent(id)}`;

/** A topic's page, showing a tab of its queries. */
export function queriesPath({ tab, topicId, status = null }: QueriesView): string {
  const params = new URLSearchParams();
  if (tab === 'private') params.set(VIEW_PARAMS.tab, tab);
  if (status) params.set(VIEW_PARAMS.status, status);
  const path = `${QUERIES_PATH}/topic/${encodeURIComponent(topicId)}`;
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}
