import { useState } from 'react';

import { REVIEW_NOTE_MAX } from '../../../../../shared/limits';
import { Avatar } from '../../../components/ui/Avatar';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { LoadMoreButton } from '../../../components/ui/LoadMoreButton';
import { Skeleton } from '../../../components/ui/Skeleton';
import { StateMessage } from '../../../components/ui/StateMessage';
import { useToast } from '../../../components/ui/toast';
import { ApiError } from '../../../lib/api';
import { updateQueryData } from '../../../lib/queryCache';
import { usePagedList } from '../../../lib/usePagedList';
import { RelativeTime } from '../../blogs/components/shared/RelativeTime';
import {
  decideRequest,
  fetchPendingRequests,
  PENDING_REQUESTS_KEY,
  REQUESTS_PAGE_SIZE,
} from '../../categoryRequests/api';
import { CategoryChange } from '../../categoryRequests/components/CategoryChange';
import type { AdminCategoryRequest } from '../../categoryRequests/types';
import { refreshUnreadCount } from '../../notifications/api';
import type { AdminOverview } from '../types';

const NOTE_HINT = `They see it on their account as a message from the Blue Bridge team. Up to ${REVIEW_NOTE_MAX} characters; also kept in the activity log.`;

/**
 * Ambassadors' waiting category change requests, newest first: who asked, the categories they
 * have now and the set they asked for (what is added and removed), and Approve / Reject with an
 * optional note. Approving replaces their categories at once; either way it is logged, and
 * they are told. Another admin's decision is reported here rather than repeated.
 */
export function AdminCategoryRequests() {
  const list = usePagedList(PENDING_REQUESTS_KEY, fetchPendingRequests, {
    pageSize: REQUESTS_PAGE_SIZE,
  });
  const { items, status } = list;
  const firstLoad = status === 'loading' && items.length === 0;

  return (
    <section aria-labelledby="admin-requests-title" aria-busy={status === 'loading' || undefined}>
      <h2 id="admin-requests-title" className="text-h2">
        Category requests
      </h2>
      <p className="mt-2 max-w-reading text-sm text-text-muted">
        Ambassadors asking to look after different categories. Until you decide, they keep the ones
        they have.
      </p>

      <div className="mt-6">
        {firstLoad && (
          <ul className="flex flex-col gap-4">
            <li className="sr-only">Loading…</li>
            {[0, 1].map((i) => (
              <li key={i} className="border border-border bg-surface p-5">
                <div className="flex items-center gap-3">
                  <Skeleton className="size-11 shrink-0 rounded-full" />
                  <div className="flex-1">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="mt-2 h-3 w-24" />
                  </div>
                </div>
                <Skeleton className="mt-5 h-16 w-full" />
              </li>
            ))}
          </ul>
        )}

        {status === 'error' && items.length === 0 && (
          <StateMessage
            role="alert"
            title="The requests couldn’t be loaded"
            action={
              <Button variant="outline" onClick={list.retry}>
                Try again
              </Button>
            }
          >
            Check your connection and try again.
          </StateMessage>
        )}

        {status === 'ready' && items.length === 0 && (
          <StateMessage title="No requests waiting">
            When an ambassador asks to change their categories, the request appears here.
          </StateMessage>
        )}

        {items.length > 0 && (
          <ul className="flex flex-col gap-4">
            {items.map((request) => (
              <RequestRow
                key={request.id}
                request={request}
                onDecided={() => {
                  list.update((current) => current.filter((r) => r.id !== request.id));
                  updateQueryData<AdminOverview>('admin/overview', (overview) => ({
                    ...overview,
                    categoryRequests: {
                      pending: Math.max(0, overview.categoryRequests.pending - 1),
                    },
                  }));
                  refreshUnreadCount();
                }}
              />
            ))}
          </ul>
        )}
        <LoadMoreButton list={list} failureMessage="Couldn’t load more requests." />
      </div>
    </section>
  );
}

function RequestRow({
  request,
  onDecided,
}: {
  request: AdminCategoryRequest;
  onDecided: () => void;
}) {
  const toast = useToast();
  const [acting, setActing] = useState<'approve' | 'reject' | null>(null);
  const { requester } = request;
  const headingId = `request-${request.id}`;

  const decide = async (decision: 'approve' | 'reject', note: string | null) => {
    try {
      await decideRequest(request.id, decision, note);
    } catch (error) {
      // Decided or withdrawn meanwhile: nothing to do here any more.
      if (error instanceof ApiError && error.status === 409) {
        setActing(null);
        toast.info(error.message);
        onDecided();
        return;
      }
      throw error;
    }
    setActing(null);
    toast.success(
      decision === 'approve'
        ? `${requester.name}’s categories are changed.`
        : `${requester.name}’s categories stay as they are.`,
    );
    onDecided();
  };

  return (
    <li
      aria-labelledby={headingId}
      className="flex flex-col gap-5 border border-border bg-surface p-5 sm:p-6"
    >
      <div className="flex items-center gap-3">
        <Avatar user={requester} size="lg" />
        <div className="min-w-0 flex-1">
          <h3 id={headingId} className="truncate font-medium">
            {requester.name}
          </h3>
          <p className="truncate text-sm text-text-muted">
            {requester.occupation} · asked <RelativeTime iso={request.createdAt} />
          </p>
        </div>
      </div>

      <CategoryChange request={request} />

      <div className="flex flex-wrap justify-end gap-3">
        <Button
          variant="danger-outline"
          onClick={() => {
            setActing('reject');
          }}
          aria-haspopup="dialog"
        >
          Reject
        </Button>
        <Button
          onClick={() => {
            setActing('approve');
          }}
          aria-haspopup="dialog"
        >
          Approve
        </Button>
      </div>

      <ConfirmDialog
        open={acting === 'approve'}
        title={`Approve ${requester.name}’s request?`}
        confirmLabel="Approve"
        busyLabel="Approving…"
        reason={{ label: 'Message to them (optional)', max: REVIEW_NOTE_MAX, hint: NOTE_HINT }}
        onClose={() => {
          setActing(null);
        }}
        onConfirm={(note) => decide('approve', note)}
      >
        <p>
          Their categories become {request.requested.map((c) => c.name).join(', ')} at once: they
          answer queries and moderate there from now on.
        </p>
        <p className="mt-2">The change is recorded in the activity log.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={acting === 'reject'}
        title={`Reject ${requester.name}’s request?`}
        confirmLabel="Reject"
        busyLabel="Rejecting…"
        tone="danger"
        reason={{ label: 'Message to them (optional)', max: REVIEW_NOTE_MAX, hint: NOTE_HINT }}
        onClose={() => {
          setActing(null);
        }}
        onConfirm={(note) => decide('reject', note)}
      >
        <p>Their categories stay as they are. They can send a new request later.</p>
      </ConfirmDialog>
    </li>
  );
}
