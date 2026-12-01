import { CategoryDot } from '../../../components/ui/CategoryDot';
import { cn } from '../../../lib/cn';
import type { Category } from '../../categories/types';
import { requestDiff, type CategoryRequest } from '../types';

/** Categories as tags with their colour dots. */
export function CategoryTags({ categories }: { categories: Category[] }) {
  if (categories.length === 0) return <span className="text-sm text-text-muted">None</span>;
  return (
    <ul className="flex flex-wrap gap-2">
      {categories.map((category) => (
        <li key={category.id}>
          <Tag category={category} />
        </li>
      ))}
    </ul>
  );
}

/**
 * Now → asked for, side by side, with what a request adds and removes spelled out (the change
 * is read in words, not only by colour).
 */
export function CategoryChange({
  request,
}: {
  request: Pick<CategoryRequest, 'current' | 'requested'>;
}) {
  const { added, removed } = requestDiff(request);
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
      <dt className="text-text-muted">Now</dt>
      <dd className="-mt-2 sm:mt-0">
        <CategoryTags categories={request.current} />
      </dd>
      <dt className="text-text-muted">Asked for</dt>
      <dd className="-mt-2 sm:mt-0">
        <ul className="flex flex-wrap gap-2">
          {request.requested.map((category) => {
            const isNew = added.some((c) => c.id === category.id);
            return (
              <li key={category.id}>
                <Tag category={category} tone={isNew ? 'added' : 'kept'} />
              </li>
            );
          })}
          {removed.map((category) => (
            <li key={category.id}>
              <Tag category={category} tone="removed" />
            </li>
          ))}
        </ul>
      </dd>
    </dl>
  );
}

const TONES = {
  kept: 'border-border text-text',
  added: 'border-success text-text',
  removed: 'border-dashed border-border-strong text-text-muted',
} as const;

function Tag({ category, tone = 'kept' }: { category: Category; tone?: keyof typeof TONES }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border bg-surface px-2.5 py-1 text-xs font-medium',
        TONES[tone],
      )}
    >
      <CategoryDot color={category.color} />
      <span className={tone === 'removed' ? 'line-through' : undefined}>{category.name}</span>
      {tone === 'added' && <span className="text-success">Add</span>}
      {tone === 'removed' && <span>Remove</span>}
    </span>
  );
}
