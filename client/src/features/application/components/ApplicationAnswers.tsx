import { DetailList } from '../../members/components/ProfileDetails';
import { applicationRows } from '../detailsRows';
import type { ApplicationDetails } from '../types';

/**
 * Her own application answers, folded under "Your application answers" (closed at first), the
 * same on every account page: approved (the profile card) and waiting for approval. Nothing
 * when none are answered yet.
 */
export function ApplicationAnswers({ details }: { details: ApplicationDetails }) {
  const rows = applicationRows(details);
  if (rows.length === 0) return null;
  return (
    <details className="group border-t border-border pt-4">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium text-text marker:hidden">
        Your application answers
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          className="size-4 shrink-0 transition-transform group-open:rotate-180"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <div className="pt-3">
        <DetailList rows={rows} />
      </div>
    </details>
  );
}
