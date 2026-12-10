import { FilterChip } from '../../blogs/components/feed/CategoryChips';
import type { QueryStatus } from '../model/types';

const STATUSES: readonly { value: QueryStatus | null; label: string }[] = [
  { value: null, label: 'All' },
  { value: 'answered', label: 'Answered' },
  { value: 'unanswered', label: 'Unanswered' },
];

/** All, Answered or Unanswered. */
export function StatusFilter({
  value,
  onChange,
}: {
  value: QueryStatus | null;
  onChange: (status: QueryStatus | null) => void;
}) {
  return (
    <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
      {STATUSES.map((option) => (
        <FilterChip
          key={option.label}
          pressed={value === option.value}
          onClick={() => {
            onChange(option.value);
          }}
        >
          {option.label}
        </FilterChip>
      ))}
    </div>
  );
}
