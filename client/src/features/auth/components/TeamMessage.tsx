import { useId } from 'react';

const DATE = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });

/**
 * A note an admin wrote to her, as she sees it: by default the one on her application
 * ("Message from the Blue Bridge team"); with `title` and `date`, e.g. the note that came with
 * her latest role change. Plain text, rendered as text.
 */
export function TeamMessage({
  note,
  title = 'Message from the Blue Bridge team',
  date,
}: {
  note: string;
  title?: string;
  /** ISO time the note was written; shown after the title. */
  date?: string;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="border-l-2 border-accent bg-surface p-4">
      <h2 id={titleId} className="font-sans text-xs tracking-caps text-text-muted uppercase">
        {title}
        {date && (
          <>
            {' '}
            · <time dateTime={date}>{DATE.format(new Date(date))}</time>
          </>
        )}
      </h2>
      <p className="mt-2 wrap-break-word whitespace-pre-line text-text">{note}</p>
    </section>
  );
}
