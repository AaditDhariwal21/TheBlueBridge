import { randomBytes } from 'node:crypto';

import { sql } from 'kysely';

import type { Db, QueryVisibility, UserRole, UserStatus } from '../../src/db/schema.ts';
import { generateReferralCode } from '../../src/lib/referralCode.ts';

export interface TestUser {
  id: string;
  email: string;
  name: string;
  code: string;
  referralCodeId: string;
}

/** Category id by seeded name ('Health', 'Finance', 'Tech', 'Entrepreneurship', 'Legal'). */
export async function categoryId(db: Db, name: string): Promise<string> {
  const row = await db
    .selectFrom('categories')
    .select('cat_id')
    .where('cat_name', '=', name)
    .executeTakeFirstOrThrow();
  return row.cat_id;
}

export function uniqueEmail(): string {
  return `user-${randomBytes(4).toString('hex')}@example.com`;
}

/** An Auth user, a profile (approved unless told otherwise), categories and an own referral code. */
export async function insertUser(
  db: Db,
  options: {
    role?: UserRole;
    status?: UserStatus;
    categories?: string[];
    referredBy?: TestUser;
    name?: string;
  } = {},
): Promise<TestUser> {
  const email = uniqueEmail();
  const name = options.name ?? `Test ${options.role ?? 'member'}`;
  return db.transaction().execute(async (trx) => {
    const { rows } = await sql<{
      id: string;
    }>`insert into auth.users (email) values (${email}) returning id`.execute(trx);
    const id = rows[0]?.id;
    if (id === undefined) throw new Error('auth user not created');

    await trx
      .insertInto('users')
      .values({
        user_id: id,
        name,
        phone_number: '+919876543210',
        occupation: 'Engineer',
        role: options.role ?? 'member',
        status: options.status ?? 'approved',
        referral_code_id: options.referredBy?.referralCodeId ?? null,
      })
      .execute();

    for (const category of options.categories ?? []) {
      await trx
        .insertInto('user_categories')
        .values({ user_id: id, cat_id: await categoryId(trx, category) })
        .execute();
    }

    const code = generateReferralCode();
    const { referral_code_id } = await trx
      .insertInto('referral_codes')
      .values({ user_id: id, code })
      .returning('referral_code_id')
      .executeTakeFirstOrThrow();

    return { id, email, name, code, referralCodeId: referral_code_id };
  });
}

/** A blog and its category links, written in one transaction (as the API will). */
export async function insertBlog(
  db: Db,
  options: {
    authorId: string;
    categoryIds: string[];
    title?: string;
    body?: string;
    /** Pins created_at (and updated_at), e.g. to make several blogs tie. */
    createdAt?: Date;
  },
): Promise<string> {
  return db.transaction().execute(async (trx) => {
    const { blog_id } = await trx
      .insertInto('blogs')
      .values({
        user_id: options.authorId,
        title: options.title ?? 'A title',
        body: options.body ?? 'A body',
        ...(options.createdAt && {
          created_at: options.createdAt,
          updated_at: options.createdAt,
        }),
      })
      .returning('blog_id')
      .executeTakeFirstOrThrow();
    for (const cat_id of options.categoryIds) {
      await trx.insertInto('blogs_categories').values({ blog_id, cat_id }).execute();
    }
    return blog_id;
  });
}

export async function insertComment(
  db: Db,
  options: { blogId: string; authorId: string; parentId?: string },
): Promise<string> {
  const { comment_id } = await db
    .insertInto('comments')
    .values({
      blog_id: options.blogId,
      user_id: options.authorId,
      parent_comment_id: options.parentId ?? null,
      body: 'A comment',
    })
    .returning('comment_id')
    .executeTakeFirstOrThrow();
  return comment_id;
}

/**
 * A query container as the API wrote them before migration 0018 (blogs.type = 'query', one
 * category, its queries as comments), for the expand-contract tests. The blog and its category
 * link go in one transaction: their rules are checked at commit.
 */
export async function insertLegacyQueryContainer(
  db: Db,
  options: { authorId: string; categoryId: string; title?: string; body?: string },
): Promise<string> {
  return db.transaction().execute(async (trx) => {
    const { rows } = await sql<{ blog_id: string }>`
      insert into public.blogs (user_id, type, title, body)
      values (${options.authorId}, 'query', ${options.title ?? 'Ask our ambassadors'},
              ${options.body ?? 'Questions welcome here.'})
      returning blog_id`.execute(trx);
    const blogId = rows[0]?.blog_id;
    if (blogId === undefined) throw new Error('legacy query container not created');
    await trx
      .insertInto('blogs_categories')
      .values({ blog_id: blogId, cat_id: options.categoryId })
      .execute();
    return blogId;
  });
}

/** A live topic of Queries in a category (one live per category). */
export async function insertTopic(
  db: Db,
  options: { categoryId: string; createdBy: string; title?: string },
): Promise<string> {
  const { topic_id } = await db
    .insertInto('query_topics')
    .values({
      cat_id: options.categoryId,
      title: options.title ?? 'Ask our ambassadors',
      description: 'Questions welcome here.',
      created_by: options.createdBy,
    })
    .returning('topic_id')
    .executeTakeFirstOrThrow();
  return topic_id;
}

export async function insertQuery(
  db: Db,
  options: { topicId: string; authorId: string; visibility: QueryVisibility; body?: string },
): Promise<string> {
  const { query_id } = await db
    .insertInto('queries')
    .values({
      topic_id: options.topicId,
      user_id: options.authorId,
      visibility: options.visibility,
      body: options.body ?? 'A query',
    })
    .returning('query_id')
    .executeTakeFirstOrThrow();
  return query_id;
}

export async function insertReply(
  db: Db,
  options: { queryId: string; authorId: string; parentId?: string },
): Promise<string> {
  const { reply_id } = await db
    .insertInto('query_replies')
    .values({
      query_id: options.queryId,
      parent_reply_id: options.parentId ?? null,
      user_id: options.authorId,
      body: 'A reply',
    })
    .returning('reply_id')
    .executeTakeFirstOrThrow();
  return reply_id;
}

/**
 * A complete, valid membership application as the API takes it (sign-up adds the account
 * fields; reapplying sends it as is). Override any answer.
 */
export function applicationInput<T extends object>(overrides: T) {
  return { ...APPLICATION, ...overrides };
}

const APPLICATION = {
  name: '  Aditi   Vyas ',
  maidenName: null,
  phoneNumber: '+91 98765-43210',
  city: 'Pune',
  state: 'Maharashtra',
  country: 'in',
  jodhpurConnections: ['born_here', 'family_roots'],
  connectionOther: null,
  schoolPassYear: 2008,
  schoolName: 'St. Patrick’s Vidya Bhawan',
  collegePassYear: 'na',
  collegeName: null,
  highestDegree: 'n/a',
  profession: 'Technology',
  occupation: 'Product Manager',
  linkedinUrl: 'linkedin.com/in/aditi-vyas',
  journeyStage: 'mid_career',
  journeyStageOther: null,
  joinReasons: ['network', 'mentorship'],
  joinReasonOther: null,
  appliedRole: 'member',
  categoryIds: [],
  weeklyHours: null,
};
