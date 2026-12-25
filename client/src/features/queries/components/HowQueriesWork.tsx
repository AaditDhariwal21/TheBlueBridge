import { GlobeIcon, LockIcon } from '../../blogs/components/shared/Icons';
import { TwoWaysPanel } from '../../blogs/components/shared/TwoWaysPanel';

export function HowQueriesWork() {
  return (
    <TwoWaysPanel
      title="How to Ask the Community"
      ways={[
        {
          icon: <GlobeIcon />,
          title: 'Ask publicly',
          text: 'The topic’s ambassadors answer, and every signed-in member can read it.',
        },
        {
          icon: <LockIcon />,
          title: 'Ask privately',
          text: 'Only you, the topic’s ambassadors and admins can see it and its answers.',
        },
      ]}
    />
  );
}
