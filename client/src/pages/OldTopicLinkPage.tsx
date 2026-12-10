import { Navigate, useParams } from 'react-router';

import { queriesPath } from '../features/queries/lib/paths';

/**
 * Links from before Queries had its own page (/blogs/query/:id, shared or bookmarked) open
 * that topic's queries: a topic kept its id when it moved. An unknown id shows every topic.
 */
export function OldTopicLinkPage() {
  const { topicId = '' } = useParams();
  return <Navigate to={queriesPath({ tab: 'public', topicId })} replace />;
}
