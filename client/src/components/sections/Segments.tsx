import { Link } from 'react-router';

import { cn } from '../../lib/cn';
import { Container } from '../layout/Container';
import { Section } from '../layout/Section';
import { buttonClasses } from '../ui/buttonClasses';
import { Reveal } from '../ui/Reveal';

const SEGMENTS = [
  {
    title: 'Established Professionals',
    who: 'Business leaders, executives, entrepreneurs, independent professionals and accomplished women across diverse fields.',
    bring:
      'Women who bring professional experience, industry knowledge, leadership perspectives and networks built over years of work and achievement.',
    rule: 'border-accent-soft',
  },
  {
    title: 'Emerging & Aspiring Professionals',
    who: 'Students, young professionals, early-career talent and women navigating important career transitions.',
    bring:
      'Women who bring fresh thinking, curiosity, ambition and new perspectives, while benefiting from the experience and insights of those who have gone before them.',
    rule: 'border-accent-2-soft',
  },
] as const;

/** Home: the two groups in the community, in the blue and pink of the two figures on the bridge. */
export function Segments() {
  return (
    <Section aria-labelledby="segments-title">
      <Container>
        <Reveal>
          <h2 id="segments-title" className="text-h1 tracking-tight">
            <span className="block">Different stages of the journey. </span>
            <span className="block">Equal value in the community.</span>
          </h2>
          <p className="mt-5 max-w-reading text-lg text-text-muted">
            The exchange runs both ways. Each group contributes to the other, and each is better for
            it.
          </p>
        </Reveal>

        <div className="mt-12 grid gap-10 md:grid-cols-2 lg:mt-16 lg:gap-16">
          {SEGMENTS.map((segment, i) => (
            <Reveal
              key={segment.title}
              delay={i * 90}
              className={cn('border-t-2 pt-6', segment.rule)}
            >
              <h3 className="text-lead">{segment.title}</h3>
              <p className="mt-4 text-lg">{segment.who}</p>
              <p className="mt-4 text-text-muted">{segment.bring}</p>
            </Reveal>
          ))}
        </div>

        <Link to="/community" className={buttonClasses({ variant: 'outline', className: 'mt-12' })}>
          Meet the community
        </Link>
      </Container>
    </Section>
  );
}
