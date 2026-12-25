import { Container } from '../layout/Container';
import { Section } from '../layout/Section';

const STEPS = [
  {
    title: 'A connection to Jodhpur',
    text: 'Start with your own story. It is the first thing members have in common, and the application asks about it.',
  },
  {
    title: 'A referral code',
    text: 'You need a code from an existing member before you can apply. If you do not have one, ask a member you know.',
  },
  {
    title: 'The application',
    text: 'Enter the code, create your account and tell us about your connection, education, work and stage of career. You choose to apply as a member or as an ambassador, who also answers queries in categories she knows well.',
  },
  {
    title: 'Admin review',
    text: 'An admin reviews every application personally. You can sign in and see its status while you wait. Writing, commenting, asking questions and the member directory open up once you are approved.',
  },
] as const;

/** Membership: the four steps from connection to approval, as they work on the site. */
export function JoiningSteps() {
  return (
    <Section aria-labelledby="steps-title">
      <Container>
        <h2 id="steps-title" className="text-h1 tracking-tight">
          How to join
        </h2>
        <ol className="mt-10 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:mt-14 lg:grid-cols-4">
          {STEPS.map((step, i) => (
            <li key={step.title} className="border-t border-border-strong pt-5">
              <span aria-hidden="true" className="font-display text-h1 text-accent">
                {i + 1}
              </span>
              <h3 className="mt-3 text-h3">{step.title}</h3>
              <p className="mt-3 text-text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
      </Container>
    </Section>
  );
}
