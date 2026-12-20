import { Link } from 'react-router';

import { Button } from '../../../components/ui/Button';
import { ADMIN_GROUPS } from '../paths';
import { useAdminCounts } from '../useAdminCounts';
import { CountBadge } from './AdminBadges';
import { AdminIcon } from './AdminIcons';

/**
 * The panel's landing page: every power, grouped by purpose, as cards that open their page.
 * Only what waits for a decision carries a count.
 */
export function AdminHub() {
  const { counts, status, retry } = useAdminCounts();

  return (
    <div className="flex flex-col gap-10" aria-busy={status === 'loading' || undefined}>
      {status === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-danger">The counts of what’s waiting couldn’t be loaded.</span>
          <Button variant="outline" size="sm" onClick={retry}>
            Try again
          </Button>
        </div>
      )}
      {ADMIN_GROUPS.map((group) => {
        const headingId = `admin-group-${group.title.toLowerCase()}`;
        return (
          <section key={group.title} aria-labelledby={headingId}>
            <h2
              id={headingId}
              className="font-sans text-xs tracking-caps text-text-muted uppercase"
            >
              {group.title}
            </h2>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {group.sections.map((section) => (
                <li key={section.id}>
                  <Link
                    to={section.to}
                    className="group flex h-full gap-4 border border-border bg-surface p-5 transition-colors hover:border-border-strong"
                  >
                    <span className="grid size-10 shrink-0 place-items-center border border-border text-primary">
                      <AdminIcon name={section.id} className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-3">
                        <span className="font-display text-h3 decoration-accent-soft underline-offset-4 group-hover:underline">
                          {section.title}
                        </span>
                        {section.badge && <CountBadge count={counts[section.badge]} />}
                      </span>
                      <span className="mt-1 block text-sm text-text-muted">
                        {section.description}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
