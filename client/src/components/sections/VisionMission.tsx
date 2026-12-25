import { Container } from '../layout/Container';
import { Section } from '../layout/Section';
import { Reveal } from '../ui/Reveal';

const STATEMENTS = [
  {
    title: 'Our vision',
    text: 'That no woman connected to Jodhpur builds her career without a community behind her, wherever she lives and whatever stage she has reached.',
  },
  {
    title: 'Our mission',
    text: 'To build a trusted community of professional women connected to Jodhpur: one that brings together our talent, knowledge, experience and relationships, creates opportunities, and opens doors for the women who come next.',
  },
] as const;

const PHILOSOPHY = [
  {
    title: 'Connection',
    text: 'We begin with what we share. A common tie to Jodhpur makes it easier to start a conversation that might otherwise never happen.',
  },
  {
    title: 'Community',
    text: 'We value people for what they bring and how they take part, not for their titles. Mutual respect comes first.',
  },
  {
    title: 'Confluence',
    text: 'Different professions, generations and places meet here. We believe more comes of that meeting than of any one path alone.',
  },
] as const;

/** About: vision and mission side by side, then the philosophy behind the motto. */
export function VisionMission() {
  return (
    <Section tone="surface">
      <Container>
        <div className="grid gap-12 md:grid-cols-2 lg:gap-16">
          {STATEMENTS.map((statement, i) => (
            <Reveal key={statement.title} delay={i * 90}>
              <h2 className="font-sans text-xs font-medium tracking-caps text-accent uppercase">
                {statement.title}
              </h2>
              <p className="mt-4 font-display text-lead">{statement.text}</p>
            </Reveal>
          ))}
        </div>

        <section
          aria-labelledby="philosophy-title"
          className="mt-section border-t border-border pt-12 lg:pt-16"
        >
          <h2 id="philosophy-title" className="text-h1 tracking-tight">
            Our philosophy
          </h2>
          <dl className="mt-10 grid gap-10 md:grid-cols-3 lg:gap-16">
            {PHILOSOPHY.map((idea) => (
              <div key={idea.title}>
                <dt className="font-display text-lead italic">{idea.title}</dt>
                <dd className="mt-3 text-text-muted">{idea.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      </Container>
    </Section>
  );
}
