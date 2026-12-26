import { Link, Navigate, Route, Routes, useLocation } from 'react-router';

import { usePageHead } from '../app/head';
import { Container } from '../components/layout/Container';
import { DeadEnd } from '../components/ui/DeadEnd';
import { buttonClasses } from '../components/ui/buttonClasses';
import { AdminActivityLog } from '../features/admin/components/AdminActivityLog';
import { AdminCategories } from '../features/admin/components/AdminCategories';
import { AdminCategoryRequests } from '../features/admin/components/AdminCategoryRequests';
import { AdminHub } from '../features/admin/components/AdminHub';
import { AdminLayout } from '../features/admin/components/AdminLayout';
import { AdminMembers } from '../features/admin/components/AdminMembers';
import { AdminQueryTopics } from '../features/admin/components/AdminQueryTopics';
import { ADMIN_PATH } from '../features/admin/paths';
import { AUTH_PATHS } from '../features/auth/paths';
import { canUseAdminPanel } from '../features/auth/permissions';
import { useBlogActor } from '../features/blogs/state/viewer';

/**
 * /adminpanel: the hub of every admin tool, and each tool's page. Signed-out visitors are sent to sign in (RequireAuth, from
 * the route table); anyone signed in who isn't an approved admin is told they have no access.
 * This only shapes the UI: every /api/admin request is checked by the server.
 */
export function AdminPanelPage() {
  const actor = useBlogActor();
  if (!canUseAdminPanel(actor)) return <NoAccess />;

  return (
    <AdminLayout>
      <Routes>
        <Route index element={<AdminHub />} />
        <Route path="members" element={<MembersSection />} />
        <Route path="category-requests" element={<AdminCategoryRequests />} />
        <Route path="query-topics" element={<AdminQueryTopics />} />
        <Route path="categories" element={<AdminCategories />} />
        <Route path="activity" element={<AdminActivityLog />} />
        <Route path="*" element={<Navigate to={ADMIN_PATH} replace />} />
      </Routes>
    </AdminLayout>
  );
}

/**
 * Applications and the Community Directory are one page: its filters start from the URL
 * (?status=pending), so switching between the two sections starts it afresh.
 */
function MembersSection() {
  const { search } = useLocation();
  return <AdminMembers key={search} />;
}

function NoAccess() {
  usePageHead({
    title: 'No access — The Blue Bridge',
    description: 'The admin panel is only for Blue Bridge admins.',
    noindex: true,
  });
  return (
    <Container width="reading" className="py-14 sm:py-20">
      <DeadEnd
        size="page"
        headingLevel="h1"
        eyebrow="Admins only"
        title="You don’t have access to this page"
        actions={
          <>
            <Link to={AUTH_PATHS.account} className={buttonClasses({ size: 'lg' })}>
              Go to your account
            </Link>
            <Link to="/" className={buttonClasses({ variant: 'outline', size: 'lg' })}>
              Back to home
            </Link>
          </>
        }
      >
        <p>
          The admin panel is only for Blue Bridge admins. If you think you should have access,
          please ask an admin.
        </p>
      </DeadEnd>
    </Container>
  );
}
