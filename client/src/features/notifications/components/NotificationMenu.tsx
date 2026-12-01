import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { useLocation } from 'react-router';

import { cn } from '../../../lib/cn';
import { useQueryData } from '../../../lib/useQuery';
import { useAuth } from '../../auth/authContext';
import { UNREAD_COUNT_KEY } from '../api';

// The menu's contents load the first time the bell is opened, not with every page.
const MenuPanel = lazy(() =>
  import('./NotificationMenuPanel').then((mod) => ({ default: mod.NotificationMenuPanel })),
);

/**
 * The bell in the header, for signed-in people, with the unread count (hidden at 0, "9+" above
 * 9). It opens a menu of the latest notifications right there, under the bell on wide screens
 * and across the screen under the header on phones; what it shows is marked read (as on the
 * account page, which keeps the full list: "See all").
 *
 * Not modal: the page stays usable. It closes on Escape (focus back on the bell), a click or
 * tap outside, focus moving elsewhere, and on navigating (e.g. following a notification).
 */
export function NotificationMenu({ className }: { className?: string }) {
  const { state } = useAuth();
  const count = useQueryData<number>(UNREAD_COUNT_KEY, 0);
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const { key } = useLocation();

  // Any navigation (following a notification, "See all", back) closes it.
  const [openedAt, setOpenedAt] = useState(key);
  if (open && openedAt !== key) {
    setOpen(false);
    setOpenedAt(key);
  }

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    // Focus moved to something outside (Tab past the end). A click on plain text inside has
    // no related target and keeps it open.
    const wrapper = wrapperRef.current;
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget;
      if (next instanceof Node && !wrapper?.contains(next)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    wrapper?.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      wrapper?.removeEventListener('focusout', onFocusOut);
    };
  }, [open]);

  if (state.status !== 'signedIn') return null;

  const label =
    count > 0 ? `Notifications, ${count.toLocaleString('en-IN')} unread` : 'Notifications';
  return (
    <div ref={wrapperRef} className={cn('sm:relative', className)}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen((was) => !was);
          setOpenedAt(key);
        }}
        className={cn(
          'relative grid size-11 place-items-center transition-colors hover:text-text',
          open ? 'text-text' : 'text-text-muted',
        )}
      >
        <BellIcon />
        {count > 0 && (
          <span
            aria-hidden="true"
            className="absolute top-1 right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-accent-2 px-1 text-xs leading-none font-semibold text-on-primary tabular-nums"
          >
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>
      {open && (
        <>
          {/* Phones: dims the page under the menu. Taps go through to the page and close it. */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-x-0 top-header bottom-0 z-40 bg-primary/40 sm:hidden"
          />
          <Suspense fallback={null}>
            <MenuPanel id={menuId} />
          </Suspense>
        </>
      )}
    </div>
  );
}

function BellIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      className="size-5"
    >
      <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" strokeLinecap="round" />
    </svg>
  );
}
