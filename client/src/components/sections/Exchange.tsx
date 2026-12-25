import { cn } from '../../lib/cn';
import { Container } from '../layout/Container';
import { Section } from '../layout/Section';
import { Reveal } from '../ui/Reveal';

const GROUPS = [
  {
    title: 'Established Professionals',
    brings:
      'Experience, industry knowledge and judgement, and professional relationships built over years of work.',
    finds:
      'Peers in fields and cities beyond her own, the fresh thinking of a newer generation, and a way to pass on what she has learned.',
    rule: 'border-accent-soft',
  },
  {
    title: 'Emerging & Aspiring Professionals',
    brings: 'Curiosity, ambition and a current view of how study, work and business are changing.',
    finds:
      'Perspective from women who have already made the decisions she is facing, whether she is starting out, moving up or returning to work.',
    rule: 'border-accent-2-soft',
  },
] as const;

/** Community: what each group brings to the exchange, and what she finds in it. */
export function Exchange() {
  return (
    <Section tone="surface" aria-labelledby="exchange-title">
      <Container>
        <h2 id="exchange-title" className="max-w-reading text-h1 tracking-tight">
          Everyone brings something. Everyone gains something.
        </h2>
        <div className="mt-12 grid gap-10 md:grid-cols-2 lg:gap-16">
          {GROUPS.map((group, i) => (
            <Reveal key={group.title} delay={i * 90} className={cn('border-t-2 pt-6', group.rule)}>
              <h3 className="text-lead">{group.title}</h3>
              <dl className="mt-5 flex flex-col gap-5">
                <div>
                  <dt className="text-sm font-medium">What she brings</dt>
                  <dd className="mt-1 text-text-muted">{group.brings}</dd>
                </div>
                <div>
                  <dt className="text-sm font-medium">What she finds</dt>
                  <dd className="mt-1 text-text-muted">{group.finds}</dd>
                </div>
              </dl>
            </Reveal>
          ))}
        </div>
      </Container>
    </Section>
  );
}
