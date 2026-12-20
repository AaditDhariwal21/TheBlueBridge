import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { USER_STATUSES, type UserRole, type UserStatus } from '../db/schema.ts';
import {
  canAskAnonymously,
  canAskQuery,
  canChangeAvatar,
  canComment,
  canDemoteToMember,
  canEditProfile,
  canManageCategories,
  canModerate,
  canModerateQuery,
  canPromoteToAmbassador,
  canReapply,
  canRemoveQueryTopic,
  canReplyToQuery,
  canRequestCategoryChange,
  canReviewApplication,
  canReviewCategoryRequest,
  canStartQueryTopic,
  canUseAdminPanel,
  canViewQuery,
  canWriteBlog,
  isApproved,
  privateQueryAudience,
  seesAdminQueues,
  seesAnonymousAuthors,
  type QueryAccess,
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
  const checks = { canWriteBlog, canComment, canAskQuery };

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

/**
 * The access matrix for queries: every kind of person against a public and a private query in
 * the Tech topic, asked by AUTHOR. Columns: view, reply (answer or follow-up), moderate.
 */
describe('query access matrix', () => {
  const AUTHOR = 'author';
  const query = (visibility: QueryAccess['visibility']): QueryAccess => ({
    authorId: AUTHOR,
    categoryId: TECH,
    visibility,
  });
  type Row = [view: boolean, reply: boolean, moderate: boolean];
  const cases: { who: string; actor: ScopedActor | null; public: Row; private: Row }[] = [
    { who: 'visitor', actor: null, public: [false, false, false], private: [false, false, false] },
    {
      who: 'pending member',
      actor: actor('member', { status: 'pending' }),
      public: [true, false, false],
      private: [false, false, false],
    },
    { who: 'member', actor: member, public: [true, false, false], private: [false, false, false] },
    {
      who: 'author (member)',
      actor: actor('member', { id: AUTHOR }),
      public: [true, true, false],
      private: [true, true, false],
    },
    {
      who: 'suspended author',
      actor: actor('member', { id: AUTHOR, status: 'suspended' }),
      public: [true, false, false],
      private: [true, false, false],
    },
    {
      who: 'ambassador of the topic',
      actor: actor('ambassador', { categoryIds: [TECH] }),
      public: [true, true, true],
      private: [true, true, true],
    },
    {
      who: 'ambassador of another topic',
      actor: actor('ambassador', { categoryIds: [LEGAL] }),
      public: [true, false, false],
      private: [false, false, false],
    },
    {
      who: 'ambassador of another topic, who asked it',
      actor: actor('ambassador', { id: AUTHOR, categoryIds: [LEGAL] }),
      public: [true, true, false],
      private: [true, true, false],
    },
    {
      who: 'ambassador with no categories',
      actor: actor('ambassador'),
      public: [true, false, false],
      private: [false, false, false],
    },
    ...NOT_APPROVED.map((status) => ({
      who: `${status} ambassador of the topic`,
      actor: actor('ambassador', { status, categoryIds: [TECH] }),
      public: [true, false, false] as Row,
      private: [false, false, false] as Row,
    })),
    { who: 'admin', actor: admin, public: [true, true, true], private: [true, true, true] },
    ...NOT_APPROVED.map((status) => ({
      who: `${status} admin`,
      actor: actor('admin', { status }),
      public: [true, false, false] as Row,
      private: [false, false, false] as Row,
    })),
  ];

  for (const c of cases) {
    for (const visibility of ['public', 'private'] as const) {
      it(`${c.who} / ${visibility} query`, () => {
        const q = query(visibility);
        assert.deepEqual(
          [canViewQuery(c.actor, q), canReplyToQuery(c.actor, q), canModerateQuery(c.actor, q)],
          c[visibility],
        );
      });
    }
  }
});

describe('privateQueryAudience', () => {
  it('gives approved admins every private query', () => {
    assert.deepEqual(privateQueryAudience(admin), { kind: 'all' });
  });

  it('gives an approved ambassador her own and those in her categories', () => {
    assert.deepEqual(privateQueryAudience(ambassador), {
      kind: 'scoped',
      authorId: ambassador.id,
      categoryIds: [TECH, FINANCE],
    });
  });

  it('gives members, and every account that is not approved, only their own', () => {
    assert.deepEqual(privateQueryAudience(member), {
      kind: 'scoped',
      authorId: member.id,
      categoryIds: [],
    });
    for (const status of NOT_APPROVED) {
      for (const role of ['ambassador', 'admin'] as const) {
        const a = actor(role, { status, categoryIds: [TECH] });
        assert.deepEqual(privateQueryAudience(a), {
          kind: 'scoped',
          authorId: a.id,
          categoryIds: [],
        });
      }
    }
  });

  it('gives visitors nothing private', () => {
    assert.deepEqual(privateQueryAudience(null), {
      kind: 'scoped',
      authorId: null,
      categoryIds: [],
    });
  });

  it('agrees with canViewQuery on every private query', () => {
    const actors = [null, member, ambassador, admin, actor('admin', { status: 'suspended' })];
    const queries = [TECH, LEGAL].flatMap((categoryId) =>
      ['someone', member.id, ambassador.id].map((authorId) => ({
        authorId,
        categoryId,
        visibility: 'private' as const,
      })),
    );
    for (const a of actors) {
      const audience = privateQueryAudience(a);
      for (const q of queries) {
        const inAudience =
          audience.kind === 'all' ||
          audience.authorId === q.authorId ||
          audience.categoryIds.includes(q.categoryId);
        assert.equal(canViewQuery(a, q), inAudience, `${a?.id ?? 'visitor'} ${JSON.stringify(q)}`);
      }
    }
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

describe('canStartQueryTopic', () => {
  it('is for approved admins only', () => {
    assert.equal(canStartQueryTopic(admin), true);
    assert.equal(canStartQueryTopic(actor('admin', { status: 'pending' })), false);
  });

  it('refuses ambassadors, even in their own categories, members and visitors', () => {
    assert.equal(canStartQueryTopic(ambassador), false);
    assert.equal(canStartQueryTopic(member), false);
    assert.equal(canStartQueryTopic(null), false);
  });
});

describe('canUseAdminPanel and canRemoveQueryTopic', () => {
  for (const [name, check] of Object.entries({ canUseAdminPanel, canRemoveQueryTopic })) {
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

describe('anonymous queries', () => {
  it('may be asked publicly only', () => {
    assert.equal(canAskAnonymously('public'), true);
    assert.equal(canAskAnonymously('private'), false);
  });

  it('never reveal who asked, to anyone, admins included', () => {
    for (const role of ['member', 'ambassador', 'admin'] as const) {
      for (const status of USER_STATUSES) {
        assert.equal(seesAnonymousAuthors(actor(role, { status })), false, `${role} ${status}`);
      }
    }
    assert.equal(seesAnonymousAuthors(null), false);
  });
});

describe('canEditProfile', () => {
  it('lets every approved account edit its own profile', () => {
    for (const who of [member, ambassador, admin]) assert.equal(canEditProfile(who), true);
  });

  it('refuses visitors and accounts that are not approved (they reapply instead)', () => {
    assert.equal(canEditProfile(null), false);
    for (const status of NOT_APPROVED) {
      assert.equal(canEditProfile(actor('member', { status })), false, status);
      assert.equal(canEditProfile(actor('ambassador', { status })), false, status);
    }
  });
});

describe('canManageCategories', () => {
  it('is for approved admins only', () => {
    assert.equal(canManageCategories(admin), true);
    for (const who of [member, ambassador, null]) assert.equal(canManageCategories(who), false);
    for (const status of NOT_APPROVED) {
      assert.equal(canManageCategories(actor('admin', { status })), false, status);
    }
  });
});
