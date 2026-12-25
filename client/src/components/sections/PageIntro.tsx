import type { ReactNode } from 'react';

import { cn } from '../../lib/cn';
import { Container } from '../layout/Container';
import { Section } from '../layout/Section';

interface PageIntroProps {
  eyebrow: string;
  title: string;
  /** The lead paragraph and any actions. */
  children: ReactNode;
  /** Shown beside the text on wide screens, below it on narrow ones. Without one, the lead is. */
  aside?: ReactNode;
}

/** Top-of-page band for inner pages: the page's single h1 and its lead, with an optional picture. */
export function PageIntro({ eyebrow, title, children, aside }: PageIntroProps) {
  const lead = <div className="max-w-reading text-body-lg text-text-muted">{children}</div>;
  return (
    <Section
      aria-labelledby="page-title"
      spacing="none"
      className="pt-12 pb-section sm:pt-16 lg:pt-20"
    >
      <Container className="grid items-center gap-6 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-7">
          <p className="text-xs tracking-caps text-text-muted uppercase">{eyebrow}</p>
          <h1 id="page-title" className="mt-4 text-display tracking-tight motion-safe:animate-rise">
            {title}
          </h1>
          <div
            aria-hidden="true"
            className="mt-6 h-px w-24 bg-linear-to-r from-accent-soft to-accent-2-soft"
          />
          {aside && <div className="mt-6">{lead}</div>}
        </div>
        <div className={cn('lg:col-span-5', aside ? 'mt-4 lg:mt-0' : 'lg:self-end')}>
          {aside ?? lead}
        </div>
      </Container>
    </Section>
  );
}
