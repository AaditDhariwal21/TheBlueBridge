import { useCallback, useState } from 'react';

import { REVIEW_NOTE_MAX } from '../../../../../shared/limits';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { LoadMoreButton } from '../../../components/ui/LoadMoreButton';
import { Skeleton } from '../../../components/ui/Skeleton';
import { useToast } from '../../../components/ui/toast';
import { ApiError } from '../../../lib/api';
import { usePagedList } from '../../../lib/usePagedList';
import { useQuery } from '../../../lib/useQuery';
import { ROLE_LABELS } from '../../auth/labels';
import {
  canDemoteToMember,
  canPromoteToAmbassador,
  canReviewApplication,
} from '../../auth/permissions';
import { AuthorActivity } from '../../blogs/components/mine/MyActivity';
import { RelativeTime } from '../../blogs/components/shared/RelativeTime';
import { plural } from '../../blogs/lib/text';
import { useBlogActor } from '../../blogs/state/viewer';
import { MemberQueries } from '../../queries/components/QueryActivity';
import { MemberPanel, PanelSection } from '../../members/components/MemberPanel';
import { ProfileDetails } from '../../members/components/ProfileDetails';
import { RoleLabel } from '../../members/components/RoleLabel';
import { StatusLabel } from '../../members/components/StatusLabel';
import { REFERRALS_PAGE_SIZE } from '../../referrals/api';
import { ReferralRow } from '../../referrals/components/ReferralRow';
import {
  approveMember,
  demoteMember,
  fetchMember,
  fetchMemberReferrals,
  promoteMember,
  rejectMember,
} from '../api';
import { refreshUnreadCount } from '../../notifications/api';
import { ACTION_LABELS, describeDetails } from '../paths';
import type { AdminActionEntry, AdminMember, AdminMemberSummary, PromoteInput } from '../types';
import { PromoteDialog } from './PromoteDialog';

const DATE = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });
const SKELETON_WIDTHS = ['w-2/3', 'w-1/2', 'w-3/4'] as const;
const NOTE_HINT = `They see it on their account as a message from the Blue Bridge team. Up to ${REVIEW_NOTE_MAX} characters; also kept in the activity log.`;
const ROLE_NOTE_HINT = `They see it on their account as a note from the admin, with the date. Up to ${REVIEW_NOTE_MAX} characters; also kept in the activity log.`;

interface AdminMemberDrawerProps {
  /** The row that was opened: shown at once while the full record loads. */
  member: AdminMemberSummary | null;
  onClose: () => void;
  /** After an approval, rejection or role change, with the updated record. */
  onChanged: (member: AdminMember) => void;
}

/**
 * One member, for admins, in the same side panel the community directory uses: the whole
 * application, earlier decisions with their notes, blogs and comments, who invited them, who
 * used their code, Approve / Reject while they are waiting, and once approved, Promote to
 * ambassador / Demote to member.
 */
export function AdminMemberDrawer({ member, onClose, onChanged }: AdminMemberDrawerProps) {
  const [changed, setChanged] = useState<AdminMember['member'] | null>(null);
  // The row that was opened, with what an action here has changed since (status, role).
  const person =
    member && changed?.id === member.id
      ? { ...member, status: changed.status, role: changed.role }
      : member;
  return (
    <MemberPanel
      person={person}
      subtitle={person && <StatusLabel status={person.status} />}
      onClose={onClose}
    >
      {member && (
        <MemberRecord
          key={member.id}
          id={member.id}
          onChanged={(updated) => {
            setChanged(updated.member);
            onChanged(updated);
          }}
        />
      )}
    </MemberPanel>
  );
}

type Action = 'approve' | 'reject' | 'promote' | 'demote';

