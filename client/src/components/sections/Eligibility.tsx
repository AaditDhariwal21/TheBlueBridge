import { Container } from '../layout/Container';
import { Section } from '../layout/Section';

/** The connections the application form offers (public.jodhpur_connections), in the same order. */
const CONNECTIONS = [
  'You were born in Jodhpur',
  'You grew up there',
  'Your family has roots there',
  'You were educated there',
  'You live there now',
  'Your work or business connects you to it',
] as const;

const EXPECTATIONS = [
  {
    title: 'Contribute',
    text: 'Share what you know: in an article, an answer or a conversation.',
  },
  {
    title: 'Respect',
    text: 'Treat other members’ time, confidences and contact details with care.',
  },
  {
    title: 'Take part',
    text: 'Approach an introduction as the start of a relationship, not a transaction.',
  },
] as const;

/** Membership: the connection to Jodhpur that makes someone eligible, and what is asked of her. */
export function Eligibility() {
  return (
    <Section tone="surface" aria-labelledby="eligibility-title">
      <Container className="grid gap-16 lg:gap-24">
        <div className="grid gap-8 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 id="eligibility-title" className="text-h1 tracking-tight">
              Your connection to Jodhpur can take many forms
            </h2>
            <p className="mt-5 text-lg text-text-muted">
              Any of these counts, and if yours is different you can describe it when you apply. You
              do not need to live in Jodhpur, or in India.
            </p>
          </div>
          <ul className="grid content-start border-t border-border sm:grid-cols-2 sm:gap-x-10 lg:col-span-7">
            {CONNECTIONS.map((connection) => (
              <li key={connection} className="border-b border-border py-5 font-display text-h3">
                {connection}
              </li>
            ))}
          </ul>
        </div>

        <div className="grid gap-8 lg:grid-cols-12 lg:gap-16">
          <h2 className="text-h2 tracking-tight lg:col-span-5">What we ask of members</h2>
          <dl className="grid gap-8 sm:grid-cols-3 lg:col-span-7">
            {EXPECTATIONS.map((item) => (
              <div key={item.title} className="border-t-2 border-accent-2-soft pt-4">
                <dt className="font-display text-h3">{item.title}</dt>
                <dd className="mt-2 text-text-muted">{item.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Container>
    </Section>
  );
}
