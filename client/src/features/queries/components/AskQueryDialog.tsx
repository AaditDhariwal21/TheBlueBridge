import { useEffect, useId, useRef, useState, type ReactNode, type SubmitEvent } from 'react';

import { Button } from '../../../components/ui/Button';
import { CharacterCount } from '../../../components/ui/CharacterCount';
import { Field } from '../../../components/ui/Field';
import { Textarea } from '../../../components/ui/Textarea';
import { ApiError } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { useBackdropDismiss } from '../../../lib/useBackdropDismiss';
import { CloseIcon, GlobeIcon, LockIcon } from '../../blogs/components/shared/Icons';
import {
  QUERY_RULES,
  validateQueryDraft,
  type QueryDraft,
  type QueryDraftErrors,
} from '../model/validation';
import type { Query, QueryTopic, QueryVisibility } from '../model/types';
import { useAskQuery } from '../state/hooks';

interface AskQueryDialogProps {
  open: boolean;
  /** The topic to ask in: the one being read. */
  topic: QueryTopic;
  onClose: () => void;
  onAsked: (query: Query) => void;
}

const VISIBILITY_OPTIONS: readonly {
  value: QueryVisibility;
  label: string;
  icon: ReactNode;
  text: string;
}[] = [
  {
    value: 'public',
    label: 'Public',
    icon: <GlobeIcon className="size-5" />,
    text: 'Every signed-in member can read it and its answers. The topic’s ambassadors answer.',
  },
  {
    value: 'private',
    label: 'Private',
    icon: <LockIcon className="size-5" />,
    text: 'Only you, the ambassadors of this topic and admins can see it and its answers.',
  },
];

const EMPTY_DRAFT: QueryDraft = { visibility: null, anonymous: false, body: '' };

/**
 * "Ask in Finance": who can see it (chosen explicitly: nothing is preselected, so a
 * query is never made public by accident, and it can't be changed later), and the question.
 * Same native-dialog pattern as the other composers: inert background, Escape closes, focus
 * returns to the opener. The first invalid field takes focus on submit.
 */