function MemberRecord({ id, onChanged }: { id: string; onChanged: (member: AdminMember) => void }) {
  const record = useQuery(`admin/members/${id}`, (signal) => fetchMember(id, signal));
  const actor = useBlogActor();
  const toast = useToast();
  const [acting, setActing] = useState<Action | null>(null);
  const data = record.data;

  if (!data) {
    return record.status === 'error' ? (
      <div role="alert" className="mt-8 flex flex-wrap items-center gap-3 text-sm">
        <span className="text-danger">This member couldn’t be loaded.</span>
        <Button variant="outline" onClick={record.retry}>
          Try again
        </Button>
      </div>
    ) : (
      <div aria-busy="true" className="mt-8 flex flex-col gap-4">
        <span className="sr-only">Loading member…</span>
        {SKELETON_WIDTHS.map((width) => (
          <Skeleton key={width} className={`h-4 ${width}`} />
        ))}
      </div>
    );
  }

  const { member, history } = data;
  const role = ROLE_LABELS[member.role].toLowerCase();
  const reapplied = history.some((entry) => entry.action.endsWith('_rejected'));
  const decide = async (decision: 'approve' | 'reject', note: string | null) => {
    const updated =
      decision === 'approve'
        ? await approveMember(member.id, note)
        : await rejectMember(member.id, note ?? '');
    record.set(updated);
    setActing(null);
    refreshUnreadCount(); // "N profiles waiting" may have just gone down
    toast.success(
      decision === 'approve'
        ? `${member.name} is approved. They can post and invite others now.`
        : `${member.name}’s application was not approved. They’ll see your message when they sign in.`,
    );
    onChanged(updated);
  };

  /** A promotion or demotion. The dialog shows a failure too, so it can be retried there. */
  const changeRole = async (change: () => Promise<AdminMember>, success: string) => {
    try {
      const updated = await change();
      record.set(updated);
      setActing(null);
      toast.success(success);
      onChanged(updated);
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : 'The role couldn’t be changed. Try again.',
      );
      throw error;
    }
  };
  const promote = (input: PromoteInput) =>
    changeRole(
      () => promoteMember(member.id, input),
      `${member.name} is now an ambassador. Their new role applies straight away.`,
    );
  const demote = (note: string | null) =>
    changeRole(
      () => demoteMember(member.id, note),
      `${member.name} is now a member. Their ambassador categories were removed.`,
    );
  const canPromote = canPromoteToAmbassador(actor, member);
  const canDemote = canDemoteToMember(actor, member);
  const categoryNames = new Intl.ListFormat('en', { type: 'conjunction' }).format(
    member.categories.map((category) => category.name),
  );

  return (
    <>
      {canReviewApplication(actor, member) && (
        <div className="mt-6 flex flex-col gap-3 border border-warning/40 bg-surface p-4">
          <p className="text-sm">
            {reapplied ? 'Applied again' : 'Applied'} as {role}. Joined{' '}
            <RelativeTime iso={member.joinedAt} />.
            {reapplied && ' Earlier decisions are under “Decisions”.'}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              onClick={() => {
                setActing('approve');
              }}
              aria-haspopup="dialog"
            >
              Approve
            </Button>
            <Button
              variant="danger-outline"
              onClick={() => {
                setActing('reject');
              }}
              aria-haspopup="dialog"
            >
              Reject
            </Button>
          </div>
        </div>
      )}

      {(canPromote || canDemote) && (
        <div className="mt-6 flex justify-end">
          {canPromote ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setActing('promote');
              }}
              aria-haspopup="dialog"
            >
              Promote to ambassador
            </Button>
          ) : (
            <Button
              variant="danger-outline"
              size="sm"
              onClick={() => {
                setActing('demote');
              }}
              aria-haspopup="dialog"
            >
              Demote to member
            </Button>
          )}
        </div>
      )}

      <PanelSection title="Profile">
        <ProfileDetails
          profile={member}
          extra={[
            ...(member.reviewedAt
              ? [['Decided', DATE.format(new Date(member.reviewedAt))] as [string, string]]
              : []),
            ...(member.reviewNote
              ? [['Message to them', member.reviewNote] as [string, string]]
              : []),
          ]}
        />
      </PanelSection>

      <PanelSection title="Decisions and role changes">
        <DecisionHistory entries={history} />
      </PanelSection>

      <PanelSection title="Articles and comments">
        <AuthorActivity authorId={member.id} />
      </PanelSection>

      <PanelSection title="Ask the Community">
        <MemberQueries authorId={member.id} />
      </PanelSection>

      <PanelSection title="Invited by">
        {data.referredBy ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-medium">{data.referredBy.name}</span>
            <RoleLabel role={data.referredBy.role} />
          </p>
        ) : (
          <p className="text-sm text-text-muted">No one: a founding admin.</p>
        )}
      </PanelSection>

      <ReferralsSection memberId={member.id} total={data.referrals.counts.total} />

      <ConfirmDialog
        open={acting === 'approve'}
        title={`Approve ${member.name}?`}
        confirmLabel="Approve"
        busyLabel="Approving…"
        reason={{ label: 'Message to them (optional)', max: REVIEW_NOTE_MAX, hint: NOTE_HINT }}
        onClose={() => {
          setActing(null);
        }}
        onConfirm={(note) => decide('approve', note)}
      >
        <p>
          {member.name} applied as {role}. Approving lets them write, comment and invite others with
          their own code.
        </p>
        <p className="mt-2">The approval is recorded in the activity log.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={acting === 'reject'}
        title={`Reject ${member.name}’s application?`}
        confirmLabel="Reject"
        busyLabel="Rejecting…"
        tone="danger"
        reason={{
          label: 'Message to them',
          max: REVIEW_NOTE_MAX,
          required: true,
          hint: `Required: say why, and what would help if they apply again. ${NOTE_HINT}`,
        }}
        onClose={() => {
          setActing(null);
        }}
        onConfirm={(note) => decide('reject', note)}
      >
        <p>
          They can still sign in. They’ll see your message and can apply again, in the same or a
          different role.
        </p>
      </ConfirmDialog>

      <PromoteDialog
        open={acting === 'promote'}
        name={member.name}
        onClose={() => {
          setActing(null);
        }}
        onConfirm={promote}
      />

      <ConfirmDialog
        open={acting === 'demote'}
        title={`Demote ${member.name} to member?`}
        confirmLabel="Demote to member"
        busyLabel="Demoting…"
        tone="danger"
        reason={{ label: 'Message to them (optional)', max: REVIEW_NOTE_MAX, hint: ROLE_NOTE_HINT }}
        onClose={() => {
          setActing(null);
        }}
        onConfirm={demote}
      >
        <p>
          They stop being an ambassador at once{categoryNames && ` for ${categoryNames}`}: their
          categories and weekly hours are removed, and they no longer answer queries or moderate
          articles. Their articles, comments and answers stay as they are.
        </p>
        <p className="mt-2">The change is recorded in the activity log.</p>
      </ConfirmDialog>
    </>
  );
}

