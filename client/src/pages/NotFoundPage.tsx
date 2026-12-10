import { Link } from 'react-router';

import { Container } from '../components/layout/Container';
import { Section } from '../components/layout/Section';
import { LostBridge } from '../components/sections/LostBridge';
import { Constellation } from '../components/ui/Constellation';
import { buttonClasses } from '../components/ui/buttonClasses';
import { BLOGS_PATH } from '../features/blogs/lib/paths';

/** Any URL the route table doesn't know: the hero's night sky, over a bridge with no middle. */
export function NotFoundPage() {
  return (
    <Section
      tone="inverse"
      spacing="none"
      aria-labelledby="page-title"
      className="flex min-h-[calc(100dvh-var(--spacing-header))] items-center overflow-hidden py-12"
    >
      <Constellation />
      <Container className="flex flex-col items-center text-center">
        <LostBridge className="w-full max-w-reading motion-safe:animate-fade" />
        <p className="mt-6 text-xs tracking-caps text-text-muted uppercase">Page not found</p>
        <h1
          id="page-title"
          className="mt-3 text-h1 tracking-tight motion-safe:animate-rise"
          style={{ animationDelay: '150ms' }}
        >
          This bridge doesn’t lead anywhere
        </h1>
        <p className="mt-4 max-w-narrow text-lg text-text-muted">
          The page may have moved, or the link may be incomplete. Let’s get you back on solid
          ground.
        </p>
        <div className="mt-8 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
          <Link to="/" className={buttonClasses({ size: 'lg' })}>
            Back to home
          </Link>
          <Link to={BLOGS_PATH} className={buttonClasses({ variant: 'outline', size: 'lg' })}>
            Read the blogs
          </Link>
        </div>
      </Container>
    </Section>
  );
}
