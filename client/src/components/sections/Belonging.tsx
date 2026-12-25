import { Container } from '../layout/Container';
import { Section } from '../layout/Section';
import { Reveal } from '../ui/Reveal';

/** Home: what membership means. How to join is on the Membership page. */
export function Belonging() {
  return (
    <Section tone="surface" aria-labelledby="belonging-title">
      <Container className="grid gap-8 lg:grid-cols-12 lg:gap-16">
        <Reveal className="lg:col-span-5">
          <h2 id="belonging-title" className="text-h1 tracking-tight">
            Belonging begins with a shared connection.
          </h2>
          <div
            aria-hidden="true"
            className="mt-6 h-px w-24 bg-linear-to-r from-accent-soft to-accent-2-soft"
          />
        </Reveal>
        <Reveal className="flex max-w-reading flex-col gap-6 text-lg text-text-muted lg:col-span-7">
          <p className="text-body-lg text-text">
            The Blue Bridge is a curated, invitation-led professional community for women with
            roots, family connections or meaningful associations with Jodhpur.
          </p>
          <p>
            We are interested in building a community defined by the quality of its members, the
            diversity of their experiences and their willingness to contribute.
          </p>
          <p>
            Membership is not about titles or designations. It is about the person behind the
            professional profile, the experience they bring and the relationships they are willing
            to build.
          </p>
        </Reveal>
      </Container>
    </Section>
  );
}
