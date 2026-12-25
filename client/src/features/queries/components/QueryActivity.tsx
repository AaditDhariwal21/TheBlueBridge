import { Link } from 'react-router';

import { ActivitySection } from '../../blogs/components/mine/MyActivity';
import { CategoryChip } from '../../blogs/components/shared/CategoryChip';
import { RelativeTime } from '../../blogs/components/shared/RelativeTime';
import { commentDomId } from '../../blogs/lib/paths';
import { QUERIES_PATH, queryPath } from '../lib/paths';
import type { QueryActivityItem } from '../model/types';
import { useMemberQueryActivity, useMyQueryActivity } from '../state/hooks';
import { AnonymousBadge, StatusBadge, VisibilityBadge } from './QueryBadges';

/** "My queries" on the account page: what the viewer asked and replied, private ones marked. */
export function MyQueries() {
  const list = useMyQueryActivity();
  return (
    <ActivitySection
      title="My queries"
      list={list}
      empty={
        <p>
          You haven’t asked or answered a query yet.{' '}
          <Link to={QUERIES_PATH} className="text-accent underline-offset-4 hover:underline">
            Go to Ask the Community
          </Link>
        </p>
      }
      renderItem={(item: QueryActivityItem) => <ActivityItem key={item.id} item={item} />}
    />
  );
}

/**
 * A member's queries and replies inside their profile panel: public ones only, whoever is
 * looking (private ones show on their own account page alone).
 */
export function MemberQueries({ authorId }: { authorId: string }) {
  const list = useMemberQueryActivity(authorId);
  return (
    <ActivitySection
      embedded
      title="Public queries and replies"
      list={list}
      empty={<p>No public queries or replies yet.</p>}
      renderItem={(item: QueryActivityItem) => <ActivityItem key={item.id} item={item} />}
    />
  );
}

function ActivityItem({ item }: { item: QueryActivityItem }) {
  const to =
    item.kind === 'query'
      ? queryPath(item.queryId)
      : `${queryPath(item.queryId)}#${commentDomId(item.id)}`;
  return (
    <li className="py-4">
      <p className="text-xs tracking-caps text-text-muted uppercase">
        {item.kind === 'query' ? 'Query' : 'Reply'}
      </p>
      <p className="mt-1 line-clamp-3 wrap-break-word whitespace-pre-line text-text">
        <Link to={to} className="decoration-accent-soft underline-offset-4 hover:underline">
          {item.body}
        </Link>
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-text-muted">
        <CategoryChip category={item.category} />
        <VisibilityBadge visibility={item.visibility} quiet />
        {item.anonymous && <AnonymousBadge />}
        {item.kind === 'query' && <StatusBadge status={item.status} />}
        <RelativeTime iso={item.createdAt} />
      </p>
    </li>
  );
}
