import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';

import { Button } from '../../../components/ui/Button';
import { Skeleton } from '../../../components/ui/Skeleton';
import { StateMessage } from '../../../components/ui/StateMessage';
import { useToast } from '../../../components/ui/toast';
import { CategoryChip } from '../../blogs/components/shared/CategoryChip';
import { useCategories } from '../../categories/useCategories';
import { RemoveTopicDialog } from '../../queries/components/RemoveTopicDialog';
import { StartTopicDialog } from '../../queries/components/StartTopicDialog';
import { queriesPath } from '../../queries/lib/paths';
import type { QueryTopic } from '../../queries/model/types';
import { useQueryTopics } from '../../queries/state/hooks';

/**
 * Query topics, one per category: start one for a category that has none, or remove one with
 * every query in it. Uses the Queries section's cache, so the change shows there at once too.
 */
export function AdminQueryTopics() {
  const { topics, status, retry } = useQueryTopics();
  const categories = useCategories();
  const toast = useToast();
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);
  const [removing, setRemoving] = useState<QueryTopic | null>(null);

  const free = useMemo(() => {
    if (categories.status !== 'ready' || status !== 'ready') return null;
    const taken = new Set(topics.map((topic) => topic.category.id));
    return categories.categories.filter((category) => !taken.has(category.id));
  }, [categories, topics, status]);

  return (
    <section aria-labelledby="admin-query-topics-title">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="admin-query-topics-title" className="text-h2">
            Query topics
          </h2>
          <p className="mt-1 text-sm text-text-muted">
            The topics in Ask the Community, one per category. Any member asks, publicly or
            privately; the category’s ambassadors answer.
          </p>
        </div>
        {free !== null && free.length > 0 && (
          <Button
            onClick={() => {
              setStarting(true);
            }}
            aria-haspopup="dialog"
          >
            Start a topic
          </Button>
        )}
      </div>
      {free !== null && free.length === 0 && topics.length > 0 && (
        <p className="mt-3 text-sm text-text-muted">
          Every category has a topic. Remove one to start another in its category.
        </p>
      )}

      <div className="mt-6" aria-busy={status === 'loading' || undefined}>
        {status === 'error' && topics.length === 0 ? (
          <StateMessage
            role="alert"
            headingLevel="h3"
            title="Topics didn’t load"
            action={
              <Button variant="outline" onClick={retry}>
                Try again
              </Button>
            }
          >
            Check your connection and try again.
          </StateMessage>
        ) : status === 'ready' && topics.length === 0 ? (
          <StateMessage headingLevel="h3" title="No topics yet">
            Start one for a category and members can begin asking its ambassadors.
          </StateMessage>
        ) : topics.length === 0 ? (
          <div className="flex flex-col gap-3">
            <span className="sr-only">Loading topics…</span>
            {[0, 1, 2].map((i) => (
              <div key={i} className="border border-border bg-surface p-4">
                <Skeleton className="h-5 w-1/3" />
                <Skeleton className="mt-3 h-3 w-2/3" />
              </div>
            ))}
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {topics.map((topic) => (
              <li
                key={topic.id}
                className="flex flex-col gap-3 border border-border bg-surface p-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0">
                  <CategoryChip category={topic.category} />
                  <h3 className="mt-2 font-display text-h3 wrap-break-word">
                    <Link
                      to={queriesPath({ tab: 'public', topicId: topic.id })}
                      className="decoration-accent-soft underline-offset-4 hover:underline"
                    >
                      {topic.title}
                    </Link>
                  </h3>
                  <p className="mt-1 text-sm text-text-muted">{topic.description}</p>
                  {!topic.hasAmbassadors && (
                    <p className="mt-2 text-xs text-text-muted">
                      No ambassadors yet: no approved ambassador covers {topic.category.name}.
                    </p>
                  )}
                </div>
                <Button
                  variant="danger-outline"
                  onClick={() => {
                    setRemoving(topic);
                  }}
                  aria-haspopup="dialog"
                  className="shrink-0 self-start"
                >
                  Remove
                  <span className="sr-only"> {topic.title}</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <StartTopicDialog
        open={starting}
        categories={free ?? []}
        onClose={() => {
          setStarting(false);
        }}
        onStarted={(topic) => {
          setStarting(false);
          toast.success(`“${topic.title}” is open for queries.`, {
            action: {
              label: 'Open it',
              onClick: () => void navigate(queriesPath({ tab: 'public', topicId: topic.id })),
            },
          });
        }}
      />
      <RemoveTopicDialog
        topic={removing}
        onClose={() => {
          setRemoving(null);
        }}
      />
    </section>
  );
}
