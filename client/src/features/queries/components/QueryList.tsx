import type { ReactNode } from 'react';

import { Button } from '../../../components/ui/Button';
import { LoadMoreButton } from '../../../components/ui/LoadMoreButton';
import { StateMessage } from '../../../components/ui/StateMessage';
import { FeedCardSkeleton } from '../../blogs/components/shared/FeedCard';
import type { QueriesView } from '../lib/paths';
import { useQueryList } from '../state/hooks';
import { QueryCard } from './QueryCard';

interface QueryListProps {
  view: QueriesView;
  /** Shown when nothing matches the view. */
  empty: { title: string; body: ReactNode };
}

/** A topic's queries with the chosen status, newest first, with every state. */
export function QueryList({ view, empty }: QueryListProps) {
  const list = useQueryList(view);
  const { items, status, retry } = list;
  const firstLoad = status === 'loading' && items.length === 0;

  if (status === 'error' && items.length === 0) {
    return (
      <StateMessage
        role="alert"
        headingLevel="h2"
        title="Queries didn’t load"
        action={
          <Button variant="subtle" onClick={retry}>
            Try again
          </Button>
        }
      >
        Check your connection and try again.
      </StateMessage>
    );
  }

  return (
    <div aria-busy={status === 'loading' || undefined}>
      {firstLoad ? (
        <div className="flex flex-col gap-5">
          <span className="sr-only">Loading queries…</span>
          {[0, 1, 2].map((i) => (
            <FeedCardSkeleton key={i} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <StateMessage headingLevel="h2" title={empty.title}>
          {empty.body}
        </StateMessage>
      ) : (
        <ul className="flex flex-col gap-5">
          {items.map((query) => (
            <li key={query.id}>
              <QueryCard query={query} />
            </li>
          ))}
        </ul>
      )}
      <LoadMoreButton list={list} failureMessage="Couldn’t load more queries." />
    </div>
  );
}
