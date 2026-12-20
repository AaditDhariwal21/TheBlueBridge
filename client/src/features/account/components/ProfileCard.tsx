import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router';

import { useHashTarget } from '../../../lib/useHashTarget';
import { ApplicationAnswers } from '../../application/components/ApplicationAnswers';
import { ROLE_LABELS } from '../../auth/labels';
import { ACCOUNT_SECTIONS, AUTH_PATHS } from '../../auth/paths';
import { canChangeAvatar, canEditProfile } from '../../auth/permissions';
import type { Me } from '../../auth/types';
import { TeamMessage } from '../../auth/components/TeamMessage';
import { DetailList } from '../../members/components/ProfileDetails';
import { ReferralCodeCard } from '../../referrals/components/ReferralCodeCard';
import { Avatar } from '../../../components/ui/Avatar';
import { buttonClasses } from '../../../components/ui/buttonClasses';
import { AvatarEditor } from './AvatarEditor';

/**
 * The approved account's profile, first on the account page: the large avatar with its photo
 * controls, name, role and occupation, the referral code in one compact row (in view without
 * scrolling), messages from the team, contact details, and the application answers folded
 * away. `actions` are the page's buttons (admin panel, blogs, sign out).
 */
export function ProfileCard({ me, actions }: { me: Me; actions: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useHashTarget(ACCOUNT_SECTIONS.profile, ref);
  const identity = (
    <div className="min-w-0">
      <h2 id="profile-title" className="font-display text-panel-title wrap-break-word">
        {me.name}
      </h2>
      <p className="mt-0.5 text-sm text-text-muted">
        {ROLE_LABELS[me.role]} · {me.occupation}
      </p>
    </div>
  );

  return (
    <section
      ref={ref}
      id={ACCOUNT_SECTIONS.profile}
      aria-labelledby="profile-title"
      className="flex scroll-mt-24 flex-col gap-6 border border-t-2 border-border border-t-accent-soft bg-surface p-5 sm:p-8"
    >
      {canChangeAvatar(me) ? (
        <AvatarEditor me={me}>{identity}</AvatarEditor>
      ) : (
        <div className="flex items-center gap-4 sm:gap-5">
          <Avatar user={me} size="2xl" />
          <div className="min-w-0">{identity}</div>
        </div>
      )}

      {me.referralCode && <ReferralCodeCard code={me.referralCode} />}
      {me.reviewNote && <TeamMessage note={me.reviewNote} />}
      {me.roleChangeNote && (
        <TeamMessage
          title="Note from admin"
          note={me.roleChangeNote.note}
          date={me.roleChangeNote.createdAt}
        />
      )}

      <DetailList
        rows={[
          ['Email', me.email ?? '—'],
          ['Mobile', me.phoneNumber],
        ]}
      />
      <ApplicationAnswers details={me} />
      {canEditProfile(me) && (
        <Link
          to={AUTH_PATHS.editProfile}
          className={buttonClasses({ variant: 'subtle', size: 'sm', className: 'self-start' })}
        >
          Edit profile
        </Link>
      )}

      {actions}
    </section>
  );
}
