import { cn } from '../../../lib/cn';
import { CheckIcon, GlobeIcon, LockIcon } from '../../blogs/components/shared/Icons';
import type { QueryStatus, QueryVisibility } from '../model/types';

const BADGE = 'inline-flex items-center gap-1 border px-1.5 text-xs leading-5 font-medium';

/**
 * Who can see a query, never by colour alone: a padlock and "Private", or a globe and
 * "Public" (`quiet` shows nothing for public, where it is the default).
 */
export function VisibilityBadge({
  visibility,
  quiet = false,
  className,
}: {
  visibility: QueryVisibility;
  quiet?: boolean;
  className?: string;
}) {
  if (visibility === 'public' && quiet) return null;
  return visibility === 'private' ? (
    <span className={cn(BADGE, 'border-primary bg-primary text-on-primary', className)}>
      <LockIcon className="size-3.5" />
      Private
    </span>
  ) : (
    <span className={cn(BADGE, 'border-border-strong text-text-muted', className)}>
      <GlobeIcon className="size-3.5" />
      Public
    </span>
  );
}

/** On the asker's own anonymous query: hers, though no one else can tell. */
export function AnonymousBadge({ className }: { className?: string }) {
  return (
    <span className={cn(BADGE, 'border-border-strong text-text', className)}>Yours, anonymous</span>
  );
}

/** Answered (a tick, in the success colour) or Unanswered (muted outline). */
export function StatusBadge({ status, className }: { status: QueryStatus; className?: string }) {
  return status === 'answered' ? (
    <span className={cn(BADGE, 'border-success/50 text-success', className)}>
      <CheckIcon className="size-3.5" />
      Answered
    </span>
  ) : (
    <span className={cn(BADGE, 'border-border text-text-muted', className)}>Unanswered</span>
  );
}
