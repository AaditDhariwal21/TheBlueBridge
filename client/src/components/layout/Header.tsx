import { NAV_LINKS } from '../../app/site';
import { NotificationMenu } from '../../features/notifications/components/NotificationMenu';
import { cn } from '../../lib/cn';
import { useScrolled } from '../../lib/useScrolled';
import { Wordmark } from '../ui/Wordmark';
import { Container } from './Container';
import { MobileNav } from './MobileNav';
import { NavItem, AccountLink } from './NavItem';

export function Header() {
  const scrolled = useScrolled();

  return (
    <header
      data-tone="inverse"
      className={cn(
        'sticky top-0 z-40 border-b bg-bg transition-colors',
        scrolled ? 'border-border' : 'border-transparent',
      )}
    >
      <Container className="flex h-header items-center justify-between">
        <Wordmark />

        {/* The bell sits by the account link on wide screens, by the menu button below `lg`, where
            the seven links no longer fit. */}
        <div className="flex items-center gap-1 sm:gap-3 lg:gap-4">
          <nav aria-label="Main" className="hidden lg:block">
            <ul className="flex items-center gap-6 text-sm xl:gap-8">
              {NAV_LINKS.map((link) => (
                <li key={link.to}>
                  <NavItem {...link} />
                </li>
              ))}
              <li>
                <AccountLink />
              </li>
            </ul>
          </nav>
          <NotificationMenu className="lg:-mr-2.5" />
          <MobileNav />
        </div>
      </Container>
    </header>
  );
}
