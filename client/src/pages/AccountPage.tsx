import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router';

import { Container } from '../components/layout/Container';
import { Section } from '../components/layout/Section';
import { Button } from '../components/ui/Button';
import { buttonClasses } from '../components/ui/buttonClasses';
import { ProfileCard } from '../features/account/components/ProfileCard';
import { useAuth } from '../features/auth/authContext';
import { ADMIN_PATH } from '../features/admin/paths';
import { AccountSummary } from '../features/auth/components/AccountSummary';
import { AuthShell } from '../features/auth/components/AuthShell';
import { TeamMessage } from '../features/auth/components/TeamMessage';
import { AUTH_PATHS } from '../features/auth/paths';
import {
  canReapply,
  canRequestCategoryChange,
  canUseAdminPanel,
} from '../features/auth/permissions';
import { MyBlogs, MyComments } from '../features/blogs/components/mine/MyActivity';
import type { Me } from '../features/auth/types';
import { MyCategoriesCard } from '../features/categoryRequests/components/MyCategoriesCard';
import { NotificationsPanel } from '../features/notifications/components/NotificationsPanel';
import { MyQueries } from '../features/queries/components/QueryActivity';
import { MyReferrals } from '../features/referrals/components/MyReferrals';

/**
 * The signed-in user's account. Pending users see that they are waiting for approval (and
 * can keep browsing); a rejected applicant sees the team's message and can reapply; both see
 * any notifications they have. Approved users get their dashboard: the profile card (photo,
 * referral code) and the people who joined with their code on the left; notifications, an
 * ambassador's categories and their own blogs and comments on the right. Rendered inside
 * RequireAuth, so there is always a profile. Entering the page refreshes it.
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
          <NotificationsPanel quiet />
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
          <NotificationsPanel quiet />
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

  const actions = canUseAdminPanel(me) ? (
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
  );

  // Approved: two columns from `lg`. On phones one column, in reading order: profile,
  // notifications, categories (ambassadors), referrals, then her blogs and comments. The column
  // wrappers dissolve (`contents`) below `lg`, so `order` can interleave their panels.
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

        <div className="mt-8 flex flex-col gap-6 lg:grid lg:grid-cols-12 lg:items-start lg:gap-8">
          <div className="contents lg:col-span-5 lg:flex lg:min-w-0 lg:flex-col lg:gap-6">
            <div className="order-1 min-w-0 lg:order-none">
              <ProfileCard me={me} actions={actions} />
            </div>
            <div className="order-4 min-w-0 lg:order-none">
              <MyReferrals />
            </div>
          </div>
          <div className="contents lg:col-span-7 lg:flex lg:min-w-0 lg:flex-col lg:gap-6">
            <div className="order-2 min-w-0 lg:order-none">
              <NotificationsPanel />
            </div>
            {canRequestCategoryChange(me) && (
              <div className="order-3 min-w-0 lg:order-none">
                <MyCategoriesCard me={me} />
              </div>
            )}
            <div className="order-5 flex min-w-0 flex-col gap-6 lg:order-none">
              <MyBlogs />
              <MyComments />
              <MyQueries />
            </div>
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
