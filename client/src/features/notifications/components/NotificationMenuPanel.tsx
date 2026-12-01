import { useEffect, useId, useRef } from 'react';
import { Link } from 'react-router';

import { cn } from '../../../lib/cn';
import { accountSectionPath } from '../../auth/paths';
import { useNotificationFeed } from '../useNotificationFeed';
import { NotificationFeed } from './NotificationFeed';

/** Mounted only while open: each opening loads the latest and starts a new "visit". */
export function NotificationMenuPanel({ id }: { id: string }) {
  const feed = useNotificationFeed();
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Screen readers land on the menu's name; Tab carries on into it.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div
      id={id}
      role="dialog"
      aria-labelledby={headingId}
      aria-busy={feed.list.status === 'loading' || undefined}
      data-tone="default"
      className={cn(
        'fixed inset-x-0 top-header z-50 flex flex-col border-y border-border bg-surface motion-safe:animate-sheet',
        'max-h-[calc(100dvh-var(--spacing-header))]',
        'sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96 sm:border sm:border-border-strong',
        'sm:max-h-[min(34rem,calc(100dvh-var(--spacing-header)-1.5rem))]',
      )}
    >
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border px-4 py-3">
        <h2 ref={headingRef} id={headingId} tabIndex={-1} className="text-h3 outline-none">
          Notifications
        </h2>
        <Link
          to={accountSectionPath('notifications')}
          className="inline-flex min-h-11 items-center text-sm font-medium text-accent underline decoration-accent-soft underline-offset-4 hover:decoration-accent sm:min-h-8"
        >
          See all
        </Link>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <NotificationFeed feed={feed} variant="menu" />
      </div>
    </div>
  );
}
