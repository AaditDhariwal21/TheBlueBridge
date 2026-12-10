import { Link } from 'react-router';

import { cn } from '../../../lib/cn';
import { CARD_LINK, CARD_TITLE, LINK_CARD } from '../../blogs/components/shared/cardClasses';
import { CardByline, CardFooter } from '../../blogs/components/shared/FeedCard';
import { CommentIcon } from '../../blogs/components/shared/Icons';
import { plural, summarise } from '../../blogs/lib/text';
import { queryPath } from '../lib/paths';
import type { Query } from '../model/types';
import { StatusBadge, VisibilityBadge } from './QueryBadges';

/** About as much of the question as three lines hold; all of it is on its page. */
const PREVIEW_LENGTH = 280;

/** A query in its topic, like a blog in the feed: who asked, the question, how many replies. */
export function QueryCard({ query }: { query: Query }) {
  const titleId = `query-${query.id}-title`;
  return (
    <article aria-labelledby={titleId} className={LINK_CARD}>
      <CardByline author={query.author} createdAt={query.createdAt} role={query.author.role} />
      <h2 id={titleId} className={cn(CARD_TITLE, 'line-clamp-3 text-lg leading-snug text-pretty')}>
        <Link to={queryPath(query.id)} className={CARD_LINK}>
          {summarise(query.body, PREVIEW_LENGTH)}
        </Link>
      </h2>
      <CardFooter
        meta={
          <span className="inline-flex items-center gap-1">
            <CommentIcon />
            {plural(query.replyCount, 'reply', 'replies')}
          </span>
        }
      >
        <StatusBadge status={query.status} />
        <VisibilityBadge visibility={query.visibility} quiet />
      </CardFooter>
    </article>
  );
}
