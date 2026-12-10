import { Button } from '../../../components/ui/Button';
import { Skeleton } from '../../../components/ui/Skeleton';
import { StateMessage } from '../../../components/ui/StateMessage';
import { useQueryTopics } from '../state/hooks';
import { TopicCard } from './TopicCard';

/** Every topic as a card: the way into Queries, with loading, empty and error states. */
export function TopicBoard() {
  const { topics, status, retry } = useQueryTopics();

  if (status === 'error') {
    return (
      <StateMessage
        role="alert"
        title="Topics didn’t load"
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
  if (status === 'ready' && topics.length === 0) {
    return (
      <StateMessage title="No topics yet">
        Each category gets one. Started by admins, answered by its ambassadors.
      </StateMessage>
    );
  }
  return (
    <div aria-busy={status === 'loading' || undefined}>
      {status === 'loading' && <span className="sr-only">Loading topics…</span>}
      <ul className="grid gap-4 sm:grid-cols-2">
        {status === 'loading'
          ? [0, 1, 2, 3].map((i) => (
              <li key={i} className="border border-border bg-surface p-6">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="mt-4 h-6 w-2/3" />
                <Skeleton className="mt-4 h-3 w-full" />
                <Skeleton className="mt-8 h-3 w-24" />
              </li>
            ))
          : topics.map((topic) => (
              <li key={topic.id}>
                <TopicCard topic={topic} />
              </li>
            ))}
      </ul>
    </div>
  );
}
