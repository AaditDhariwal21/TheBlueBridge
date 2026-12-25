import { Link, useParams, useSearchParams } from 'react-router';

import { usePageHead } from '../app/head';
import { Button } from '../components/ui/Button';
import { CategoryDot } from '../components/ui/CategoryDot';
import { DeadEnd } from '../components/ui/DeadEnd';
import { SegmentedTabs } from '../components/ui/SegmentedTabs';
import { Skeleton } from '../components/ui/Skeleton';
import { StateMessage } from '../components/ui/StateMessage';
import { buttonClasses } from '../components/ui/buttonClasses';
import { panelId, tabId } from '../components/ui/tabIds';
import { BackLink } from '../features/blogs/components/shared/BackLink';
import { GlobeIcon, LockIcon } from '../features/blogs/components/shared/Icons';
import { keepDashTogether } from '../features/blogs/lib/text';
import { AskQueryButton } from '../features/queries/components/AskQueryButton';
import { QueriesLayout } from '../features/queries/components/QueriesLayout';
import { StatusFilter } from '../features/queries/components/QueryFilters';
import { QueryList } from '../features/queries/components/QueryList';
import { TopicsPanel } from '../features/queries/components/TopicsPanel';
import { QUERIES_PATH, VIEW_PARAMS, type QueriesTab } from '../features/queries/lib/paths';
import { topicTitle } from '../features/queries/lib/topicTitle';
import type { QueryStatus, QueryTopic } from '../features/queries/model/types';
import { useQueryTopics } from '../features/queries/state/hooks';
import { useSeesOwnPrivateOnly, useStatusFilter } from '../features/queries/state/inbox';

const TAB_PREFIX = 'topic';
const TABS: readonly QueriesTab[] = ['public', 'private'];
const TAB_LABELS = { public: 'Public', private: 'Private' };

/** /queries/topic/:topicId: one topic, where to ask in it, and its public and private queries. */
export function QueryTopicPage() {
  const { topicId = '' } = useParams();
  const { topics, status, retry } = useQueryTopics();
  const topic = topics.find((t) => t.id === topicId);

  usePageHead(
    topic
      ? {
          title: `${topicTitle(topic)} | The Blue Bridge`,
          description: 'Questions answered by the Blue Bridge’s ambassadors.',
          noindex: true,
        }
      : null,
  );

  return (
    <QueriesLayout
      right={{ label: 'Topics', content: <TopicsPanel currentId={topicId} /> }}
      header={
        <div className="pb-6 lg:pt-4">
          <BackLink fallback={QUERIES_PATH} label="Back to Ask the Community" />
        </div>
      }
    >
      {topic ? (
        <Topic key={topic.id} topic={topic} />
      ) : status === 'ready' ? (
        <DeadEnd
          headingLevel="h1"
          title="This topic is no longer available"
          actions={
            <Link to={QUERIES_PATH} className={buttonClasses()}>
              See all topics
            </Link>
          }
        >
          <p>It may have been removed by an admin, or the link is incomplete.</p>
        </DeadEnd>
      ) : status === 'error' ? (
        <StateMessage
          role="alert"
          headingLevel="h1"
          title="This topic didn’t load"
          action={
            <Button variant="subtle" onClick={retry}>
              Try again
            </Button>
          }
        >
          Check your connection and try again.
        </StateMessage>
      ) : (
        <div aria-busy="true">
          <span className="sr-only">Loading topic…</span>
          <Skeleton className="h-3 w-36" />
          <Skeleton className="mt-4 h-10 w-1/2" />
          <Skeleton className="mt-4 h-4 w-3/4" />
        </div>
      )}
    </QueriesLayout>
  );
}

function Topic({ topic }: { topic: QueryTopic }) {
  const [params, setParams] = useSearchParams();
  const tab: QueriesTab = params.get(VIEW_PARAMS.tab) === 'private' ? 'private' : 'public';
  const own = useSeesOwnPrivateOnly(topic.category.id);
  const inbox = tab === 'private' && !own;
  const [status, setStatus] = useStatusFilter(inbox ? 'unanswered' : null);

  return (
    <>
      <header>
        <p className="flex items-center gap-2 text-sm text-text-muted">
          <CategoryDot color={topic.category.color} />
          {topic.category.name}
        </p>
        <h1
          id="page-title"
          className="mt-2 font-display text-page-title font-semibold tracking-tight text-pretty wrap-break-word text-primary motion-safe:animate-rise"
        >
          {keepDashTogether(topicTitle(topic))}
        </h1>
        <p className="mt-1 text-text-muted">{topic.description}</p>
        {!topic.hasAmbassadors && (
          <p className="mt-4 border-l-2 border-accent-soft pl-3 text-sm text-text-muted">
            <span className="font-medium text-text">No ambassadors yet.</span> {topic.category.name}{' '}
            has no ambassadors right now. You can still ask: admins see every query, and an
            ambassador can answer once one joins.
          </p>
        )}
      </header>
      <div className="mt-6">
        <AskQueryButton topic={topic} />
      </div>
      <div className="mt-8">
        <SegmentedTabs
          tabs={TABS.map((id) => ({ id, label: TAB_LABELS[id] }))}
          value={tab}
          onChange={(next) => {
            if (next === tab) return;
            setParams(next === 'private' ? { [VIEW_PARAMS.tab]: next } : {}, { replace: true });
          }}
          label="Public and private queries"
          idPrefix={TAB_PREFIX}
        />
        {TABS.map((id) => (
          <div
            key={id}
            role="tabpanel"
            id={panelId(TAB_PREFIX, id)}
            aria-labelledby={tabId(TAB_PREFIX, id)}
            hidden={tab !== id}
            className="pt-4"
          >
            {tab === id && (
              <>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="shrink-0">
                    <StatusFilter value={status} onChange={setStatus} />
                  </div>
                  <TabHelp tab={id} own={own} />
                </div>
                <div className="mt-5">
                  <QueryList
                    view={{ tab: id, topicId: topic.id, status }}
                    empty={emptyState(id, status, own)}
                  />
                </div>
              </>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

/** Who can see the queries under this tab, in a line. */
function TabHelp({ tab, own }: { tab: QueriesTab; own: boolean }) {
  const isPrivate = tab === 'private';
  const Icon = isPrivate ? LockIcon : GlobeIcon;
  return (
    <p className="flex gap-2 text-sm text-text-muted">
      <Icon className="mt-0.5 size-4 shrink-0" />
      <span>
        {!isPrivate
          ? 'Every signed-in member can read these.'
          : own
            ? 'Only you, this topic’s ambassadors and admins can see yours.'
            : 'Seen only by the person who asked, this topic’s ambassadors and admins.'}
      </span>
    </p>
  );
}

function emptyState(
  tab: QueriesTab,
  status: QueryStatus | null,
  own: boolean,
): { title: string; body: string } {
  if (tab === 'private' && !own && status === 'unanswered') {
    return { title: 'Nothing waiting', body: 'Every private query in this topic has an answer.' };
  }
  if (status !== null) return { title: 'No queries here', body: 'Try another status.' };
  if (tab === 'public') {
    return {
      title: 'No queries yet',
      body: 'Ask the first one. The ambassadors of this topic answer.',
    };
  }
  return {
    title: 'No private queries yet',
    body: own
      ? 'Ask above and choose Private. Your query appears here.'
      : 'Private queries in this topic appear here.',
  };
}
