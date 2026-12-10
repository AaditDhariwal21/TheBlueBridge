import { PANEL, PANEL_TITLE } from '../../blogs/components/shared/surface';
import { useQueryTopics } from '../state/hooks';
import { TopicCard } from './TopicCard';

/** Beside a topic or a query: every topic, to move between them. */
export function TopicsPanel({ currentId }: { currentId: string }) {
  const { topics } = useQueryTopics();
  if (topics.length === 0) return null;
  return (
    <nav aria-labelledby="topics-panel-title" className={PANEL}>
      <h2 id="topics-panel-title" className={`${PANEL_TITLE} p-6 pb-4`}>
        Topics
      </h2>
      <ul className="divide-y divide-border border-t border-border">
        {topics.map((topic) => (
          <li key={topic.id}>
            <TopicCard topic={topic} variant="row" current={topic.id === currentId} />
          </li>
        ))}
      </ul>
    </nav>
  );
}
