import { beforeEach, describe, expect, it } from 'vitest';
import { importPage, postTimes, snapshotTime } from '../src/archive/importer.ts';
import type { ParsedPost, ParsedThread } from '../src/archive/parse.ts';
import type { Db } from '../src/db.ts';
import {
  claimedMemberOf,
  decideClaim,
  findArchiveMemberByName,
  isReservedName,
  listArchiveMembers,
  listMemberPosts,
  listMemberThreads,
  listOpenClaims,
  memberBoards,
  refreshArchiveMembers,
  requestClaim,
} from '../src/members.ts';
import { addUser, csrfFrom, loginAs, makeApp, post, userId } from './helpers.ts';

const DAY = 86_400;
const T0 = 1_100_000_000; // November 2004

const postBy = (author: string, at: number | null, legacyId: number): ParsedPost => ({
  legacyId,
  author,
  authorLegacyId: null,
  postedAt: at,
  body: `Post ${legacyId} by ${author}`,
});

const thread = (
  threadId: number,
  posts: readonly ParsedPost[],
  title = `Thread ${threadId}`,
): ParsedThread => ({
  kind: 'thread',
  threadId,
  title,
  forum: { legacyId: 7, name: 'Hardware', category: 'Hexus.net archive' },
  page: 1,
  pages: 1,
  posts,
});

/** Two archived threads: Alice started both, Bob and a deleted account replied. */
const seed = (db: Db): void => {
  importPage(
    db,
    thread(1, [postBy('Alice', T0, 1), postBy('bob', T0 + 60, 2), postBy('deleted', T0 + 120, 3)]),
    'u1',
    null,
  );
  importPage(
    db,
    thread(2, [postBy('alice', T0 + DAY, 4), postBy('Guest', T0 + DAY, 5), postBy('Bob', T0 + 2 * DAY, 6)]),
    'u2',
    null,
  );
  refreshArchiveMembers(db);
};

describe('archived members', () => {
  let db: Db;
  beforeEach(() => {
    db = makeApp().db;
    seed(db);
  });

  it('are built from the archived posts, one per name, without placeholder names', () => {
    const all = listArchiveMembers(db, 1);
    expect(all.items.map((m) => [m.username.toLowerCase(), m.post_count, m.thread_count])).toEqual([
      ['alice', 2, 2],
      ['bob', 2, 0],
    ]);
    expect(findArchiveMemberByName(db, 'ALICE')).toMatchObject({ first_post_at: T0, last_post_at: T0 + DAY });
    expect(isReservedName(db, 'deleted')).toBe(false);
    expect(isReservedName(db, 'Bob')).toBe(true);
  });

  it('can be found by the start of the name and refreshed again without losing claims', async () => {
    expect(listArchiveMembers(db, 1, 'bo').items.map((m) => m.username.toLowerCase())).toEqual(['bob']);
    expect(listArchiveMembers(db, 1, '%').total).toBe(0);
    const carol = await addUser(db, 'carol');
    const bob = findArchiveMemberByName(db, 'bob');
    if (!bob) throw new Error('no bob');
    requestClaim(db, bob.id, carol, 'I posted as bob in 2004 from my work address.');
    const claim = listOpenClaims(db)[0];
    if (!claim) throw new Error('no claim');
    decideClaim(db, claim.id, carol, true);
    expect(refreshArchiveMembers(db)).toBe(2);
    expect(claimedMemberOf(db, carol)?.username.toLowerCase()).toBe('bob');
  });

  it('list their posts, threads and busiest boards', () => {
    const alice = findArchiveMemberByName(db, 'alice');
    if (!alice) throw new Error('no alice');
    expect(listMemberPosts(db, alice, 1).items.map((p) => p.thread_title)).toEqual(['Thread 2', 'Thread 1']);
    expect(listMemberThreads(db, alice).map((t) => [t.title, t.reply_count])).toEqual([
      ['Thread 2', 2],
      ['Thread 1', 2],
    ]);
    expect(memberBoards(db, alice)).toEqual([expect.objectContaining({ name: 'Hardware', posts: 2 })]);
  });
});

describe('claims', () => {
  let db: Db;
  let carol: number;
  let dave: number;
  let bobId: number;
  let aliceId: number;
  beforeEach(async () => {
    db = makeApp().db;
    seed(db);
    carol = await addUser(db, 'carol');
    dave = await addUser(db, 'dave');
    bobId = findArchiveMemberByName(db, 'bob')?.id ?? 0;
    aliceId = findArchiveMemberByName(db, 'alice')?.id ?? 0;
  });

  it('allow one open claim per account and one owner per member', () => {
    expect(requestClaim(db, bobId, carol, 'evidence')).toBe('requested');
    expect(requestClaim(db, aliceId, carol, 'evidence')).toBe('own-claim-open');
    expect(requestClaim(db, bobId, dave, 'evidence')).toBe('requested');
    const [first, second] = listOpenClaims(db);
    if (!first || !second) throw new Error('claims missing');
    expect(decideClaim(db, first.id, dave, true)).toEqual({ memberId: bobId, userId: carol, approved: true });
    // Dave's competing claim was closed by the approval.
    expect(listOpenClaims(db)).toEqual([]);
    expect(decideClaim(db, second.id, dave, true)).toBeNull();
    expect(requestClaim(db, bobId, dave, 'evidence')).toBe('already-claimed');
    expect(requestClaim(db, aliceId, carol, 'evidence')).toBe('has-member');
  });

  it('can be rejected, after which the account may claim again', () => {
    requestClaim(db, bobId, carol, 'evidence');
    const claim = listOpenClaims(db)[0];
    if (!claim) throw new Error('no claim');
    expect(decideClaim(db, claim.id, dave, false)).toEqual({
      memberId: bobId,
      userId: carol,
      approved: false,
    });
    expect(claimedMemberOf(db, carol)).toBeUndefined();
    expect(requestClaim(db, aliceId, carol, 'evidence')).toBe('requested');
  });
});

