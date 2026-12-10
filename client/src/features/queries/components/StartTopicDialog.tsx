import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';

import { Button } from '../../../components/ui/Button';
import { CharacterCount } from '../../../components/ui/CharacterCount';
import { Field } from '../../../components/ui/Field';
import { Input } from '../../../components/ui/Input';
import { Textarea } from '../../../components/ui/Textarea';
import { ApiError } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { useBackdropDismiss } from '../../../lib/useBackdropDismiss';
import { CategoryChoice } from '../../blogs/components/shared/CategoryChoice';
import { CloseIcon } from '../../blogs/components/shared/Icons';
import type { Category } from '../../categories/types';
import {
  QUERY_RULES,
  validateTopicDraft,
  type TopicDraft,
  type TopicDraftErrors,
} from '../model/validation';
import type { QueryTopic } from '../model/types';
import { useStartTopic } from '../state/hooks';

const EMPTY: TopicDraft = { categoryId: '', title: '', description: '' };

interface StartTopicDialogProps {
  open: boolean;
  /** Categories that have no topic yet (only admins open this). */
  categories: Category[];
  onClose: () => void;
  onStarted: (topic: QueryTopic) => void;
}

/**
 * "Start a topic", for admins: a category without one, a title (the category's name until the
 * admin writes their own) and what people can ask there. Native dialog: inert background, Escape
 * closes, focus returns to the opener.
 */
export function StartTopicDialog({ open, categories, onClose, onStarted }: StartTopicDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const firstCategoryRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const headingId = useId();

  const [draft, setDraft] = useState<TopicDraft>(EMPTY);
  const [errors, setErrors] = useState<TopicDraftErrors>({});
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const startTopic = useStartTopic();
  const close = () => {
    if (!saving) onClose();
  };
  useBackdropDismiss(dialogRef, close, !saving);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      firstCategoryRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const update = (next: TopicDraft) => {
    setDraft(next);
    if (attempted) setErrors(validateTopicDraft(next).errors);
  };

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setAttempted(true);
    setFailure(null);
    const { values, errors: found } = validateTopicDraft(draft);
    setErrors(found);
    if (!values) {
      if (found.categoryId) firstCategoryRef.current?.focus();
      else if (found.title) titleRef.current?.focus();
      else descriptionRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      const topic = await startTopic(values);
      setDraft(EMPTY);
      setAttempted(false);
      onStarted(topic);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CONFLICT') {
        setErrors({ categoryId: 'This category already has a topic.' });
      } else if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
        setErrors(error.fields);
      } else {
        setFailure(
          error instanceof ApiError && error.status === 403
            ? error.message
            : 'The topic couldn’t be started. Please try again.',
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const r = QUERY_RULES;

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
        'sm:m-auto sm:h-auto sm:max-h-[min(92dvh,44rem)] sm:w-[calc(100%-3rem)] sm:max-w-144 sm:border sm:border-border',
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
            Start a topic
          </h2>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto overscroll-contain px-gutter py-6 sm:px-6">
          <p className="text-sm text-text-muted">
            Where members ask about one category, publicly or privately, and its ambassadors answer.
            Each category has one topic.
          </p>

          <CategoryChoice
            legend="Category"
            mode="single"
            options={categories}
            onRetry={() => undefined}
            value={draft.categoryId ? [draft.categoryId] : []}
            onChange={([id = '']) => {
              const previous = categories.find((c) => c.id === draft.categoryId);
              const category = categories.find((c) => c.id === id);
              // Name it after the category, unless the admin has written their own title.
              const generated = draft.title.trim() === '' || draft.title === previous?.name;
              update({
                ...draft,
                categoryId: id,
                title: generated && category ? category.name : draft.title,
              });
            }}
            error={errors.categoryId}
            firstRef={firstCategoryRef}
          />

          <Field
            label="Title"
            error={errors.title}
            hint="Filled in from the category. You can change it."
          >
            {(control) => (
              <div>
                <Input
                  {...control}
                  ref={titleRef}
                  name="title"
                  autoComplete="off"
                  maxLength={r.topicTitleMax + 20}
                  value={draft.title}
                  onChange={(e) => {
                    update({ ...draft, title: e.target.value });
                  }}
                  className="font-display text-h3"
                />
                <div className="mt-1 flex justify-end">
                  <CharacterCount
                    count={draft.title.trim().length}
                    min={r.topicTitleMin}
                    max={r.topicTitleMax}
                  />
                </div>
              </div>
            )}
          </Field>

          <Field
            label="What can people ask here?"
            error={errors.description}
            hint={`${r.topicDescriptionMin}–${r.topicDescriptionMax} characters, shown with the topic.`}
          >
            {(control) => (
              <div>
                <Textarea
                  {...control}
                  ref={descriptionRef}
                  name="description"
                  rows={3}
                  value={draft.description}
                  onChange={(e) => {
                    update({ ...draft, description: e.target.value });
                  }}
                  placeholder="Contracts, workplace rights, property and paperwork, in plain words."
                />
                <div className="mt-1 flex justify-end">
                  <CharacterCount
                    count={draft.description.trim().length}
                    min={r.topicDescriptionMin}
                    max={r.topicDescriptionMax}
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
            {saving ? 'Starting…' : 'Start topic'}
          </Button>
        </footer>
      </form>
    </dialog>
  );
}