/**
 * Earlier approvals, rejections and role changes, newest first, each with who decided, what a
 * role change did, and the note.
 */
function DecisionHistory({ entries }: { entries: readonly AdminActionEntry[] }) {
  if (entries.length === 0) {
    return <p className="text-sm text-text-muted">No decisions yet.</p>;
  }
  return (
    <ol className="-mt-1 flex flex-col divide-y divide-border">
      {entries.map((entry) => (
        <li key={entry.id} className="py-3 text-sm">
          <p>
            <span className="font-medium">{entry.admin.name}</span>{' '}
            {ACTION_LABELS[entry.action].verb}{' '}
            <span className="text-text-muted">· {DATE.format(new Date(entry.createdAt))}</span>
          </p>
          {entry.details && (
            <p className="mt-1 text-text-muted">{describeDetails(entry.action, entry.details)}</p>
          )}
          {entry.reason && (
            <p className="mt-1 border-l-2 border-border pl-3 wrap-break-word whitespace-pre-line text-text-muted">
              {entry.reason}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

/** Everyone who joined with this member's code. */
function ReferralsSection({ memberId, total }: { memberId: string; total: number }) {
  const fetchPage = useCallback(
    (cursor: string | null, limit: number, signal: AbortSignal) =>
      fetchMemberReferrals(memberId, cursor, limit, signal),
    [memberId],
  );
  const list = usePagedList(`admin/members/${memberId}/referrals`, fetchPage, {
    pageSize: REFERRALS_PAGE_SIZE,
  });

  return (
    <PanelSection title={`Joined with their code · ${plural(total, 'person', 'people')}`}>
      {total > 0 && (
        <>
          <ul className="-mt-3 divide-y divide-border">
            {list.items.map((referral) => (
              <ReferralRow key={referral.id} referral={referral} />
            ))}
          </ul>
          <LoadMoreButton list={list} failureMessage="Couldn’t load more referrals." />
        </>
      )}
    </PanelSection>
  );
}
