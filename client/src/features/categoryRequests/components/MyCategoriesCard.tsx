import { useRef, useState } from 'react';

import { Button } from '../../../components/ui/Button';
import { dangerTextClasses } from '../../../components/ui/buttonClasses';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { Skeleton } from '../../../components/ui/Skeleton';
import { useToast } from '../../../components/ui/toast';
import { useHashTarget } from '../../../lib/useHashTarget';
import { useQuery } from '../../../lib/useQuery';
import { TeamMessage } from '../../auth/components/TeamMessage';
import { ACCOUNT_SECTIONS } from '../../auth/paths';
import type { Me } from '../../auth/types';
import { fetchMyRequest, MY_REQUEST_KEY, requestCategories, withdrawRequest } from '../api';
import { CategoryChange, CategoryTags } from './CategoryChange';
import { RequestCategoriesDialog } from './RequestCategoriesDialog';

const DATE = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });

/**
 * An ambassador's categories on her account page, with "Request a change": what she looks
 * after now, her waiting request (now vs asked for, and Withdraw), or the outcome of her
 * latest one with the admin's note. Her categories and powers change only on approval.
 */
export function MyCategoriesCard({ me }: { me: Me }) {
  const ref = useRef<HTMLElement>(null);
  const latest = useQuery(MY_REQUEST_KEY, fetchMyRequest);
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  useHashTarget(ACCOUNT_SECTIONS.categories, ref, latest.status !== 'loading');

  const request = latest.data ?? null;
  const pending = request?.status === 'pending' ? request : null;
  // A decision is shown until she asks again; a withdrawn request needs no mention.
  const decided = request?.status === 'approved' || request?.status === 'rejected' ? request : null;

  const submit = async (categoryIds: string[]) => {
    latest.set(await requestCategories(categoryIds));
    setAsking(false);
    toast.success('Request sent. An admin will review it.');
  };

  const withdraw = async () => {
    if (!pending) return;
    latest.set(await withdrawRequest(pending.id));
    setWithdrawing(false);
    toast.success('Your request is withdrawn.');
  };

  return (
    <section
      ref={ref}
      id={ACCOUNT_SECTIONS.categories}
      aria-labelledby="my-categories-title"
      aria-busy={latest.status === 'loading' || undefined}
      className="flex scroll-mt-24 flex-col gap-5 border border-border bg-surface p-5 sm:p-8"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="my-categories-title" className="text-h3">
            Your categories
          </h2>
          <p className="mt-1 text-sm text-text-muted">
            You answer queries and moderate in these, one to three in all.
          </p>
        </div>
        {latest.status === 'ready' && !pending && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setAsking(true);
            }}
            aria-haspopup="dialog"
          >
            Request a change
          </Button>
        )}
      </div>

      <CategoryTags categories={me.categories} />

      {latest.status === 'loading' && (
        <div>
          <span className="sr-only">Loading your request…</span>
          <Skeleton className="h-16 w-full" />
        </div>
      )}
      {latest.status === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-danger">Your change request couldn’t be loaded.</span>
          <Button variant="outline" size="sm" onClick={latest.retry}>
            Try again
          </Button>
        </div>
      )}

      {pending && (
        <div role="status" className="flex flex-col gap-4 border-l-2 border-warning bg-bg p-4">
          <div>
            <p className="font-medium">Waiting for an admin</p>
            <p className="text-sm text-text-muted">
              Sent {DATE.format(new Date(pending.createdAt))}. Until it’s approved you keep your
              categories as they are.
            </p>
          </div>
          <CategoryChange request={{ current: me.categories, requested: pending.requested }} />
          <div>
            <button
              type="button"
              onClick={() => {
                setWithdrawing(true);
              }}
              aria-haspopup="dialog"
              className={dangerTextClasses('-ml-2')}
            >
              Withdraw request
            </button>
          </div>
        </div>
      )}

      {decided && (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            {decided.status === 'approved'
              ? 'Your latest change request was approved'
              : 'Your latest change request wasn’t approved'}
            {decided.reviewedAt && ` on ${DATE.format(new Date(decided.reviewedAt))}`}.
          </p>
          {decided.reviewNote && <TeamMessage note={decided.reviewNote} />}
        </div>
      )}

      <RequestCategoriesDialog
        open={asking}
        currentIds={me.categories.map((category) => category.id)}
        onSubmit={submit}
        onClose={() => {
          setAsking(false);
        }}
      />
      <ConfirmDialog
        open={withdrawing}
        title="Withdraw your request?"
        confirmLabel="Withdraw"
        busyLabel="Withdrawing…"
        tone="danger"
        onClose={() => {
          setWithdrawing(false);
        }}
        onConfirm={withdraw}
      >
        <p>Your categories stay as they are. You can send a new request at any time.</p>
      </ConfirmDialog>
    </section>
  );
}
