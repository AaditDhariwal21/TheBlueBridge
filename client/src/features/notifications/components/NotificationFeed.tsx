import { Link } from 'react-router';

import { Button } from '../../../components/ui/Button';
import { LoadMoreButton } from '../../../components/ui/LoadMoreButton';
import { Skeleton } from '../../../components/ui/Skeleton';
import { cn } from '../../../lib/cn';
import { RelativeTime } from '../../blogs/components/shared/RelativeTime';
import { describeNotification, NOTIFICATION_LABELS } from '../describe';
import type { NotificationItem } from '../types';
import type { NotificationFeed as Feed } from '../useNotificationFeed';

/**
 * The list of notifications with its loading, empty ("You're all caught up") and error states,
 * and "Load older". Each row: a label in the display face (what kind it is) and the time,
 * then the sentence in muted text, the blog's title in full text colour. New ones: a blue dot
 * before the label and a light blue background; rows that lead somewhere end in an arrow.
 *
 * `panel`: inside a padded card, laid out like the account page's other lists (My blogs):
 * rows separated by hairlines, the text aligned with the card's heading. `menu`: edge to edge,
 * tighter, for the bell's menu.
 */
export function NotificationFeed({ feed, variant }: { feed: Feed; variant: 'panel' | 'menu' }) {
  const { list, isFresh } = feed;
  const { items, status } = list;
  const panel = variant === 'panel';
  // Panel rows reach a little past the text, so the light blue of a new one has room.
  const pad = panel ? '-mx-3 px-3 py-4' : 'px-4 py-3';

  if (status === 'loading' && items.length === 0) {
    return (
      <div className={cn('flex flex-col gap-5', panel ? 'mt-4' : 'p-4')}>
        <span className="sr-only">Loading…</span>
        {[0, 1, 2].map((i) => (
          <div key={i}>
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="mt-2 h-3 w-3/4" />
          </div>
        ))}
      </div>
    );
  }

  if (status === 'error' && items.length === 0) {
    return (
      <div
        role="alert"
        className={cn('flex flex-wrap items-center gap-3 text-sm', panel ? 'mt-4' : 'p-4')}
      >
        <span className="text-danger">Your notifications couldn’t be loaded.</span>
        <Button variant="outline" size="sm" onClick={list.retry}>
          Try again
        </Button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <p className={cn('text-sm text-text-muted', panel ? 'mt-3' : 'p-4')}>
        <span className="font-medium text-text">You’re all caught up.</span> Comments, replies and
        updates about your account will appear here.
      </p>
    );
  }

  return (
    <>
      <ul className={cn('divide-y divide-border', panel && 'mt-2')}>
        {items.map((n) => (
          <NotificationRow key={n.id} item={n} fresh={isFresh(n)} pad={pad} panel={panel} />
        ))}
      </ul>
      <div className={cn('empty:hidden', panel ? 'mt-2' : 'px-4 pb-4')}>
        <LoadMoreButton
          list={list}
          label="Load older"
          failureMessage="Couldn’t load older notifications."
        />
      </div>
    </>
  );
}

function NotificationRow({
  item,
  fresh,
  pad,
  panel,
}: {
  item: NotificationItem;
  fresh: boolean;
  pad: string;
  panel: boolean;
}) {
  const { text, title, to } = describeNotification(item);
  const sentence = (
    <>
      {text}
      {title && <span className="text-text">{title}</span>}
    </>
  );
  return (
    <li
      className={cn(
        'group relative flex items-center gap-3 transition-colors',
        // Keyboard focus outlines the whole row (the link covers it), never underlines text.
        'has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2 has-[a:focus-visible]:outline-focus',
        pad,
        fresh ? 'bg-accent-soft/10' : 'bg-surface',
        to && 'hover:bg-bg',
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline justify-between gap-3">
          <span
            className={cn(
              'flex items-center gap-2 font-display leading-snug text-text',
              panel ? 'text-lg' : 'text-base',
            )}
          >
            {fresh && (
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-accent" />
            )}
            {NOTIFICATION_LABELS[item.type]}
          </span>
          <RelativeTime iso={item.updatedAt} className="shrink-0 text-xs text-text-muted" />
        </p>
        <p className="mt-0.5 text-sm wrap-break-word text-text-muted">
          {fresh && <span className="sr-only">New: </span>}
          {to ? (
            // The whole row is the link's target area; the sentence stays its accessible name.
            <Link to={to} className="outline-none before:absolute before:inset-0">
              {sentence}
            </Link>
          ) : (
            sentence
          )}
        </p>
        {!item.available && <p className="mt-1 text-xs text-text-muted">No longer available</p>}
      </div>
      {to && (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-4 shrink-0 text-text-muted transition-[color,translate] group-hover:translate-x-0.5 group-hover:text-accent"
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
      )}
    </li>
  );
}
