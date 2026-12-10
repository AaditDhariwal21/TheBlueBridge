import { useId } from 'react';
import { Link } from 'react-router';

import { buttonClasses } from '../../../../components/ui/buttonClasses';
import { ArrowRightIcon } from './Icons';
import { PANEL, PANEL_TITLE } from './surface';

interface PointerCardProps {
  title: string;
  text: string;
  to: string;
  action: string;
}

/** On the right of the Blogs and the Queries page: a small pointer from one to the other. */
export function PointerCard({ title, text, to, action }: PointerCardProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className={`${PANEL} p-6`}>
      <h2 id={titleId} className={PANEL_TITLE}>
        {title}
      </h2>
      <p className="mt-2 text-sm text-text-muted">{text}</p>
      <Link
        to={to}
        className={buttonClasses({ variant: 'outline', className: 'mt-4 w-full gap-2' })}
      >
        {action}
        <ArrowRightIcon />
      </Link>
    </section>
  );
}
