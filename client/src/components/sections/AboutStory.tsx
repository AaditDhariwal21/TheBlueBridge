import { cn } from '../../lib/cn';
import { Container } from '../layout/Container';
import { Section } from '../layout/Section';
import { Reveal } from '../ui/Reveal';

const STORY = [
  'Jodhpur has produced an accomplished community of women whose careers and lives now span the city, the rest of India and the world.',
  'Existing organisations serve local needs, but this community has had no single, trusted place to meet across geographies and generations. Many of these women have never crossed paths, and may not know how much they share.',
  'That matters. When these women know one another, experience becomes guidance, introductions open doors, and one woman’s success can create a path for another. The Blue Bridge exists to make those connections possible.',
] as const;

/**
 * The About page's heading and story. On wide screens the heading stays pinned while the story
 * scrolls beside it. The parts are strung along a blue→pink line, like a bridge between two
 * shores.
 */
export function AboutStory() {
  return (
    <Section aria-labelledby="page-title">
      <Container className="grid gap-12 lg:grid-cols-12 lg:gap-8">
        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-28">
            <p className="text-xs tracking-caps text-text-muted uppercase">About Us</p>
            <h1
              id="page-title"
              className="mt-4 text-display tracking-tight motion-safe:animate-rise"
            >
              Why The Blue Bridge exists
            </h1>
            <div
              aria-hidden="true"
              className="mt-6 h-px w-24 bg-linear-to-r from-accent-soft to-accent-2-soft"
            />
          </div>
        </div>

        <div className="relative max-w-reading lg:col-span-7">
          <div
            aria-hidden="true"
            className="absolute top-3 bottom-3 left-0 w-px bg-linear-to-b from-accent-soft to-accent-2-soft"
          />
          <div className="flex flex-col gap-10 sm:gap-12">
            {STORY.map((paragraph, i) => (
              <Reveal
                key={paragraph.slice(0, 24)}
                delay={i * 80}
                className="relative pl-8 sm:pl-12"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute top-2.5 left-0 size-2 -translate-x-1/2 rounded-full',
                    i === STORY.length - 1 ? 'bg-accent-2-soft' : 'bg-accent-soft',
                  )}
                />
                <p className={i === 0 ? 'font-display text-lead' : 'text-lg text-text-muted'}>
                  {paragraph}
                </p>
              </Reveal>
            ))}
          </div>
        </div>
      </Container>
    </Section>
  );
}
