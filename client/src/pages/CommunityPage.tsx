import { Link } from 'react-router';

import { BRIDGE_FIGURES } from '../assets/images';
import { Exchange } from '../components/sections/Exchange';
import { PageIntro } from '../components/sections/PageIntro';
import { TakingPart } from '../components/sections/TakingPart';
import { buttonClasses } from '../components/ui/buttonClasses';
import { Picture } from '../components/ui/Picture';
import { MemberDirectory } from '../features/members/components/MemberDirectory';
import { DIRECTORY_LINK } from '../features/members/paths';

export function CommunityPage() {
  return (
    <>
      <PageIntro
        eyebrow="Community"
        title="One city, many professional lives"
        aside={
          <Picture
            image={BRIDGE_FIGURES}
            alt="Two women, one in blue and one in pink, joining hands at the centre of a bridge."
            sizes="(min-width: 72rem) 27rem, (min-width: 64rem) 38vw, 100vw"
            priority
            imgClassName="aspect-figures object-cover"
          />
        }
      >
        <p>
          Corporate professionals, business owners, independent specialists, students and women
          returning to work. Members may live in Jodhpur, elsewhere in India or anywhere in the
          world. What they share is a connection to the city.
        </p>
        <Link
          to={DIRECTORY_LINK}
          className={buttonClasses({ variant: 'outline', className: 'mt-8' })}
        >
          Go to the member directory
        </Link>
      </PageIntro>
      <Exchange />
      <TakingPart />
      <MemberDirectory />
    </>
  );
}
