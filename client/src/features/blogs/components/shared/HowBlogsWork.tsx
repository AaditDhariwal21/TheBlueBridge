import { AnswerIcon, PenIcon } from './Icons';
import { TwoWaysPanel } from './TwoWaysPanel';

export function HowBlogsWork() {
  return (
    <TwoWaysPanel
      title="How Blogs Work"
      ways={[
        {
          icon: <PenIcon />,
          title: 'Share a story or a lesson',
          text: 'Write a blog about your work and what you learned, for the whole community to read.',
        },
        {
          icon: <AnswerIcon />,
          title: 'Ask a query',
          text: 'Have a question? Ask it in Queries, publicly or privately, and the ambassadors of its topic answer.',
        },
      ]}
    />
  );
}
