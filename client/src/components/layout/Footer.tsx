import { COPYRIGHT, NAV_LINKS } from '../../app/site';
import { Motto } from '../ui/Motto';
import { Wordmark } from '../ui/Wordmark';
import { Container } from './Container';
import { AccountLink, JoinLink, NavItem } from './NavItem';

export function Footer() {
  return (
    <footer data-tone="inverse" className="bg-bg">
      <Container className="py-12 sm:py-14">
        <div className="flex flex-col gap-8 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex flex-col gap-3">
            <Wordmark />
            <Motto />
            <JoinLink className="mt-3 self-start" />
          </div>

          <nav aria-label="Footer">
            <ul className="flex flex-wrap gap-x-8 gap-y-1 text-sm xl:gap-x-6">
              {NAV_LINKS.map((link) => (
                <li key={link.to}>
                  <NavItem {...link} className="inline-flex min-h-11 items-center" />
                </li>
              ))}
              <li>
                <AccountLink className="inline-flex min-h-11 items-center" />
              </li>
            </ul>
          </nav>
        </div>

        <p className="mt-10 border-t border-border pt-6 text-xs text-text-subtle">{COPYRIGHT}</p>
      </Container>
    </footer>
  );
}
