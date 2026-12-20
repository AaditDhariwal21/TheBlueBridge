import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import { sql } from 'kysely';

import type {
  QueryActivityDto,
  QueryDto,
  QueryReplyDto,
} from '../../src/features/queries/queries.dto.ts';
import { createTestDatabase, skipWithoutDatabase, type TestDatabase } from '../support/database.ts';
import { categoryId, insertTopic, insertUser, type TestUser } from '../support/fixtures.ts';
import { startTestApp, type TestApp } from '../support/testApp.ts';
import { createTokenKit } from '../support/tokens.ts';

interface ThreadBody {
  query: QueryDto;
  replies: QueryReplyDto[];
}

/**
 * Anonymous queries: who asked is never sent to anyone, on any surface, admins included. The
 * asker here is an ambassador of the topic's own category (the hardest case: she may answer and
 * moderate there too), with a distinctive name and occupation that must never appear in any
 * response anyone else gets, nor her id.
 */
describe('anonymous queries', { skip: skipWithoutDatabase }, () => {
  let t: TestDatabase;
  let app: TestApp;
  let tokens: Awaited<ReturnType<typeof createTokenKit>>;
  let tech: string;
  let topicId: string;
  let admin: TestUser;
  let asker: TestUser;
  let member: TestUser;
  let techAmb: TestUser;
  let otherAmb: TestUser;

  const ASKER_NAME = 'Zoravari Quietname';
  const ASKER_JOB = 'Secretive Occupation';
  const BODY = 'How do I negotiate a raise?';

  before(async () => {
    t = await createTestDatabase();
    tokens = await createTokenKit();
    tech = await categoryId(t.db, 'Tech');
  });
  after(async () => {
    await t.drop();
  });
  beforeEach(async () => {
    await t.reset();
    admin = await insertUser(t.db, { role: 'admin', name: 'Admin Person' });
    asker = await insertUser(t.db, {
      role: 'ambassador',
      categories: ['Tech'],
      name: ASKER_NAME,
      referredBy: admin,
    });
    await t.db
      .updateTable('users')
      .set({ occupation: ASKER_JOB })
      .where('user_id', '=', asker.id)
      .execute();
    member = await insertUser(t.db, { name: 'Mira Member', referredBy: admin });
    techAmb = await insertUser(t.db, {
      role: 'ambassador',
      categories: ['Tech'],
      name: 'Tara Tech',
      referredBy: admin,
    });
    otherAmb = await insertUser(t.db, {
      role: 'ambassador',
      categories: ['Legal'],
      name: 'Lila Legal',
      referredBy: admin,
    });
    topicId = await insertTopic(t.db, { categoryId: tech, createdBy: admin.id, title: 'Tech' });
    app = await startTestApp({ db: t.db, verifyAccessToken: tokens.verifyAccessToken });
  });
  afterEach(async () => {
    await app.close();
  });

  const as = (user: TestUser) => tokens.sign(user.id);

  /** Fails if a response carries anything that identifies the asker. */
  function assertNoIdentity(body: unknown, where: string): void {
    const text = JSON.stringify(body);
    for (const secret of [asker.id, ASKER_NAME, ASKER_JOB, asker.email]) {
      assert.ok(!text.includes(secret), `${where} reveals the asker (${secret})`);
    }
  }

  async function askAnonymously(): Promise<QueryDto> {
    const res = await app.post<{ query: QueryDto }>(
      '/queries',
      { topicId, visibility: 'public', anonymous: true, body: BODY },
      await as(asker),
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.query;
  }

  async function reply(user: TestUser, queryId: string, parentId: string | null = null) {
    const res = await app.post<{ reply: QueryReplyDto }>(
      `/queries/${queryId}/replies`,
      { body: 'A reply', parentId },
      await as(user),
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.reply;
  }

  it('is public only: a private anonymous query is refused by the API and the database', async () => {
    const res = await app.post(
      '/queries',
      { topicId, visibility: 'private', anonymous: true, body: BODY },
      await as(member),
    );
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_FAILED');
    assert.ok(res.body.error.fields?.anonymous);

    await assert.rejects(
      t.db
        .insertInto('queries')
        .values({
          topic_id: topicId,
          user_id: member.id,
          visibility: 'private',
          is_anonymous: true,
          body: BODY,
        })
        .execute(),
      (error: unknown) =>
        (error as { constraint?: string }).constraint === 'queries_anonymous_public_check',
    );
  });

  it('can never be made anonymous, or named, after it is asked', async () => {
    const query = await askAnonymously();
    await assert.rejects(
      sql`update public.queries set is_anonymous = false where query_id = ${query.id}`.execute(
        t.db,
      ),
      (error: unknown) =>
        (error as { constraint?: string }).constraint === 'queries_anonymity_immutable',
    );
    // An ordinary query stays ordinary too.
    const res = await app.post<{ query: QueryDto }>(
      '/queries',
      { topicId, visibility: 'public', body: 'Plain' },
      await as(member),
    );
    assert.equal(res.body.query.anonymous, false);
    await assert.rejects(
      sql`update public.queries set is_anonymous = true where query_id = ${res.body.query.id}`.execute(
        t.db,
      ),
    );
  });

  it('shows the asker her query as hers, without her name', async () => {
    const query = await askAnonymously();
    assert.equal(query.anonymous, true);
    assert.equal(query.mine, true);
    assert.equal(query.author, null);
    assert.equal(query.body, BODY);
    assertNoIdentity(query, 'the response to asking');

    const own = await app.get<{ items: QueryActivityDto[] }>('/me/queries', await as(asker));
    assert.deepEqual(
      own.body.items.map((item) => [item.kind, item.id, item.anonymous]),
      [['query', query.id, true]],
    );
  });

  it('never reveals the asker, on any surface, to anyone else', async () => {
    const query = await askAnonymously();
    const answer = await reply(techAmb, query.id);
    const followUp = await reply(asker, query.id, answer.id);
    // Her own reply under it: anonymous, but marked as the asker's.
    assert.equal(followUp.author, null);
    assert.equal(followUp.anonymous, true);
    assert.equal(followUp.byAsker, true);
    assertNoIdentity(followUp, 'the response to her follow-up');
    // Another member's answer is not anonymous (only ambassadors and admins answer).
    const adminAnswer = await reply(admin, query.id);
    assert.equal(adminAnswer.author?.name, 'Admin Person');
    assert.equal(adminAnswer.anonymous, false);

    for (const viewer of [member, techAmb, otherAmb, admin, asker]) {
      const token = await as(viewer);
      const who = viewer === asker ? 'the asker' : viewer.name;

      const thread = await app.get<ThreadBody>(`/queries/${query.id}`, token);
      assert.equal(thread.status, 200);
      assertNoIdentity(thread.body, `the thread, for ${who}`);
      assert.equal(thread.body.query.author, null);
      assert.equal(thread.body.query.anonymous, true);
      assert.equal(thread.body.query.mine, viewer === asker, who);
      const mine = thread.body.replies.find((r) => r.id === followUp.id);
      assert.deepEqual([mine?.author, mine?.anonymous, mine?.byAsker], [null, true, true], who);
      const theirs = thread.body.replies.find((r) => r.id === answer.id);
      assert.deepEqual([theirs?.author?.name, theirs?.anonymous], ['Tara Tech', false], who);

      for (const list of [
        '/queries?visibility=public',
        `/queries?visibility=public&topicId=${topicId}`,
        `/queries?visibility=public&topicId=${topicId}&status=answered`,
        '/query-topics',
      ]) {
        const res = await app.get(list, token);
        assert.equal(res.status, 200, list);
        assertNoIdentity(res.body, `${list}, for ${who}`);
      }
      assert.ok(
        JSON.stringify((await app.get('/queries?visibility=public', token)).body).includes(
          query.id,
        ),
        `${who} sees the query in the list`,
      );

      // Her profile, as anyone (herself included) opens it: neither the query nor her reply.
      const profile = await app.get<{ items: QueryActivityDto[] }>(
        `/members/${asker.id}/queries`,
        token,
      );
      assert.equal(profile.status, 200);
      assert.deepEqual(profile.body.items, [], `her profile, for ${who}`);

      const notifications = await app.get(`/me/notifications?include=queries`, token);
      assert.equal(notifications.status, 200);
      if (viewer !== asker) assertNoIdentity(notifications.body, `notifications of ${who}`);
    }

    // The admin panel: her record names her (it is her profile), but never links the query.
    const record = await app.get(`/admin/members/${asker.id}`, await as(admin));
    assert.equal(record.status, 200);
    const recordText = JSON.stringify(record.body);
    assert.ok(!recordText.includes(query.id) && !recordText.includes(BODY));
    const log = await app.get('/admin/action-logs', await as(admin));
    assertNoIdentity(log.body, 'the activity log');
  });

  it('notifies without recording who asked', async () => {
    const query = await askAnonymously();
    const answer = await reply(techAmb, query.id);
    await reply(asker, query.id, answer.id);

    const rows = await t.db
      .selectFrom('notifications')
      .select(['recipient_id', 'type', 'actor_id'])
      .execute();
    const types = rows.map(
      (row) =>
        `${row.type}:${row.recipient_id === techAmb.id ? 'tara' : row.recipient_id === asker.id ? 'asker' : 'other'}`,
    );
    // Tara hears of the new query and of the reply to her answer; the asker of the answer.
    assert.ok(types.includes('new_query:tara'));
    assert.ok(types.includes('answer_reply:tara'));
    assert.ok(types.includes('query_reply:asker'));
    // The asker is never named as the actor; Tara, who is not anonymous, is.
    assert.ok(rows.every((row) => row.actor_id !== asker.id));
    assert.ok(rows.some((row) => row.actor_id === techAmb.id));
    // The asker, an ambassador of the category, doesn't hear about her own query.
    assert.ok(!rows.some((row) => row.recipient_id === asker.id && row.type === 'new_query'));
  });

  it('can be moderated without revealing who asked', async () => {
    const query = await askAnonymously();
    const followUp = await reply(asker, query.id);
    const answer = await reply(techAmb, query.id, followUp.id);

    const removeReply = await app.del(
      `/queries/${query.id}/replies/${followUp.id}`,
      await as(techAmb),
    );
    assert.equal(removeReply.status, 204);
    const thread = await app.get<ThreadBody>(`/queries/${query.id}`, await as(member));
    assertNoIdentity(thread.body, 'the thread after a removal');
    const placeholder = thread.body.replies.find((r) => r.id === followUp.id);
    assert.deepEqual(
      [placeholder?.removed, placeholder?.author, placeholder?.anonymous, placeholder?.byAsker],
      [true, null, false, false],
    );
    assert.ok(thread.body.replies.some((r) => r.id === answer.id));

    const remove = await app.del(`/queries/${query.id}`, await as(admin));
    assert.equal(remove.status, 204);
    const gone = await app.get(`/queries/${query.id}`, await as(admin));
    assert.equal(gone.status, 404);
    assertNoIdentity(gone.body, 'the not-found answer');
  });

  it('leaves ordinary queries and their asker’s replies named', async () => {
    const res = await app.post<{ query: QueryDto }>(
      '/queries',
      { topicId, visibility: 'public', body: 'Named question' },
      await as(member),
    );
    assert.equal(res.body.query.author?.name, 'Mira Member');
    assert.equal(res.body.query.mine, true);
    const followUp = await reply(member, res.body.query.id);
    assert.deepEqual(
      [followUp.author?.name, followUp.anonymous, followUp.byAsker],
      ['Mira Member', false, true],
    );
    const profile = await app.get<{ items: QueryActivityDto[] }>(
      `/members/${member.id}/queries`,
      await as(admin),
    );
    assert.equal(profile.body.items.length, 2);
    assert.ok(profile.body.items.every((item) => !item.anonymous));
  });
});
