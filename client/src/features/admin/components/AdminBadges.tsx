import { cn } from '../../../lib/cn';

/** A count of what waits ("3 waiting"); nothing when none does. */
export function CountBadge({
  count,
  className,
}: {
  count: number | undefined;
  className?: string;
}) {
  if (!count) return null;
  return (
    <span
      className={cn(
        'inline-flex min-w-6 items-center justify-center rounded-full bg-primary px-2 text-xs leading-6 font-medium text-on-primary',
        className,
      )}
    >
      {count.toLocaleString('en-IN')}
      <span className="sr-only"> waiting</span>
    </span>
  );
}
