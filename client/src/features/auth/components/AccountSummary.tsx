import { CategoryDot } from '../../../components/ui/CategoryDot';
import { ApplicationAnswers } from '../../application/components/ApplicationAnswers';
import type { DetailRow } from '../../application/detailsRows';
import { DetailList } from '../../members/components/ProfileDetails';
import { ROLE_LABELS } from '../labels';
import type { Me } from '../types';

/** The facts of an account as a definition list, then her application answers, folded. */
export function AccountSummary({ me, roleLabel }: { me: Me; roleLabel: string }) {
  const rows: DetailRow[] = [
    ['Name', me.name],
    ['Email', me.email ?? '—'],
    ['Mobile', me.phoneNumber],
    ['Occupation', me.occupation],
    [roleLabel, ROLE_LABELS[me.role]],
  ];
  if (me.role === 'ambassador') {
    rows.push([
      'Categories',
      me.categories.length === 0 ? (
        '—'
      ) : (
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          {me.categories.map((category) => (
            <span key={category.id} className="inline-flex items-center gap-1.5">
              <CategoryDot color={category.color} />
              {category.name}
            </span>
          ))}
        </span>
      ),
    ]);
  }
  return (
    <div className="flex flex-col gap-4">
      <DetailList rows={rows} />
      <ApplicationAnswers details={me} />
    </div>
  );
}
