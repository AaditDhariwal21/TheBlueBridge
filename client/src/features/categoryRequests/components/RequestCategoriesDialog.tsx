import { useId, useState, type SubmitEvent } from 'react';

import { PROFILE_LIMITS } from '../../../../../shared/limits';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { DialogHeader } from '../../../components/ui/DialogHeader';
import { ApiError } from '../../../lib/api';
import { CategoryPicker } from '../../auth/components/CategoryPicker';
import { useFocusFirstInvalid } from '../../auth/useFocusFirstInvalid';

const { ambassadorCategoriesMin: MIN, ambassadorCategoriesMax: MAX } = PROFILE_LIMITS;

interface RequestCategoriesDialogProps {
  open: boolean;
  /** Her categories now: the starting selection. */
  currentIds: string[];
  /** Sends the request; resolves when done (the parent closes), a rejection is shown here. */
  onSubmit: (categoryIds: string[]) => Promise<void>;
  onClose: () => void;
}

/**
 * Asks for a new set of categories: starts from hers, add and remove (1 to 3 in all). Nothing
 * changes until an admin approves. Stays open while sending and shows a failure inside.
 */
export function RequestCategoriesDialog({
  open,
  currentIds,
  onSubmit,
  onClose,
}: RequestCategoriesDialogProps) {
  const headingId = useId();
  const [busy, setBusy] = useState(false);
  const close = () => {
    if (!busy) onClose();
  };
  return (
    <Dialog open={open} onClose={close} labelledBy={headingId} dismissible={!busy}>
      <DialogHeader
        id={headingId}
        title="Request a change of categories"
        onClose={close}
        closeDisabled={busy}
      />
      {/* Mounted only while open: every opening starts from her current categories. */}
      {open && (
        <RequestForm
          currentIds={currentIds}
          busy={busy}
          setBusy={setBusy}
          onSubmit={onSubmit}
          onCancel={close}
        />
      )}
    </Dialog>
  );
}

function RequestForm({
  currentIds,
  busy,
  setBusy,
  onSubmit,
  onCancel,
}: {
  currentIds: string[];
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onSubmit: (categoryIds: string[]) => Promise<void>;
  onCancel: () => void;
}) {
  const [categoryIds, setCategoryIds] = useState(currentIds);
  const [error, setError] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<string | null>(null);
  const [formRef, focusFirstInvalid] = useFocusFirstInvalid<HTMLFormElement>();

  const unchanged =
    categoryIds.length === currentIds.length && categoryIds.every((id) => currentIds.includes(id));

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const problem =
      categoryIds.length < MIN || categoryIds.length > MAX
        ? `Choose ${MIN} to ${MAX} categories.`
        : unchanged
          ? 'That’s the set you have now. Add or remove at least one category.'
          : undefined;
    setError(problem);
    setFailure(null);
    if (problem) {
      focusFirstInvalid();
      return;
    }
    setBusy(true);
    try {
      await onSubmit(categoryIds);
    } catch (thrown) {
      if (thrown instanceof ApiError) {
        const fieldError = thrown.fields.categoryIds;
        setError(fieldError);
        if (fieldError) focusFirstInvalid();
        setFailure(thrown.message);
      } else {
        setFailure('That didn’t work. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(e) => void handleSubmit(e)}
      aria-busy={busy || undefined}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-gutter py-5 sm:px-6">
        <p className="text-sm text-text-muted">
          Choose the categories you’d like to look after. Until an admin approves, you keep the ones
          you have now, with everything you can do in them.
        </p>
        <CategoryPicker
          legend="Your categories after the change"
          value={categoryIds}
          error={error}
          onChange={setCategoryIds}
        />
        {failure && (
          <p role="alert" className="border-l-2 border-danger pl-3 text-sm text-danger">
            {failure}
          </p>
        )}
      </div>
      <footer className="flex shrink-0 justify-end gap-3 border-t border-border px-gutter py-4 sm:px-6">
        <Button variant="outline" onClick={onCancel} aria-disabled={busy || undefined}>
          Cancel
        </Button>
        <Button type="submit" aria-disabled={busy || undefined}>
          {busy ? 'Sending…' : 'Send request'}
        </Button>
      </footer>
    </form>
  );
}
