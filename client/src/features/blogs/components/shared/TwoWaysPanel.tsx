import { useId, type ReactNode } from 'react';

import { PANEL, PANEL_TITLE } from './surface';

interface Way {
  icon: ReactNode;
  title: string;
  text: string;
}

interface TwoWaysPanelProps {
  title: string;
  ways: readonly [Way, Way];
}

/** A short, static explainer in a side panel: two things anyone can do here, one or the other. */
export function TwoWaysPanel({ title, ways: [first, second] }: TwoWaysPanelProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className={`${PANEL} p-6`}>
      <h2 id={titleId} className={PANEL_TITLE}>
        {title}
      </h2>
      <div className="mt-4">
        <WayItem {...first} />
        <p className="my-4 flex items-center gap-3 text-meta text-text-muted">
          <span aria-hidden="true" className="h-px flex-1 bg-border" />
          or
          <span aria-hidden="true" className="h-px flex-1 bg-border" />
        </p>
        <WayItem {...second} />
      </div>
    </section>
  );
}

function WayItem({ icon, title, text }: Way) {
  return (
    <div className="flex gap-3">
      <span aria-hidden="true" className="mt-0.5 text-text-muted">
        {icon}
      </span>
      <div className="min-w-0">
        <h3 className="font-sans text-sm font-medium text-text">{title}</h3>
        <p className="text-sm text-text-muted">{text}</p>
      </div>
    </div>
  );
}
