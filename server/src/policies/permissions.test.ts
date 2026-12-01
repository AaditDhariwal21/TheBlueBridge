import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { USER_STATUSES, type UserRole, type UserStatus } from '../db/schema.ts';
import {
  canChangeAvatar,
  canComment,
  canCreateQueryBlog,
  canDeleteQueryBlog,
  canDemoteToMember,
  canModerate,
  canPostQuery,
  canPromoteToAmbassador,
  canReapply,
  canReplyUnderQuery,
  canRequestCategoryChange,
  canReviewApplication,
  canReviewCategoryRequest,
  canUseAdminPanel,
  canWriteBlog,
  isApproved,
  seesAdminQueues,
  type ScopedActor,
} from './permissions.ts';

const TECH = 'cat-tech';
const FINANCE = 'cat-finance';
const LEGAL = 'cat-legal';

function actor(
  role: UserRole,
  options: { status?: UserStatus; categoryIds?: string[]; id?: string } = {},
): ScopedActor {
  return {
    id: options.id ?? `user-${role}`,
    role,
    status: options.status ?? 'approved',
    categoryIds: options.categoryIds ?? [],
  };
}

const member = actor('member');
const ambassador = actor('ambassador', { categoryIds: [TECH, FINANCE] });
const admin = actor('admin');
const NOT_APPROVED = USER_STATUSES.filter((s) => s !== 'approved');

describe('isApproved', () => {
  it('is true only for approved accounts', () => {
    assert.equal(isApproved(member), true);
    assert.equal(isApproved(null), false);
    for (const status of NOT_APPROVED) assert.equal(isApproved(actor('admin', { status })), false);
  });
});

describe('participation (blogs, comments, queries)', () => {
  const checks = { canWriteBlog, canComment, canPostQuery };

  for (const [name, check] of Object.entries(checks)) {
    it(`${name}: every approved role may`, () => {
      for (const a of [member, ambassador, admin]) assert.equal(check(a), true, a.role);
    });

    it(`${name}: visitors and non-approved accounts may not`, () => {
      assert.equal(check(null), false);
      for (const status of NOT_APPROVED) {
        for (const role of ['member', 'ambassador', 'admin'] as const) {
          assert.equal(
            check(actor(role, { status, categoryIds: [TECH] })),
            false,
            `${role}/${status}`,
          );
        }
      }
    });
  }
});

describe('canReplyUnderQuery', () => {
  const techQuery = { authorId: 'someone-else', categoryId: TECH };

  it('lets a member reply only under their own query', () => {
    assert.equal(canReplyUnderQuery(member, techQuery), false);
    assert.equal(canReplyUnderQuery(member, { ...techQuery, authorId: member.id }), true);
  });

  it('lets an ambassador answer in their own categories only', () => {
    assert.equal(canReplyUnderQuery(ambassador, techQuery), true);
    assert.equal(canReplyUnderQuery(ambassador, { ...techQuery, categoryId: LEGAL }), false);
  });

  it('lets an ambassador reply under their own query outside their categories', () => {
    const ownLegalQuery = { authorId: ambassador.id, categoryId: LEGAL };
    assert.equal(canReplyUnderQuery(ambassador, ownLegalQuery), true);
  });

  it('lets an admin answer in any category', () => {
    assert.equal(canReplyUnderQuery(admin, { ...techQuery, categoryId: LEGAL }), true);
  });

  it('gives the author of a removed query no say, but keeps ambassadors and admins', () => {
    const removed = { authorId: null, categoryId: TECH };
    assert.equal(canReplyUnderQuery(member, removed), false);
    assert.equal(canReplyUnderQuery(ambassador, removed), true);
    assert.equal(canReplyUnderQuery(admin, removed), true);
  });

  it('gives no power before approval, even to the query author', () => {
    const pendingAuthor = actor('member', { status: 'pending', id: 'author' });
    assert.equal(canReplyUnderQuery(pendingAuthor, { ...techQuery, authorId: 'author' }), false);
    const pendingAmbassador = actor('ambassador', { status: 'pending', categoryIds: [TECH] });
    assert.equal(canReplyUnderQuery(pendingAmbassador, techQuery), false);
    assert.equal(canReplyUnderQuery(null, techQuery), false);
  });
});

describe('canModerate', () => {
  it('never lets a member moderate', () => {
    assert.equal(canModerate(member, [TECH]), false);
  });

  it('lets an ambassador moderate a blog with any one matching tag', () => {
    assert.equal(canModerate(ambassador, [LEGAL, FINANCE]), true);
    assert.equal(canModerate(ambassador, [TECH]), true);
  });

  it('stops an ambassador outside their categories', () => {
    assert.equal(canModerate(ambassador, [LEGAL]), false);
    assert.equal(canModerate(ambassador, []), false);
  });

  it('stops an ambassador who has no categories', () => {
    assert.equal(canModerate(actor('ambassador'), [TECH]), false);
  });

  it('lets an admin moderate anything', () => {
    assert.equal(canModerate(admin, [LEGAL]), true);
    assert.equal(canModerate(admin, []), true);
  });

  it('gives no power before approval', () => {
    for (const status of NOT_APPROVED) {
      assert.equal(canModerate(actor('admin', { status }), [TECH]), false);
      assert.equal(
        canModerate(actor('ambassador', { status, categoryIds: [TECH] }), [TECH]),
        false,
      );
    }
  });
});

