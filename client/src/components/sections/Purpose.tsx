import { Container } from '../layout/Container';
import { Section } from '../layout/Section';
import { Reveal } from '../ui/Reveal';

/** Why the community exists: the headline, then the case for it in two columns. */
export function Purpose() {
  return (
    <Section aria-labelledby="purpose-title">
      <Container>
        <Reveal>
          <h2 id="purpose-title" className="text-display tracking-tight">
            <span className="block">Talent is everywhere. </span>
            <span className="block">Experience is earned. </span>
            <span className="block text-accent italic">Opportunity grows through connection.</span>
          </h2>
        </Reveal>

        {/* A small "bridge" between the two accents: decorative only. */}
        <div aria-hidden="true" className="mt-10 flex items-center gap-2 sm:mt-14">
          <span className="size-2 rounded-full bg-accent-soft" />
          <span className="h-px w-24 bg-linear-to-r from-accent-soft to-accent-2-soft" />
          <span className="size-2 rounded-full bg-accent-2-soft" />
        </div>

        <div className="mt-8 grid gap-6 text-lg text-text-muted md:grid-cols-2 md:gap-10 lg:gap-16">
          <Reveal className="flex flex-col gap-6">
            <p className="text-body-lg text-text">
              Across cities, countries and industries, women connected to Jodhpur are building
              careers, leading businesses, creating institutions and making their mark in their
              respective fields.
            </p>
            <p className="border-l-2 border-accent-2-soft pl-5 font-display text-lead text-text italic">
              Yet many of these journeys remain disconnected.
            </p>
          </Reveal>
          <Reveal className="flex flex-col gap-6" delay={90}>
            <p>
              The Blue Bridge brings these women into one professional community, creating a space
              where experience can be shared, relationships can develop and opportunities can
              emerge.
            </p>
            <p>
              It connects established professionals with emerging talent, brings together
              perspectives from different industries and creates a network that extends well beyond
              geographical boundaries.
            </p>
            <p className="text-text">
              Our shared connection to Jodhpur is where it begins. What we build through that
              connection is what matters.
            </p>
          </Reveal>
        </div>
      </Container>
    </Section>
  );
}
