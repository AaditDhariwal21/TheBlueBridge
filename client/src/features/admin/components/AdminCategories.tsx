import { useId, useState, type SubmitEvent } from 'react';

import {
  CATEGORY_NAME_LIMITS,
  categoryNameKey,
  categoryNameProblem,
  normalizeCategoryName,
} from '../../../../../shared/categories';
import { Button } from '../../../components/ui/Button';
import { CategoryDot } from '../../../components/ui/CategoryDot';
import { Dialog } from '../../../components/ui/Dialog';
import { DialogHeader } from '../../../components/ui/DialogHeader';
import { Field } from '../../../components/ui/Field';
import { Input } from '../../../components/ui/Input';
import { Skeleton } from '../../../components/ui/Skeleton';
import { StateMessage } from '../../../components/ui/StateMessage';
import { useToast } from '../../../components/ui/toast';
import { ApiError } from '../../../lib/api';
import { CATEGORY_COLOR_LABEL, type CategoryColor } from '../../../lib/categoryColor';
import { cn } from '../../../lib/cn';
import { updateQueryData } from '../../../lib/queryCache';
import { useQuery } from '../../../lib/useQuery';
import { useFocusFirstInvalid } from '../../auth/useFocusFirstInvalid';
import type { Category } from '../../categories/types';
import { createCategory, fetchAdminCategories, updateCategory } from '../api';
import { ADMIN_REASON_MAX } from '../rules';
import type { AdminCategories as AdminCategoriesData, PaletteEntry } from '../types';

const ADMIN_KEY = 'admin/categories';
/** The list everyone reads (features/categories/useCategories.ts). */
const PUBLIC_KEY = 'categories';

const byName = (a: Category, b: Category) => a.name.localeCompare(b.name, 'en');

/** Puts a saved category into both cached lists, so every page shows it at once. */
function remember(saved: Category): void {
  updateQueryData<AdminCategoriesData>(ADMIN_KEY, (data) => {
    const categories = [...data.categories.filter((c) => c.id !== saved.id), saved].sort(byName);
    return {
      categories,
      palette: data.palette.map((entry) => ({
        color: entry.color,
        categoryId: categories.find((c) => c.color === entry.color)?.id ?? null,
      })),
    };
  });
  updateQueryData<Category[]>(PUBLIC_KEY, (list) =>
    [...list.filter((c) => c.id !== saved.id), saved].sort(byName),
  );
}

/**
 * Categories, for admins: add one, or rename or recolour one. Never delete. Each category has
 * its own colour from a fixed palette; names are unique ignoring case and saved with each word
 * capitalised. The API checks all of it again (and the database enforces it).
 */
