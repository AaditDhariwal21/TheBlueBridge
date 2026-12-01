import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router';

import { Container } from '../components/layout/Container';
import { Section } from '../components/layout/Section';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { buttonClasses } from '../components/ui/buttonClasses';
import { useAuth } from '../features/auth/authContext';
import { ADMIN_PATH } from '../features/admin/paths';
import { AccountSummary } from '../features/auth/components/AccountSummary';
import { AuthShell } from '../features/auth/components/AuthShell';
import { TeamMessage } from '../features/auth/components/TeamMessage';
import { AUTH_PATHS } from '../features/auth/paths';
import { canReapply, canUseAdminPanel } from '../features/auth/permissions';
import { MyBlogs, MyComments } from '../features/blogs/components/mine/MyActivity';
import type { Me } from '../features/auth/types';
import { MyReferrals } from '../features/referrals/components/MyReferrals';
import { ReferralCodeCard } from '../features/referrals/components/ReferralCodeCard';

/**
 * The signed-in user's account. Pending users see that they are waiting for approval (and
 * can keep browsing); a rejected applicant sees the team's message and can reapply; approved
 * users get their dashboard with their referral code. Rendered inside RequireAuth, so there
 * is always a profile. Entering the page refreshes it.
 */
export function AccountPage() {
  const { state, signOut, checkApproval, refresh } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    refresh();
  }, [refresh]);

  if (state.status !== 'signedIn') return null;
  const { me } = state;
  const firstName = me.name.split(' ')[0] ?? me.name;

  const handleSignOut = () => {
    // Leave the protected page first, so RequireAuth doesn't bounce to sign-in.
    void navigate('/');
    void signOut();
  };

  const signOutButton = (
    <Button variant="outline" onClick={handleSignOut}>
      Sign out
    </Button>
  );

  if (me.status === 'pending') {
    return (
      <AuthShell
        eyebrow="Your account"
        title="Your account is waiting for approval"
        intro={
          <p>
            Thank you for applying, {firstName}. An admin reviews every application personally, so
            this can take a little while.
          </p>
        }
      >
        <div role="status" className="flex flex-col gap-6">
          <AccountSummary me={me} roleLabel="Applied as" />
          <p className="text-sm text-text-muted">
            Until then you can read everything on the site. Writing, commenting and asking questions
            open up once you’re approved.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link to="/blogs" className={buttonClasses({ variant: 'outline' })}>
              Read the blogs
            </Link>
            <Button variant="outline" onClick={checkApproval}>
              Check again
            </Button>
            {signOutButton}
          </div>
        </div>
      </AuthShell>
    );
  }

  if (canReapply(me)) {
    return (
      <AuthShell
        eyebrow="Your account"
        title="Your application wasn’t approved"
        intro={
          <p>
            Thank you for applying, {firstName}. The team has looked at your application and
            couldn’t approve it this time.
          </p>
        }
      >
        <div className="flex flex-col gap-6">
          {me.reviewNote && <TeamMessage note={me.reviewNote} />}
          <p className="text-sm text-text-muted">
            You’re welcome to apply again. Your previous answers are filled in, so you only need to
            change what the team asked about. You can also apply in a different role.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link to={AUTH_PATHS.reapply} className={buttonClasses()}>
              Reapply
            </Link>
            {signOutButton}
          </div>
        </div>
      </AuthShell>
    );
  }

  if (me.status !== 'approved') {
    return (
      <AuthShell
        eyebrow="Your account"
        title="Your account isn’t active"
        intro={<p>If you think this is a mistake, please contact the member who invited you.</p>}
      >
        <div className="flex flex-wrap gap-3">{signOutButton}</div>
      </AuthShell>
    );
  }

  // Approved: a two-column dashboard. Profile on the left (sticky on wide
  // screens), the member's own blogs and comments on the right.
  return (
    <Section aria-labelledby="page-title" className="py-12 sm:py-16">
      <Container>
        <header>
          <p className="text-xs tracking-caps text-text-muted uppercase">Your account</p>
          <h1 id="page-title" className="mt-2 text-h1 tracking-tight motion-safe:animate-rise">
            Welcome, {firstName}
          </h1>
          <p className="mt-3 text-text-muted">{welcomeLine(me)}</p>
          <div
            aria-hidden="true"
            className="mt-6 h-px w-24 bg-linear-to-r from-accent-soft to-accent-2-soft"
          />
        </header>

        <div className="mt-8 grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
          <Card accent="blue" className="flex flex-col gap-6 lg:sticky lg:top-24 lg:col-span-5">
            {me.referralCode && <ReferralCodeCard code={me.referralCode} />}
            {me.reviewNote && <TeamMessage note={me.reviewNote} />}
            {me.roleChangeNote && (
              <TeamMessage
                title="Note from admin"
                note={me.roleChangeNote.note}
                date={me.roleChangeNote.createdAt}
              />
            )}
            <AccountSummary me={me} roleLabel="Role" />
            {canUseAdminPanel(me) ? (
              // Admins: the panel takes the primary slot; the other two share the row below.
              <div className="grid gap-3 sm:grid-cols-2">
                <Link
                  to={ADMIN_PATH}
                  className={buttonClasses({ variant: 'outline', className: 'sm:col-span-2' })}
                >
                  Go to Admin Panel
                </Link>
                <Link to="/blogs" className={buttonClasses({ variant: 'outline' })}>
                  Go to the blogs
                </Link>
                {signOutButton}
              </div>
            ) : (
              <div className="flex flex-wrap gap-3">
                <Link to="/blogs" className={buttonClasses({ variant: 'outline' })}>
                  Go to the blogs
                </Link>
                {signOutButton}
              </div>
            )}
          </Card>

          <div className="flex min-w-0 flex-col gap-6 lg:col-span-7">
            <MyReferrals />
            <MyBlogs />
            <MyComments />
          </div>
        </div>
      </Container>
    </Section>
  );
}

function welcomeLine(me: Me): string {
  if (me.role === 'admin') return 'You’re an admin of The Blue Bridge.';
  if (me.role === 'ambassador') {
    const names = new Intl.ListFormat('en', { type: 'conjunction' }).format(
      me.categories.map((category) => category.name),
    );
    return names ? `You’re an ambassador for ${names}.` : 'You’re an ambassador.';
  }
  return 'You’re a member of The Blue Bridge.';
}
