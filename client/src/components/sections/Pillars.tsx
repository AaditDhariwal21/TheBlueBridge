import { cn } from '../../lib/cn';
import { Container } from '../layout/Container';
import { Section } from '../layout/Section';
import { Reveal } from '../ui/Reveal';

const PILLARS = [
  {
    name: 'Connect',
    icon: (
      <>
        <circle cx="5" cy="15" r="2.25" />
        <circle cx="19" cy="15" r="2.25" />
        <path d="M7 13.5Q12 6 17 13.5" />
      </>
    ),
    title: 'Relationships that extend beyond introductions.',
    text: 'Meet women whose paths may never otherwise cross. Build relationships with professionals across industries, cities and countries who share a connection to Jodhpur.',
  },
  {
    name: 'Exchange',
    icon: (
      <path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5Zm0 0V19" />
    ),
    title: 'Knowledge grows when experience is shared.',
    text: 'Learn from different careers, business experiences and perspectives. Exchange ideas, seek advice and benefit from the collective knowledge of women who have taken different paths.',
  },
  {
    name: 'Collaborate',
    icon: (
      <>
        <circle cx="5" cy="18" r="1.75" />
        <circle cx="12" cy="12" r="1.75" />
        <circle cx="19" cy="6" r="1.75" />
        <path d="M6.4 16.8l4.2-3.6M13.4 10.8l4.2-3.6" />
      </>
    ),
    title: 'Good connections can lead to meaningful opportunities.',
    text: 'Discover professional synergies, explore partnerships, exchange referrals and find people with whom you can build something meaningful.',
  },
  {
    name: 'Pay it forward',
    icon: (
      <>
        <circle cx="5.5" cy="12" r="2.25" />
        <path d="M9 12h11M16 8l4 4-4 4" />
      </>
    ),
    title: 'Make the path a little easier for those who follow.',
    text: 'Share what you have learned. Offer perspective, make an introduction, open a door or help someone see possibilities they may not have considered.',
  },
] as const;

/** What members do for one another: four pillars in a hairline grid. */
export function Pillars() {
  return (
    <Section tone="surface" aria-labelledby="pillars-title">
      <Container>
        <h2 id="pillars-title" className="sr-only">
          What the community is built on
        </h2>
        {/* gap-px over a border-coloured grid draws hairlines between cells at every breakpoint. */}
        <ul className="grid gap-px border-y border-border bg-border md:grid-cols-2">
          {PILLARS.map((pillar, i) => (
            <li
              key={pillar.name}
              className={cn('bg-surface', i % 2 === 0 ? 'md:pr-10 lg:pr-16' : 'md:pl-10 lg:pl-16')}
            >
              <Reveal delay={(i % 2) * 90} className="py-10 lg:py-14">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={cn('mb-5 size-8', i % 2 === 0 ? 'text-accent' : 'text-accent-2')}
                >
                  {pillar.icon}
                </svg>
                <h3>
                  <span
                    className={cn(
                      'block font-sans text-xs font-medium tracking-caps uppercase',
                      i % 2 === 0 ? 'text-accent' : 'text-accent-2',
                    )}
                  >
                    {pillar.name}
                  </span>
                  <span className="mt-4 block text-lead">{pillar.title}</span>
                </h3>
                <p className="mt-4 max-w-reading text-text-muted">{pillar.text}</p>
              </Reveal>
            </li>
          ))}
        </ul>
      </Container>
    </Section>
  );
}
