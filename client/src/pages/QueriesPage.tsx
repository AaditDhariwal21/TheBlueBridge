import { FeedHeader } from '../features/blogs/components/shared/FeedHeader';
import { PointerCard } from '../features/blogs/components/shared/PointerCard';
import { BLOGS_PATH } from '../features/blogs/lib/paths';
import { QueriesLayout } from '../features/queries/components/QueriesLayout';
import { TopicBoard } from '../features/queries/components/TopicBoard';

/** /queries: a card per topic, opening its queries. */
export function QueriesPage() {
  return (
    <QueriesLayout
      header={
        <FeedHeader
          title="Ask the Community"
          subtitle="Choose a topic and post a query. Its ambassadors answer."
          link={{ to: BLOGS_PATH, label: 'Have a story to share? Go to Insights' }}
        />
      }
      right={{
        label: 'Insights',
        content: (
          <PointerCard
            title="Have a story to share?"
            text="Write an article, or read what other members have learned."
            to={BLOGS_PATH}
            action="Go to Insights"
          />
        ),
      }}
    >
      <TopicBoard />
    </QueriesLayout>
  );
}