export function AdminCategories() {
  const query = useQuery(ADMIN_KEY, fetchAdminCategories);
  const [editing, setEditing] = useState<Category | null>(null);
  const data = query.data;

  return (
    <section aria-labelledby="admin-categories-title">
      <h2 id="admin-categories-title" className="text-h2">
        Categories
      </h2>
      <p className="mt-1 text-sm text-text-muted">
        Articles, queries and ambassadors are organised by category. Changes show everywhere at
        once. Categories can’t be deleted. Ambassadors don’t get a new category automatically: they
        ask for it from their account.
      </p>

      <div className="mt-6" aria-busy={query.status === 'loading' || undefined}>
        {data ? (
          <div className="flex flex-col gap-8">
            <CategoryList categories={data.categories} onEdit={setEditing} />
            <AddCategory data={data} />
          </div>
        ) : query.status === 'error' ? (
          <StateMessage
            role="alert"
            headingLevel="h3"
            title="The categories didn’t load"
            action={
              <Button variant="outline" onClick={query.retry}>
                Try again
              </Button>
            }
          >
            Check your connection and try again.
          </StateMessage>
        ) : (
          <div className="flex flex-col gap-3">
            <span className="sr-only">Loading the categories…</span>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        )}
      </div>

      {data && (
        <EditCategoryDialog
          category={editing}
          data={data}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
    </section>
  );
}

function CategoryList({
  categories,
  onEdit,
}: {
  categories: Category[];
  onEdit: (category: Category) => void;
}) {
  if (categories.length === 0) {
    return (
      <StateMessage role="status" headingLevel="h3" title="No categories yet">
        Add the first one below.
      </StateMessage>
    );
  }
  return (
    <ul aria-label="Categories" className="divide-y divide-border border-y border-border">
      {categories.map((category) => (
        <li key={category.id} className="flex min-h-14 items-center gap-3 py-2">
          <CategoryDot color={category.color} className="size-3" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium wrap-break-word">{category.name}</span>
            <span className="block text-xs text-text-muted">
              {CATEGORY_COLOR_LABEL[category.color]}
            </span>
          </span>
          <Button
            variant="subtle"
            size="sm"
            aria-haspopup="dialog"
            onClick={() => {
              onEdit(category);
            }}
          >
            Edit<span className="sr-only"> {category.name}</span>
          </Button>
        </li>
      ))}
    </ul>
  );
}

interface Draft {
  name: string;
  color: CategoryColor | null;
  reason: string;
}

type DraftErrors = Partial<Record<keyof Draft, string>>;

/**
 * The client's quick checks, with the API's rules (shared/categories.ts): a name of 2 to 30
 * characters that no other category has (ignoring case), and a free colour.
 */
function validate(draft: Draft, data: AdminCategoriesData, ownId: string | null): DraftErrors {
  const errors: DraftErrors = {};
  const name = normalizeCategoryName(draft.name);
  const problem = categoryNameProblem(name);
  if (problem !== null) errors.name = problem;
  else if (
    data.categories.some((c) => c.id !== ownId && categoryNameKey(c.name) === categoryNameKey(name))
  ) {
    errors.name = 'There’s already a category with this name.';
  }
  if (draft.color === null) errors.color = 'Choose a colour.';
  else if (!isFree(data.palette, draft.color, ownId))
    errors.color = 'Another category uses this colour.';
  if (draft.reason.trim().length > ADMIN_REASON_MAX)
    errors.reason = `Keep the reason under ${ADMIN_REASON_MAX} characters.`;
  return errors;
}

const isFree = (palette: PaletteEntry[], color: CategoryColor, ownId: string | null) =>
  palette.some((p) => p.color === color && (p.categoryId === null || p.categoryId === ownId));

/** The API's field errors, or a message for anything else. */
function apiProblem(error: unknown): { fields: DraftErrors; message: string | null } {
  if (error instanceof ApiError) {
    const fields: DraftErrors = {};
    for (const key of ['name', 'color', 'reason'] as const) {
      const message = error.fields[key];
      if (message) fields[key] = message;
    }
    if (Object.keys(fields).length > 0) return { fields, message: null };
    if (error.status === 0) return { fields, message: 'Check your connection, then try again.' };
    if (error.code === 'RATE_LIMITED')
      return { fields, message: 'Too many changes at once. Please wait a minute and try again.' };
  }
  return { fields: {}, message: 'That didn’t save. Please try again.' };
}

function AddCategory({ data }: { data: AdminCategoriesData }) {
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>({ name: '', color: null, reason: '' });
  const [errors, setErrors] = useState<DraftErrors>({});
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [formRef, focusFirstInvalid] = useFocusFirstInvalid<HTMLFormElement>();
  const free = data.palette.filter((p) => p.categoryId === null);

  const update = (next: Draft) => {
    setDraft(next);
    if (attempted) setErrors(validate(next, data, null));
  };

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setAttempted(true);
    setFailure(null);
    const found = validate(draft, data, null);
    setErrors(found);
    if (Object.keys(found).length > 0 || draft.color === null) {
      focusFirstInvalid();
      return;
    }
    setSaving(true);
    try {
      const saved = await createCategory({
        name: normalizeCategoryName(draft.name),
        color: draft.color,
        reason: draft.reason.trim() || null,
      });
      remember(saved);
      toast.success(`Added ${saved.name}.`);
      setDraft({ name: '', color: null, reason: '' });
      setAttempted(false);
      setErrors({});
    } catch (error) {
      const problem = apiProblem(error);
      setErrors(problem.fields);
      setFailure(problem.message);
      if (problem.message === null) focusFirstInvalid();
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="add-category-title"
      className="border border-border bg-surface p-5 sm:p-6"
    >
      <h3 id="add-category-title" className="text-h3">
        Add a category
      </h3>
      {free.length === 0 ? (
        <StateMessage role="status" headingLevel="h3" title="No colours left" className="mt-4">
          Every colour in the palette is in use, and each category needs its own. A developer has to
          add colours to the palette before another category can be added.
        </StateMessage>
      ) : (
        <form
          ref={formRef}
          noValidate
          aria-busy={saving || undefined}
          onSubmit={(e) => void handleSubmit(e)}
          className="mt-5 flex flex-col gap-6"
        >
          <CategoryFields
            draft={draft}
            errors={errors}
            palette={data.palette}
            categories={data.categories}
            ownId={null}
            onChange={update}
          />
          {failure && (
            <p role="alert" className="border-l-2 border-danger pl-3 text-sm text-danger">
              {failure}
            </p>
          )}
          <div className="flex justify-end">
            <Button type="submit" aria-disabled={saving || undefined}>
              {saving ? 'Adding…' : 'Add category'}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Name, colour and the optional reason, for adding and editing alike. */
function CategoryFields({
  draft,
  errors,
  palette,
  categories,
  ownId,
  onChange,
}: {
  draft: Draft;
  errors: DraftErrors;
  palette: PaletteEntry[];
  categories: Category[];
  ownId: string | null;
  onChange: (draft: Draft) => void;
}) {
  const colourName = useId();
  const colourErrorId = useId();
  const shown = normalizeCategoryName(draft.name);
  const { min, max } = CATEGORY_NAME_LIMITS;
  return (
    <>
      <Field
        label="Name"
        error={errors.name}
        hint={`${min} to ${max} characters. Saved with each word capitalised${
          shown && shown !== draft.name ? `: “${shown}”` : ''
        }.`}
      >
        {(control) => (
          <Input
            {...control}
            name="name"
            autoComplete="off"
            maxLength={max + 10}
            value={draft.name}
            onChange={(e) => {
              onChange({ ...draft, name: e.target.value });
            }}
          />
        )}
      </Field>

      <fieldset aria-describedby={errors.color ? colourErrorId : undefined}>
        <legend className="text-sm text-text-muted">Colour</legend>
        <p className="mt-1 text-xs text-text-muted">
          Each category has its own colour. Colours in use are greyed out.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {palette.map((entry, i) => {
            const usedBy =
              entry.categoryId !== null && entry.categoryId !== ownId
                ? categories.find((c) => c.id === entry.categoryId)
                : undefined;
            const disabled = usedBy !== undefined;
            return (
              <label
                key={entry.color}
                className={cn(
                  'flex min-h-11 items-center gap-2.5 border px-3 py-2 text-sm transition-colors',
                  'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus',
                  disabled
                    ? 'cursor-not-allowed border-border text-text-subtle opacity-60'
                    : 'cursor-pointer border-border hover:border-border-strong has-checked:border-primary has-checked:bg-primary has-checked:text-on-primary',
                  errors.color && !disabled && 'border-danger',
                )}
              >
                <input
                  type="radio"
                  name={colourName}
                  value={entry.color}
                  checked={draft.color === entry.color}
                  disabled={disabled}
                  // The first choice takes focus when no colour was picked.
                  {...(errors.color &&
                  i === palette.findIndex((p) => isFree(palette, p.color, ownId))
                    ? { 'aria-invalid': true as const }
                    : {})}
                  onChange={() => {
                    onChange({ ...draft, color: entry.color });
                  }}
                  className="sr-only"
                />
                <CategoryDot
                  color={entry.color}
                  onFill={draft.color === entry.color}
                  className="size-3"
                />
                <span className="min-w-0">
                  <span className="block">{CATEGORY_COLOR_LABEL[entry.color]}</span>
                  {usedBy && <span className="block truncate text-xs">Used by {usedBy.name}</span>}
                </span>
              </label>
            );
          })}
        </div>
        {errors.color && (
          <p id={colourErrorId} role="alert" className="mt-2 text-sm text-danger">
            {errors.color}
          </p>
        )}
      </fieldset>

      <Field
        label="Reason (optional)"
        error={errors.reason}
        hint="Kept in the activity log with this change."
      >
        {(control) => (
          <Input
            {...control}
            name="reason"
            autoComplete="off"
            maxLength={ADMIN_REASON_MAX + 20}
            value={draft.reason}
            onChange={(e) => {
              onChange({ ...draft, reason: e.target.value });
            }}
          />
        )}
      </Field>
    </>
  );
}

function EditCategoryDialog({
  category,
  data,
  onClose,
}: {
  category: Category | null;
  data: AdminCategoriesData;
  onClose: () => void;
}) {
  const headingId = useId();
  const [busy, setBusy] = useState(false);
  const close = () => {
    if (!busy) onClose();
  };
  return (
    <Dialog open={category !== null} onClose={close} labelledBy={headingId} dismissible={!busy}>
      <DialogHeader
        id={headingId}
        title={category ? `Edit ${category.name}` : 'Edit category'}
        onClose={close}
        closeDisabled={busy}
      />
      {/* Mounted per category: every opening starts from its current name and colour. */}
      {category && (
        <EditForm
          key={category.id}
          category={category}
          data={data}
          busy={busy}
          setBusy={setBusy}
          onDone={onClose}
          onCancel={close}
        />
      )}
    </Dialog>
  );
}

function EditForm({
  category,
  data,
  busy,
  setBusy,
  onDone,
  onCancel,
}: {
  category: Category;
  data: AdminCategoriesData;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onDone: () => void;
  onCancel: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>({
    name: category.name,
    color: category.color,
    reason: '',
  });
  const [errors, setErrors] = useState<DraftErrors>({});
  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [formRef, focusFirstInvalid] = useFocusFirstInvalid<HTMLFormElement>();

  const update = (next: Draft) => {
    setDraft(next);
    if (attempted) setErrors(validate(next, data, category.id));
  };

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setAttempted(true);
    setFailure(null);
    const found = validate(draft, data, category.id);
    setErrors(found);
    if (Object.keys(found).length > 0 || draft.color === null) {
      focusFirstInvalid();
      return;
    }
    const name = normalizeCategoryName(draft.name);
    const changes = {
      ...(name !== category.name && { name }),
      ...(draft.color !== category.color && { color: draft.color }),
    };
    if (Object.keys(changes).length === 0) {
      setFailure('Nothing has changed. Change the name or the colour, or cancel.');
      return;
    }
    setBusy(true);
    try {
      const saved = await updateCategory(category.id, {
        ...changes,
        reason: draft.reason.trim() || null,
      });
      remember(saved);
      toast.success(`Saved ${saved.name}.`);
      onDone();
    } catch (error) {
      const problem = apiProblem(error);
      setErrors(problem.fields);
      setFailure(problem.message);
      if (problem.message === null) focusFirstInvalid();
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
          The new name and colour show everywhere at once: on articles, queries, ambassadors and
          filters.
        </p>
        <CategoryFields
          draft={draft}
          errors={errors}
          palette={data.palette}
          categories={data.categories}
          ownId={category.id}
          onChange={update}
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
          {busy ? 'Saving…' : 'Save changes'}
        </Button>
      </footer>
    </form>
  );
}
