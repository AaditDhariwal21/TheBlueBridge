import { Link } from 'react-router';

import { MEMBERSHIP_PATH } from '../../app/site';
import { HERO_BRIDGE } from '../../assets/images';
import { Container } from '../layout/Container';
import { Section } from '../layout/Section';
import { buttonClasses } from '../ui/buttonClasses';
import { Picture } from '../ui/Picture';

/** The image carries the brand lockup, so its alt text includes those words. */
const HERO_ALT =
  'Two women meeting at the centre of a glowing bridge beneath a constellation, above the words The Blue Bridge: Connection, Community, Confluence.';

/** The bridge artwork, then the headline, what the community is, and two ways on. */
export function Hero() {
  return (
    <Section tone="inverse" spacing="none" aria-labelledby="hero-title" className="pb-section">
      <div className="mx-auto max-w-hero overflow-hidden">
        <Picture
          image={HERO_BRIDGE}
          alt={HERO_ALT}
          sizes="(min-width: 110rem) 110rem, 100vw"
          priority
          className="motion-safe:animate-fade"
          // Mobile crops ~10% from each side (navy margin) so the lockup reads larger.
          imgClassName="aspect-hero-crop object-cover sm:aspect-hero"
        />
      </div>

      <Container className="flex flex-col items-center text-center motion-safe:animate-rise">
        <h1 id="hero-title" className="mt-2 text-display tracking-tight">
          <span className="block">Connected by Jodhpur. </span>
          <span className="block italic">United by ambition.</span>
        </h1>
        <p className="mt-6 max-w-reading text-body-lg">
          A professional community of women with a connection to Jodhpur, bringing together
          accomplished professionals, entrepreneurs and emerging talent across industries,
          generations and geographies.
        </p>
        <p className="mt-4 max-w-reading text-text-muted">
          Different journeys. Diverse experiences. A shared connection that creates room for
          meaningful relationships, new perspectives and opportunities.
        </p>
        <div className="mt-9 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
          <Link to="/about" className={buttonClasses({ size: 'lg' })}>
            Discover The Blue Bridge
          </Link>
          <Link to={MEMBERSHIP_PATH} className={buttonClasses({ variant: 'outline', size: 'lg' })}>
            Explore Membership
          </Link>
        </div>
      </Container>
    </Section>
  );
}