describe('canCreateQueryBlog', () => {
  it('is for approved admins only', () => {
    assert.equal(canCreateQueryBlog(admin), true);
    assert.equal(canCreateQueryBlog(actor('admin', { status: 'pending' })), false);
  });

  it('refuses ambassadors, even in their own categories, members and visitors', () => {
    assert.equal(canCreateQueryBlog(ambassador), false);
    assert.equal(canCreateQueryBlog(member), false);
    assert.equal(canCreateQueryBlog(null), false);
  });
});

describe('canUseAdminPanel and canDeleteQueryBlog', () => {
  for (const [name, check] of Object.entries({ canUseAdminPanel, canDeleteQueryBlog })) {
    it(`${name}: approved admins only`, () => {
      assert.equal(check(admin), true);
      for (const status of NOT_APPROVED) assert.equal(check(actor('admin', { status })), false);
    });

    it(`${name}: never ambassadors (even in their categories), members or visitors`, () => {
      assert.equal(check(ambassador), false);
      assert.equal(check(member), false);
      assert.equal(check(null), false);
    });
  }
});

describe('canReviewApplication', () => {
  const applicant = (role: UserRole, status: UserStatus = 'pending') => ({ role, status });

  it('lets an approved admin review a pending member or ambassador', () => {
    assert.equal(canReviewApplication(admin, applicant('member')), true);
    assert.equal(canReviewApplication(admin, applicant('ambassador')), true);
  });

  it('refuses anyone who is not pending, and pending admins', () => {
    for (const status of USER_STATUSES.filter((s) => s !== 'pending')) {
      assert.equal(canReviewApplication(admin, applicant('member', status)), false, status);
    }
    assert.equal(canReviewApplication(admin, applicant('admin')), false);
  });

  it('refuses non-admins and unapproved admins', () => {
    for (const who of [member, ambassador, null, actor('admin', { status: 'pending' })]) {
      assert.equal(canReviewApplication(who, applicant('member')), false);
    }
  });
});

describe('canPromoteToAmbassador and canDemoteToMember', () => {
  const target = (role: UserRole, status: UserStatus = 'approved') => ({
    id: `target-${role}`,
    role,
    status,
  });

  it('lets an approved admin promote an approved member and demote an approved ambassador', () => {
    assert.equal(canPromoteToAmbassador(admin, target('member')), true);
    assert.equal(canDemoteToMember(admin, target('ambassador')), true);
  });

  it('only goes one way each: member up, ambassador down', () => {
    assert.equal(canPromoteToAmbassador(admin, target('ambassador')), false);
    assert.equal(canDemoteToMember(admin, target('member')), false);
  });

  it('never touches an admin, the acting admin themself, or an unapproved account', () => {
    for (const check of [canPromoteToAmbassador, canDemoteToMember]) {
      assert.equal(check(admin, target('admin')), false);
      // The id alone decides "themself", whatever the role on record says.
      assert.equal(check(admin, { ...target('member'), id: admin.id }), false);
      assert.equal(check(admin, { ...target('ambassador'), id: admin.id }), false);
      for (const status of NOT_APPROVED) {
        assert.equal(check(admin, target('member', status)), false, status);
        assert.equal(check(admin, target('ambassador', status)), false, status);
      }
    }
  });

  it('refuses non-admins and unapproved admins', () => {
    for (const who of [member, ambassador, null, actor('admin', { status: 'pending' })]) {
      assert.equal(canPromoteToAmbassador(who, target('member')), false);
      assert.equal(canDemoteToMember(who, target('ambassador')), false);
    }
  });
});

describe('canChangeAvatar', () => {
  it('lets every approved account change its own photo', () => {
    for (const a of [member, ambassador, admin]) assert.equal(canChangeAvatar(a), true, a.role);
  });

  it('refuses visitors and accounts that are not approved', () => {
    assert.equal(canChangeAvatar(null), false);
    for (const status of NOT_APPROVED) {
      assert.equal(canChangeAvatar(actor('member', { status })), false, status);
    }
  });
});

describe('category change requests', () => {
  it('lets only approved ambassadors ask', () => {
    assert.equal(canRequestCategoryChange(ambassador), true);
    for (const who of [member, admin, null]) assert.equal(canRequestCategoryChange(who), false);
    for (const status of NOT_APPROVED) {
      assert.equal(canRequestCategoryChange(actor('ambassador', { status })), false, status);
    }
  });

  it('lets only approved admins decide, and only while the request waits', () => {
    assert.equal(canReviewCategoryRequest(admin, { status: 'pending' }), true);
    for (const status of ['approved', 'rejected', 'cancelled']) {
      assert.equal(canReviewCategoryRequest(admin, { status }), false, status);
    }
    for (const who of [member, ambassador, null, actor('admin', { status: 'pending' })]) {
      assert.equal(canReviewCategoryRequest(who, { status: 'pending' }), false);
    }
  });
});

describe('seesAdminQueues', () => {
  it('shows the admin queues to approved admins only', () => {
    assert.equal(seesAdminQueues(admin), true);
    for (const who of [member, ambassador, null]) assert.equal(seesAdminQueues(who), false);
    for (const status of NOT_APPROVED) {
      assert.equal(seesAdminQueues(actor('admin', { status })), false, status);
    }
  });
});

describe('canReapply', () => {
  it('lets a rejected member or ambassador reapply', () => {
    assert.equal(canReapply(actor('member', { status: 'rejected' })), true);
    assert.equal(canReapply(actor('ambassador', { status: 'rejected' })), true);
  });

  it('refuses every other status, admins and visitors', () => {
    for (const status of USER_STATUSES.filter((s) => s !== 'rejected')) {
      assert.equal(canReapply(actor('member', { status })), false, status);
    }
    assert.equal(canReapply(actor('admin', { status: 'rejected' })), false);
    assert.equal(canReapply(null), false);
  });
});
