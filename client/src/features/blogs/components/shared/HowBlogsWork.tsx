import { AnswerIcon, PenIcon } from './Icons';
import { TwoWaysPanel } from './TwoWaysPanel';

export function HowBlogsWork() {
  return (
    <TwoWaysPanel
      title="How Insights Work"
      ways={[
        {
          icon: <PenIcon />,
          title: 'Share a story or a lesson',
          text: 'Write an article about your work and what you learned, for the whole community to read.',
        },
        {
          icon: <AnswerIcon />,
          title: 'Post a query',
          text: 'Have a question? Post it in Ask the Community, publicly or privately, and the ambassadors of its topic answer.',
        },
      ]}
    />
  );
}
