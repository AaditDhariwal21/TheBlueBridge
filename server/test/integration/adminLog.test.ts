import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { sql } from 'kysely';

import type { Db } from '../../src/db/schema.ts';
import { listAdminActions, logAdminAction } from '../../src/features/adminLog/adminLog.service.ts';
import { approveMember, rejectMember } from '../../src/features/members/members.service.ts';
import { removeTopic } from '../../src/features/queries/queries.service.ts';
import type { Viewer } from '../../src/middleware/authenticate.ts';
import {
  createTestDatabase,
  isWaitingOnLock,
  pgError,
  skipWithoutDatabase,
  waitUntil,
  type TestDatabase,
} from '../support/database.ts';
import { categoryId, insertTopic, insertUser, type TestUser } from '../support/fixtures.ts';
import { serviceDeps } from '../support/testApp.ts';

/** The admin action log's guarantees, checked against the database itself. */
describe('admin action log', { skip: skipWithoutDatabase }, () => {
  let t: TestDatabase;
  let admin: TestUser;
  let viewer: Viewer;

  before(async () => {
    t = await createTestDatabase();
  });
  after(async () => {
    await t.drop();
  });
  beforeEach(async () => {
    await t.reset();
    admin = await insertUser(t.db, { role: 'admin', name: 'Root Admin' });
    viewer = { id: admin.id, role: 'admin', status: 'approved', email: admin.email };
  });

  const entryCount = async () =>
    (
      await t.db
        .selectFrom('admin_action_logs')
        .select(sql<number>`count(*)::int`.as('n'))
        .executeTakeFirstOrThrow()
    ).n;

  async function writeEntry(): Promise<string> {
    const applicant = await insertUser(t.db, { status: 'pending', name: 'Priya' });
    await approveMember(serviceDeps(t.db), viewer, applicant.id, 'Checked');
    const row = await t.db
      .selectFrom('admin_action_logs')
      .select('log_id')
      .executeTakeFirstOrThrow();
    return row.log_id;
  }

  describe('append-only', () => {
    it('refuses UPDATE, DELETE and TRUNCATE, even from a superuser', async () => {
      const id = await writeEntry();
      for (const statement of [
        sql`update public.admin_action_logs set reason = 'edited' where log_id = ${id}`,
        sql`delete from public.admin_action_logs where log_id = ${id}`,
        sql`truncate public.admin_action_logs`,
      ]) {
        const error = await pgError(statement.execute(t.db));
        assert.equal(error.constraint, 'admin_action_logs_append_only');
        assert.equal(error.code, '42501'); // insufficient_privilege
      }
      assert.equal(await entryCount(), 1);
    });

    it('grants nobody UPDATE, DELETE or TRUNCATE, not even its owner', async () => {
      const { rows } = await t.pool.query<{ grantee: string; privilege_type: string }>(`
        select coalesce(r.rolname, 'PUBLIC') as grantee, acl.privilege_type
        from pg_class c
        cross join lateral aclexplode(c.relacl) acl
        left join pg_roles r on r.oid = acl.grantee
        where c.oid = 'public.admin_action_logs'::regclass
      `);
      assert.ok(rows.length > 0, 'the table has explicit privileges');
      assert.deepEqual(
        rows.filter((r) => ['UPDATE', 'DELETE', 'TRUNCATE'].includes(r.privilege_type)),
        [],
      );
      // The owner (the API's role) keeps what it needs: adding and reading entries.
      const owner = rows.filter((r) => r.grantee === 'postgres').map((r) => r.privilege_type);
      assert.ok(owner.includes('INSERT') && owner.includes('SELECT'));
    });

    it('accepts only the known actions, matching targets and short reasons', async () => {
      const insert = (values: Record<string, unknown>) =>
        sql`insert into public.admin_action_logs (admin_id, action, target_type, target_id, target_label, reason)
            values (${admin.id}, ${values.action}, ${values.targetType}, ${crypto.randomUUID()}, ${values.label}, ${values.reason})`.execute(
          t.db,
        );
      const valid = { action: 'member_approved', targetType: 'user', label: 'Priya', reason: null };
      const cases: [Record<string, unknown>, string][] = [
        [{ ...valid, action: 'member_suspended' }, 'admin_action_logs_action_check'],
        [{ ...valid, targetType: 'blog' }, 'admin_action_logs_target_type_check'],
        [{ ...valid, targetType: 'query_topic' }, 'admin_action_logs_target_type_check'],
        [
          { ...valid, action: 'query_topic_created', targetType: 'blog' },
          'admin_action_logs_target_type_check',
        ],
        [{ ...valid, label: '' }, 'admin_action_logs_target_label_check'],
        [{ ...valid, reason: 'x'.repeat(501) }, 'admin_action_logs_reason_check'],
        [{ ...valid, reason: ' padded ' }, 'admin_action_logs_reason_check'],
      ];
      for (const [values, constraint] of cases) {
        assert.equal((await pgError(insert(values))).constraint, constraint);
      }
      await insert(valid);
      await insert({ ...valid, action: 'query_topic_deleted', targetType: 'query_topic' });
    });

    it('reads entries written before Queries had topics under the current names', async () => {
      // Append-only: entries from before 0018 keep their stored names; nothing rewrites them.
      const topicId = crypto.randomUUID();
      await sql`insert into public.admin_action_logs (admin_id, action, target_type, target_id, target_label)
                values (${admin.id}, 'query_blog_created', 'blog', ${topicId}, 'Tech questions'),
                       (${admin.id}, 'query_blog_deleted', 'blog', ${topicId}, 'Tech questions')`.execute(
        t.db,
      );
      const { entries } = await listAdminActions(t.db, { limit: 10 });
      assert.deepEqual(entries.map((e) => [e.action, e.target.type, e.target.id]).sort(), [
        ['query_topic_created', 'query_topic', topicId],
        ['query_topic_deleted', 'query_topic', topicId],
      ]);
      const filtered = await listAdminActions(t.db, { limit: 10, action: 'query_topic_deleted' });
      assert.deepEqual(
        filtered.entries.map((e) => e.action),
        ['query_topic_deleted'],
      );
    });

    it('keeps an entry readable after its target is removed: no foreign key on the target', async () => {
      const topicId = await insertTopic(t.db, {
        categoryId: await categoryId(t.db, 'Tech'),
        createdBy: admin.id,
        title: 'Tech questions',
      });
      await removeTopic(t.db, viewer, topicId, null);
      // Even a hard delete of the target leaves the entry and its label.
      await t.db.deleteFrom('query_topics').where('topic_id', '=', topicId).execute();
      const entry = await t.db
        .selectFrom('admin_action_logs')
        .select(['target_id', 'target_label'])
        .executeTakeFirstOrThrow();
      assert.deepEqual(entry, { target_id: topicId, target_label: 'Tech questions' });
    });
  });

  describe('written atomically with the action', () => {
    // A reason the API's validation would stop, passed straight to the services so the
    // log insert itself fails after the action's own write.
    const TOO_LONG = 'x'.repeat(501);

    it('rolls an approval or rejection back when its entry cannot be written', async () => {
      // The note is valid for users.review_note; a test-only check makes the log refuse
      // this applicant's entry, after the decision itself was written.
      await sql`alter table public.admin_action_logs
        add constraint test_refuse_label check (target_label <> 'Refused')`.execute(t.db);
      try {
        for (const decide of [approveMember, rejectMember]) {
          const applicant = await insertUser(t.db, { status: 'pending', name: 'Refused' });
          const error = await pgError(decide(serviceDeps(t.db), viewer, applicant.id, 'A note'));
          assert.equal(error.constraint, 'test_refuse_label');

          const row = await t.db
            .selectFrom('users')
            .select(['status', 'reviewed_by', 'review_note'])
            .where('user_id', '=', applicant.id)
            .executeTakeFirstOrThrow();
          assert.deepEqual(row, { status: 'pending', reviewed_by: null, review_note: null });
        }
        assert.equal(await entryCount(), 0);
      } finally {
        await sql`alter table public.admin_action_logs drop constraint test_refuse_label`.execute(
          t.db,
        );
      }
    });

    it('rolls a topic removal back when its entry cannot be written', async () => {
      const topicId = await insertTopic(t.db, {
        categoryId: await categoryId(t.db, 'Legal'),
        createdBy: admin.id,
      });
      const error = await pgError(removeTopic(t.db, viewer, topicId, TOO_LONG));
      assert.equal(error.constraint, 'admin_action_logs_reason_check');

      const row = await t.db
        .selectFrom('query_topics')
        .select('deleted_at')
        .where('topic_id', '=', topicId)
        .executeTakeFirstOrThrow();
      assert.equal(row.deleted_at, null);
      assert.equal(await entryCount(), 0);
    });

    it('refuses to log outside a transaction', async () => {
      const entry = {
        adminId: admin.id,
        action: 'member_approved' as const,
        targetId: crypto.randomUUID(),
        targetLabel: 'Priya',
        reason: null,
      };
      await assert.rejects(logAdminAction(t.db, entry), /inside the transaction/);
      await t.db.transaction().execute((trx: Db) => logAdminAction(trx, entry));
      assert.equal(await entryCount(), 1);
    });
  });

  it('serialises concurrent approvals on the applicant row, so only one is logged', async () => {
    const applicant = await insertUser(t.db, { status: 'pending' });
    const other = await t.pool.connect();
    try {
      // Another admin's approval, in progress: it holds the applicant's row.
      await other.query('begin');
      await other.query(
        `update public.users set status = 'approved', reviewed_by = $2, reviewed_at = now()
         where user_id = $1`,
        [applicant.id, admin.id],
      );

      let settled = false;
      const racing = approveMember(serviceDeps(t.db), viewer, applicant.id, null).finally(() => {
        settled = true;
      });
      racing.catch(() => null); // inspected below

      // Without the row lock the approval would read "pending" now, approve again and
      // write a second log entry.
      const waiting = async () => {
        const { rows } = await t.pool.query<{ pid: number }>(
          `select pid from pg_stat_activity where query like '%for no key update%' and pid <> pg_backend_pid()`,
        );
        return (await Promise.all(rows.map((r) => isWaitingOnLock(t.pool, r.pid)))).some(Boolean);
      };
      await waitUntil(async () => settled || (await waiting()));
      assert.equal(settled, false, 'the approval should wait for the other transaction');

      await other.query('commit');
      await assert.rejects(racing, { code: 'CONFLICT' });
      assert.equal(await entryCount(), 0);
    } finally {
      other.release();
    }
  });
});
