import { useRef } from 'react';

import { Card } from '../../../components/ui/Card';
import { useHashTarget } from '../../../lib/useHashTarget';
import { ACCOUNT_SECTIONS } from '../../auth/paths';
import { useNotificationFeed } from '../useNotificationFeed';
import { NotificationFeed } from './NotificationFeed';

/**
 * "New notifications" on the account page (`#notifications`): the full list, newest first,
 * 20 at a time with "Load older", read on view (useNotificationFeed). `quiet`: render nothing
 * while there are none (the pending and not-approved account pages).
 */
export function NotificationsPanel({ quiet = false }: { quiet?: boolean }) {
  const feed = useNotificationFeed();
  const { items, status } = feed.list;
  const sectionRef = useRef<HTMLElement>(null);
  useHashTarget(ACCOUNT_SECTIONS.notifications, sectionRef, status !== 'loading');

  if (quiet && items.length === 0 && status !== 'error') return null;

  // The same card, heading and list layout as the account page's other lists (My blogs).
  return (
    <Card>
      <section
        ref={sectionRef}
        id={ACCOUNT_SECTIONS.notifications}
        aria-labelledby="notifications-title"
        aria-busy={status === 'loading' || undefined}
        className="scroll-mt-24"
      >
        <h2 id="notifications-title" className="text-h3">
          New notifications
        </h2>
        <NotificationFeed feed={feed} variant="panel" />
      </section>
    </Card>
  );
}