describe('member pages', () => {
  it('show original members, link archived posts to them and reserve their names', async () => {
    const { app, db } = makeApp();
    seed(db);
    const alice = findArchiveMemberByName(db, 'alice');
    const thread1 = db.prepare('SELECT id FROM threads WHERE legacy_id = 1').get() as { id: number };
    const agent = (await import('supertest')).default.agent(app);

    const list = await agent.get('/members/archive?q=al');
    expect(list.status).toBe(200);
    expect(list.text).toContain(`/members/archive/${alice?.id}`);
    expect((await agent.get('/members')).text).toContain('Original Hexus members');

    const profile = await agent.get(`/members/archive/${alice?.id}`);
    expect(profile.text).toContain('Threads started');
    expect(profile.text).toContain('Log in</a> or <a href="/register">register</a>');
    expect((await agent.get('/members/archive/999')).status).toBe(404);

    const threadPage = await agent.get(`/thread/${thread1.id}`);
    expect(threadPage.text).toContain(`href="/members/archive/${alice?.id}"`);
    expect(threadPage.text).toContain('recovered');

    const csrf = csrfFrom((await agent.get('/register')).text);
    const taken = await agent.post('/register').type('form').send({
      _csrf: csrf,
      username: 'BOB',
      email: 'b@example.com',
      password: 'correct horse battery',
      confirm: 'correct horse battery',
    });
    expect(taken.status).toBe(409);
    expect(taken.text).toContain('belongs to an original Hexus member');
  });

  it('let a member claim a name and an administrator approve it', async () => {
    const { app, db } = makeApp();
    seed(db);
    await addUser(db, 'carol');
    await addUser(db, 'boss', 'admin');
    const bob = findArchiveMemberByName(db, 'bob');
    if (!bob) throw new Error('no bob');
    const anon = (await import('supertest')).default(app);
    expect((await anon.post(`/members/archive/${bob.id}/claim`)).status).toBeGreaterThanOrEqual(300);

    const carol = await loginAs(app, 'carol');
    const short = await post(
      carol,
      `/members/archive/${bob.id}/claim`,
      { evidence: 'me' },
      `/members/archive/${bob.id}`,
    );
    expect(short.status).toBe(400);
    const sent = await post(
      carol,
      `/members/archive/${bob.id}/claim`,
      { evidence: 'I was bob; my Hexus email was bob@old.example.' },
      `/members/archive/${bob.id}`,
    );
    expect(sent.status).toBe(303);
    expect((await carol.get(`/members/archive/${bob.id}`)).text).toContain('waiting for an administrator');
    const claim = listOpenClaims(db)[0];
    if (!claim) throw new Error('no claim');
    expect((await post(carol, `/admin/claim/${claim.id}/approve`)).status).toBe(403);

    const boss = await loginAs(app, 'boss');
    const admin = await boss.get('/admin');
    expect(admin.text).toContain('my Hexus email was bob@old.example.');
    expect((await post(boss, `/admin/claim/${claim.id}/approve`, {}, '/admin')).status).toBe(303);
    expect((await post(boss, `/admin/claim/${claim.id}/approve`, {}, '/admin')).status).toBe(409);
    expect(claimedMemberOf(db, userId(db, 'carol'))?.id).toBe(bob.id);
    expect((await carol.get(`/member/${userId(db, 'carol')}`)).text).toContain(`/members/archive/${bob.id}`);
    expect((await carol.get(`/members/archive/${bob.id}`)).text).toContain('This member is now');
  });
});

describe('dates for undated posts', () => {
  it('come from the post before, the capture time or the post after', () => {
    expect(postTimes([postBy('a', null, 1), postBy('b', 50, 2), postBy('c', null, 3)], null)).toEqual([
      50, 50, 50,
    ]);
    expect(postTimes([postBy('a', null, 1), postBy('b', 50, 2)], 10)).toEqual([10, 50]);
    expect(postTimes([postBy('a', null, 1)], null)).toEqual([null]);
  });

  it('are never invented from a missing capture time', () => {
    expect(snapshotTime('')).toBeNull();
    expect(snapshotTime('00000000000000')).toBeNull();
    expect(snapshotTime('20050101000000')).toBe(1_104_537_600);
    const { db } = makeApp();
    expect(importPage(db, thread(9, [postBy('a', null, 91)]), 'u', null)).toEqual({ threadId: 0, added: 0 });
    expect(importPage(db, thread(9, [postBy('a', null, 91)]), 'u', T0).added).toBe(1);
  });
});
