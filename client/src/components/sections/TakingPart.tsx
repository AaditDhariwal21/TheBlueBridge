import { Link } from 'react-router';

import { MEMBERSHIP_PATH } from '../../app/site';
import { BLOGS_PATH } from '../../features/blogs/lib/paths';
import { DIRECTORY_LINK } from '../../features/members/paths';
import { QUERIES_PATH } from '../../features/queries/lib/paths';
import { Container } from '../layout/Container';
import { Section } from '../layout/Section';

const WAYS = [
  {
    title: 'Find one another',
    text: 'The member directory lets approved members search by name or occupation, open a profile and get in touch directly.',
    to: DIRECTORY_LINK,
    action: 'Go to the directory',
  },
  {
    title: 'Share what you know',
    text: 'Insights carries members’ articles on their work, their industries and what they have learned. Anyone can read them; members write and comment.',
    to: BLOGS_PATH,
    action: 'Read Insights',
  },
  {
    title: 'Ask when it matters',
    text: 'In Ask the Community, members put a question to the ambassadors of a category, publicly or privately, and those ambassadors answer.',
    to: QUERIES_PATH,
    action: 'Go to Ask the Community',
  },
  {
    title: 'Take on a role',
    text: 'Ambassadors do everything a member does, and also answer queries and look after discussions in up to three categories they know well.',
    to: MEMBERSHIP_PATH,
    action: 'See how to apply',
  },
] as const;

/** Community: the ways members take part, each leading to where it happens. */
export function TakingPart() {
  return (
    <Section aria-labelledby="taking-part-title">
      <Container className="grid gap-10 lg:grid-cols-12 lg:gap-16">
        <h2 id="taking-part-title" className="text-h1 tracking-tight lg:col-span-4">
          Ways to take part
        </h2>
        <ul className="border-t border-border lg:col-span-8">
          {WAYS.map((way) => (
            <li
              key={way.title}
              className="grid gap-x-8 gap-y-2 border-b border-border py-7 sm:grid-cols-3"
            >
              <h3 className="text-h3">{way.title}</h3>
              <div className="sm:col-span-2">
                <p className="text-text-muted">{way.text}</p>
                <Link
                  to={way.to}
                  className="mt-1 inline-flex min-h-11 items-center text-sm font-medium underline decoration-accent-soft underline-offset-4 hover:decoration-text"
                >
                  {way.action}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </Container>
    </Section>
  );
}
