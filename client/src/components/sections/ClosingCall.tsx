import type { ReactNode } from 'react';
import { Link } from 'react-router';

import { Container } from '../layout/Container';
import { Section } from '../layout/Section';
import { buttonClasses } from '../ui/buttonClasses';
import { Constellation } from '../ui/Constellation';
import { Reveal } from '../ui/Reveal';

interface ClosingCallProps {
  title: ReactNode;
  children: ReactNode;
  to: string;
  action: string;
}

/** A page's closing navy band: a headline, a few lines, and one call to action. */
export function ClosingCall({ title, children, to, action }: ClosingCallProps) {
  return (
    <Section tone="inverse" aria-labelledby="closing-title" className="overflow-hidden">
      <Constellation />
      <Container>
        <Reveal className="flex flex-col items-center text-center">
          <h2 id="closing-title" className="max-w-page text-h1 tracking-tight">
            {title}
          </h2>
          <div className="mt-6 flex max-w-reading flex-col gap-4 text-lg text-text-muted">
            {children}
          </div>
          <Link to={to} className={buttonClasses({ size: 'lg', className: 'mt-9' })}>
            {action}
          </Link>
        </Reveal>
      </Container>
    </Section>
  );
}
