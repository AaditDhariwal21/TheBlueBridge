import { useId, useState, type SubmitEvent } from 'react';

import { PROFILE_LIMITS, REVIEW_NOTE_MAX } from '../../../../../shared/limits';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { DialogHeader } from '../../../components/ui/DialogHeader';
import { Field } from '../../../components/ui/Field';
import { Skeleton } from '../../../components/ui/Skeleton';
import { Textarea } from '../../../components/ui/Textarea';
import { ApiError } from '../../../lib/api';
import { useProfileOptions } from '../../application/api';
import { ChoiceGroup } from '../../application/components/ChoiceGroup';
import { CategoryPicker } from '../../auth/components/CategoryPicker';
import { useFocusFirstInvalid } from '../../auth/useFocusFirstInvalid';
import type { PromoteInput } from '../types';

const { ambassadorCategoriesMin: CATEGORIES_MIN, ambassadorCategoriesMax: CATEGORIES_MAX } =
  PROFILE_LIMITS;

type PromoteErrors = Partial<Record<keyof PromoteInput, string>>;

interface PromoteDialogProps {
  open: boolean;
  /** The member being promoted. */
  name: string;
  /** Resolves when done (the parent then closes the dialog); a rejection is shown inside. */
  onConfirm: (input: PromoteInput) => Promise<void>;
  onClose: () => void;
}

/**
 * Member → ambassador, for admins: the categories they will look after (1 to 3, as at sign-up),
 * the hours a week they offer (the sign-up options) and an optional note they'll see on their
 * account. Stays open while saving and shows a failure inside, like ConfirmDialog.
 */
export function PromoteDialog({ open, name, onConfirm, onClose }: PromoteDialogProps) {
  const headingId = useId();
  const [busy, setBusy] = useState(false);
  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Dialog open={open} onClose={close} labelledBy={headingId} dismissible={!busy}>
      <DialogHeader
        id={headingId}
        title={`Make ${name} an ambassador?`}
        onClose={close}
        closeDisabled={busy}
      />
      {/* Mounted only while open: every opening starts from a blank form. */}
      {open && (
        <PromoteForm
          name={name}
          busy={busy}
          setBusy={setBusy}
          onConfirm={onConfirm}
          onCancel={close}
        />
      )}
    </Dialog>
  );
}

function PromoteForm({
  name,
  busy,
  setBusy,
  onConfirm,
  onCancel,
}: {
  name: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onConfirm: (input: PromoteInput) => Promise<void>;
  onCancel: () => void;
}) {
  const options = useProfileOptions();
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [weeklyHours, setWeeklyHours] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<PromoteErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [formRef, focusFirstInvalid] = useFocusFirstInvalid<HTMLFormElement>();

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const trimmed = note.replace(/\s+/g, ' ').trim();
    const next: PromoteErrors = {};
    if (categoryIds.length < CATEGORIES_MIN || categoryIds.length > CATEGORIES_MAX) {
      next.categoryIds = `Choose ${CATEGORIES_MIN} to ${CATEGORIES_MAX} categories.`;
    }
    if (!weeklyHours) next.weeklyHours = 'Choose how many hours a week they can offer.';
    if (trimmed.length > REVIEW_NOTE_MAX) {
      next.note = `Keep it under ${REVIEW_NOTE_MAX} characters.`;
    }
    setErrors(next);
    setFailure(null);
    if (Object.keys(next).length > 0) {
      focusFirstInvalid();
      return;
    }

    setBusy(true);
    try {
      await onConfirm({ categoryIds, weeklyHours, note: trimmed || null });
    } catch (error) {
      if (error instanceof ApiError) {
        const {
          categoryIds: categoriesError,
          weeklyHours: hoursError,
          note: noteError,
        } = error.fields;
        const fromServer: PromoteErrors = {
          ...(categoriesError && { categoryIds: categoriesError }),
          ...(hoursError && { weeklyHours: hoursError }),
          ...(noteError && { note: noteError }),
        };
        setErrors(fromServer);
        if (Object.keys(fromServer).length > 0) focusFirstInvalid();
        setFailure(error.message);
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
          {name} becomes an ambassador at once: they can answer queries and moderate articles in
          their categories. The change is recorded in the activity log.
        </p>

        <CategoryPicker
          legend="Which categories will they look after?"
          value={categoryIds}
          error={errors.categoryIds}
          onChange={setCategoryIds}
        />

        {options.data ? (
          <ChoiceGroup
            name="weeklyHours"
            legend="How many hours a week can they offer?"
            options={options.data.weeklyHours}
            value={weeklyHours}
            error={errors.weeklyHours}
            onChange={setWeeklyHours}
          />
        ) : options.status === 'error' ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-danger">The hours options couldn’t be loaded.</span>
            <Button variant="outline" onClick={options.retry}>
              Try again
            </Button>
          </div>
        ) : (
          <div aria-busy="true" className="grid gap-2 sm:grid-cols-2">
            <span className="sr-only">Loading the hours options…</span>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-11" />
            ))}
          </div>
        )}

        <Field
          label="Message to them (optional)"
          hint={`They see it on their account as a note from the admin, with the date. Up to ${REVIEW_NOTE_MAX} characters; also kept in the activity log.`}
          error={errors.note}
        >
          {(control) => (
            <Textarea
              {...control}
              rows={2}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
              }}
            />
          )}
        </Field>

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
          {busy ? 'Promoting…' : 'Make ambassador'}
        </Button>
      </footer>
    </form>
  );
}