export function AskQueryDialog({ open, topic, onClose, onAsked }: AskQueryDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const firstVisibilityRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const headingId = useId();
  const visibilityName = useId();
  const visibilityErrorId = useId();
  const permanenceId = useId();
  const anonymousHintId = useId();
  const countId = useId();

  const askQuery = useAskQuery();
  // The draft stays while the page is open.
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [errors, setErrors] = useState<QueryDraftErrors>({});
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const close = () => {
    if (!saving) onClose();
  };
  useBackdropDismiss(dialogRef, close, !saving);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Not the visibility choice: a focus ring there would look like a choice already made.
      bodyRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const update = (next: QueryDraft) => {
    setDraft(next);
    if (attempted) setErrors(validateQueryDraft(next).errors);
  };

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setAttempted(true);
    setFailure(null);
    const { values, errors: found } = validateQueryDraft(draft);
    setErrors(found);
    if (!values) {
      if (found.visibility) firstVisibilityRef.current?.focus();
      else bodyRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      const query = await askQuery({ topicId: topic.id, ...values });
      setDraft(EMPTY_DRAFT);
      setAttempted(false);
      onAsked(query);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
        setErrors(error.fields);
      } else {
        setFailure(
          error instanceof ApiError && error.status === 403
            ? error.message
            : 'Your query couldn’t be posted. Please try again.',
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onClose={onClose}
      onCancel={(e) => {
        if (saving) e.preventDefault();
      }}
      className={cn(
        'm-0 size-full max-h-none max-w-none bg-bg p-0 text-text open:flex open:flex-col',
        'backdrop:bg-primary/60',
        'sm:m-auto sm:h-auto sm:max-h-[min(92dvh,48rem)] sm:w-[calc(100%-3rem)] sm:max-w-144 sm:border sm:border-border',
      )}
    >
      <form
        noValidate
        onSubmit={(e) => void handleSubmit(e)}
        className="flex min-h-0 flex-1 flex-col motion-safe:animate-sheet"
      >
        <header className="flex shrink-0 items-center gap-2 border-b border-border px-2 py-2 sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            aria-disabled={saving || undefined}
            title="Close"
            className="grid size-11 place-items-center text-text-muted transition-colors hover:bg-surface hover:text-text active:bg-border/50 aria-disabled:opacity-50 sm:order-last sm:-mr-3"
          >
            <CloseIcon className="size-5" />
          </button>
          <h2 id={headingId} className="flex-1 text-h3">
            Ask in {topic.category.name}
          </h2>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto overscroll-contain px-gutter py-6 sm:px-6">
          <div>
            {errors.topicId && (
              <p role="alert" className="mb-3 text-sm text-danger">
                {errors.topicId}
              </p>
            )}
            <p className="text-sm text-text-muted">{topic.description}</p>
            {!topic.hasAmbassadors && (
              <p
                role="status"
                className="mt-3 border-l-2 border-accent-soft pl-3 text-sm text-text-muted"
              >
                <span className="font-medium text-text">No ambassadors yet.</span>{' '}
                {topic.category.name} has no ambassadors right now. You can still ask: admins see
                every query, and an ambassador can answer once one joins.
              </p>
            )}
          </div>

          <fieldset
            aria-describedby={
              [permanenceId, errors.visibility && visibilityErrorId].filter(Boolean).join(' ') ||
              undefined
            }
          >
            <legend className="text-sm text-text-muted">Who can see it?</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {VISIBILITY_OPTIONS.map((option, i) => (
                <label
                  key={option.value}
                  className={cn(
                    'grid h-full cursor-pointer grid-cols-[auto_1fr] gap-x-3 border bg-surface p-4 transition-colors',
                    'border-border hover:border-border-strong',
                    'has-checked:border-primary has-checked:bg-primary has-checked:text-on-primary',
                    'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus',
                    errors.visibility && 'border-danger',
                  )}
                >
                  <input
                    ref={i === 0 ? firstVisibilityRef : undefined}
                    type="radio"
                    name={visibilityName}
                    value={option.value}
                    checked={draft.visibility === option.value}
                    onChange={() => {
                      // A private query is never anonymous: choosing it clears the option.
                      update({
                        ...draft,
                        visibility: option.value,
                        anonymous: option.value === 'public' && draft.anonymous,
                      });
                    }}
                    className="sr-only"
                  />
                  <span aria-hidden="true" className="row-span-2 mt-0.5">
                    {option.icon}
                  </span>
                  <span className="font-medium">{option.label}</span>
                  <span className="mt-1 text-sm opacity-80">{option.text}</span>
                </label>
              ))}
            </div>
            <p id={permanenceId} className="mt-2 text-xs text-text-muted">
              You can’t change this after posting.
            </p>
            {errors.visibility && (
              <p id={visibilityErrorId} role="alert" className="mt-1 text-sm text-danger">
                {errors.visibility}
              </p>
            )}
          </fieldset>

          {draft.visibility === 'public' && (
            <div>
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-text">
                <input
                  type="checkbox"
                  name="anonymous"
                  checked={draft.anonymous}
                  onChange={(e) => {
                    update({ ...draft, anonymous: e.target.checked });
                  }}
                  aria-describedby={anonymousHintId}
                  className="peer sr-only"
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    'grid size-4 shrink-0 place-items-center border transition-colors',
                    'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus',
                    draft.anonymous
                      ? 'border-primary bg-primary text-on-primary'
                      : 'border-border-strong',
                  )}
                >
                  {draft.anonymous && (
                    <svg viewBox="0 0 16 16" className="size-3" fill="none">
                      <path d="M3 8.5l3 3 7-7" stroke="currentColor" strokeWidth="2" />
                    </svg>
                  )}
                </span>
                Post anonymously
              </label>
              <p id={anonymousHintId} className="text-xs text-text-muted">
                Your name, photo and occupation are hidden from other members, ambassadors and
                admins in the app, on this query and on your replies under it. You can’t undo this
                after posting, and you can’t delete the query yourself.
              </p>
              {errors.anonymous && (
                <p role="alert" className="mt-1 text-sm text-danger">
                  {errors.anonymous}
                </p>
              )}
            </div>
          )}

          <Field label="Your query" error={errors.body}>
            {(control) => (
              <div>
                <Textarea
                  {...control}
                  aria-describedby={
                    [control['aria-describedby'], countId].filter(Boolean).join(' ') || undefined
                  }
                  ref={bodyRef}
                  name="body"
                  rows={5}
                  value={draft.body}
                  onChange={(e) => {
                    update({ ...draft, body: e.target.value });
                  }}
                  placeholder="What would you like to ask? Add the details that help someone answer."
                />
                <div className="mt-1 flex justify-end">
                  <CharacterCount
                    id={countId}
                    count={draft.body.trim().length}
                    max={QUERY_RULES.bodyMax}
                  />
                </div>
              </div>
            )}
          </Field>

          {failure && (
            <p role="alert" className="text-sm text-danger">
              {failure}
            </p>
          )}
        </div>

        <footer className="flex shrink-0 justify-end gap-3 border-t border-border px-gutter py-4 sm:px-6">
          <Button variant="outline" onClick={close} aria-disabled={saving || undefined}>
            Cancel
          </Button>
          <Button type="submit" aria-disabled={saving || undefined}>
            {saving ? 'Posting…' : 'Post query'}
          </Button>
        </footer>
      </form>
    </dialog>
  );
}
