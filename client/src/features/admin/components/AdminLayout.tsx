import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';

import { Container } from '../../../components/layout/Container';
import { Select } from '../../../components/ui/Select';
import { cn } from '../../../lib/cn';
import { ArrowLeftIcon } from '../../blogs/components/shared/Icons';
import { ADMIN_GROUPS, ADMIN_PATH, sectionAt } from '../paths';
import { useAdminCounts } from '../useAdminCounts';
import { CountBadge } from './AdminBadges';
import { AdminIcon } from './AdminIcons';

/**
 * The admin panel's frame. The hub (/adminpanel) is the page itself; every section gets a slim
 * sidebar with the hub's grouping from `lg`, and below that a compact section switcher with a
 * way back to the hub, sticky under the site header.
 */
export function AdminLayout({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation();
  const atHub = pathname.replace(/\/+$/, '') === ADMIN_PATH;
  const current = atHub ? null : sectionAt(pathname, search);

  return (
    <Container className="pt-8 pb-16 sm:pt-12 lg:pb-24">
      <header>
        <p className="text-xs tracking-caps text-text-muted uppercase">Admin</p>
        <h1 id="page-title" className="mt-2 text-h1 tracking-tight motion-safe:animate-rise">
          Admin panel
        </h1>
        {atHub && (
          <p className="mt-3 text-text-muted">
            Everything you can do as an admin, by purpose. A number shows what waits for you.
          </p>
        )}
        <div
          aria-hidden="true"
          className="mt-6 h-px w-24 bg-linear-to-r from-accent-soft to-accent-2-soft"
        />
      </header>

      {atHub ? (
        <div className="mt-8 lg:mt-10">{children}</div>
      ) : (
        <div className="mt-6 lg:mt-10 lg:grid lg:grid-cols-12 lg:gap-10">
          <SectionSwitcher currentId={current?.id ?? null} />
          <SectionSidebar currentId={current?.id ?? null} />
          <div className="mt-8 min-w-0 lg:col-span-9 lg:mt-0">{children}</div>
        </div>
      )}
    </Container>
  );
}

function HubLink({ className }: { className?: string }) {
  return (
    <Link
      to={ADMIN_PATH}
      className={cn(
        'inline-flex min-h-11 items-center gap-2 text-sm text-text-muted transition-colors hover:text-text',
        className,
      )}
    >
      <ArrowLeftIcon />
      All admin tools
    </Link>
  );
}

/** From `lg`: the sections by group, with counts of what waits. */
function SectionSidebar({ currentId }: { currentId: string | null }) {
  const { counts } = useAdminCounts();
  return (
    <nav aria-label="Admin panel sections" className="hidden lg:col-span-3 lg:block">
      <div className="sticky top-24 flex flex-col gap-6">
        <HubLink className="-mt-3" />
        {ADMIN_GROUPS.map((group) => (
          <div key={group.title}>
            <p className="px-4 font-sans text-xs tracking-caps text-text-muted uppercase">
              {group.title}
            </p>
            <ul className="mt-2 border-l border-border">
              {group.sections.map((section) => {
                const current = section.id === currentId;
                return (
                  <li key={section.id}>
                    <Link
                      to={section.to}
                      aria-current={current ? 'page' : undefined}
                      className="-ml-px flex min-h-11 items-center gap-3 border-l-2 border-transparent px-4 text-sm text-text-muted transition-colors hover:text-text aria-[current=page]:border-primary aria-[current=page]:font-medium aria-[current=page]:text-text"
                    >
                      <AdminIcon name={section.id} />
                      <span className="flex-1">{section.title}</span>
                      {section.badge && <CountBadge count={counts[section.badge]} />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}

/** Below `lg`: back to the hub, and a menu of every section (grouped), sticky under the header. */
function SectionSwitcher({ currentId }: { currentId: string | null }) {
  const navigate = useNavigate();
  const { counts } = useAdminCounts();
  const sections = ADMIN_GROUPS.flatMap((group) => group.sections);
  return (
    <nav
      aria-label="Admin panel sections"
      className="sticky top-header z-20 -mx-gutter flex items-end gap-4 border-b border-border bg-bg px-gutter pb-2 lg:hidden"
    >
      <HubLink className="shrink-0" />
      <label className="min-w-0 flex-1">
        <span className="sr-only">Admin section</span>
        <Select
          value={currentId ?? ''}
          onChange={(e) => {
            const section = sections.find((s) => s.id === e.target.value);
            if (section) void navigate(section.to);
          }}
        >
          {currentId === null && <option value="">Choose a section</option>}
          {ADMIN_GROUPS.map((group) => (
            <optgroup key={group.title} label={group.title}>
              {group.sections.map((section) => {
                const count = section.badge ? counts[section.badge] : undefined;
                return (
                  <option key={section.id} value={section.id}>
                    {count ? `${section.title} (${count.toLocaleString('en-IN')})` : section.title}
                  </option>
                );
              })}
            </optgroup>
          ))}
        </Select>
      </label>
    </nav>
  );
}
