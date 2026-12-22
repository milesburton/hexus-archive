import { beforeEach, describe, expect, it } from 'vitest';
import { type Db, migrate, openDb } from '../src/db.ts';
import type { User } from '../src/model.ts';
import {
  addReply,
  createForum,
  createReport,
  createSession,
  createThread,
  deleteEmptyForum,
  editPost,
  findPost,
  findSessionUser,
  findThread,
  findUserById,
  isFirstPost,
  listForumSummaries,
  listMembers,
  listOpenReports,
  listPosts,
  listThreads,
  logAction,
  moveThread,
  POSTS_PER_PAGE,
  postPosition,
  purgeExpiredSessions,
  recentModLog,
  resolveReport,
  SNIPPET_MARKS,
  searchPosts,
  setThreadFlag,
  setUserBan,
  siteTotals,
  softDeletePost,
  softDeleteThread,
  toFtsQuery,
} from '../src/repo.ts';
import { addUser } from './helpers.ts';

let db: Db;
let alice: User;
let bob: User;

const must = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('missing');
  return value;
};

beforeEach(async () => {
  db = openDb(':memory:');
  alice = must(findUserById(db, await addUser(db, 'alice')));
  bob = must(findUserById(db, await addUser(db, 'bob')));
});

describe('schema', () => {
  it('seeds the community boards and is safe to migrate twice', () => {
    expect(listForumSummaries(db).map((f) => f.name)).toContain('General Discussion');
    expect(migrate(db)).toBe(15);
    expect(listForumSummaries(db)).toHaveLength(5);
  });

  it('lists archive boards before the live community boards', () => {
    db.prepare(
      "INSERT INTO forums (category, name, description, sort_order, is_archive) VALUES ('Hexus.net archive: X', 'Old board', '', 0, 1)",
    ).run();
    expect(listForumSummaries(db)[0]?.name).toBe('Old board');
    expect(listForumSummaries(db).at(-1)?.is_archive).toBe(0);
  });
});

describe('threads and posts', () => {
  it('creates a thread with its first post and counts it', () => {
    const id = createThread(db, { forumId: 1, title: 'Hello', body: 'First!', user: alice });
    addReply(db, { threadId: id, body: 'Welcome back', user: bob });
    const thread = must(findThread(db, id));
    expect(thread.reply_count).toBe(1);
    expect(listPosts(db, id, 1).items.map((p) => p.body)).toEqual(['First!', 'Welcome back']);
    expect(must(findUserById(db, alice.id)).post_count).toBe(1);
    expect(siteTotals(db)).toMatchObject({ members: 2, threads: 1, posts: 2 });
    expect(listForumSummaries(db).find((f) => f.id === 1)?.post_count).toBe(2);
  });

  it('pages posts and finds a post’s position', () => {
    const id = createThread(db, { forumId: 1, title: 'Long', body: 'p1', user: alice });
    const ids = Array.from({ length: POSTS_PER_PAGE + 2 }, (_, i) =>
      addReply(db, { threadId: id, body: `r${i}`, user: bob }),
    );
    const page2 = listPosts(db, id, 2);
    expect(page2.pages).toBe(2);
    expect(page2.items).toHaveLength(3);
    expect(postPosition(db, must(findPost(db, must(ids.at(-1)))))).toBe(POSTS_PER_PAGE + 3);
  });

  it('soft deletes posts and keeps counts right', () => {
    const id = createThread(db, { forumId: 1, title: 'T', body: 'p1', user: alice });
    const reply = must(findPost(db, addReply(db, { threadId: id, body: 'oops', user: bob })));
    expect(isFirstPost(db, reply)).toBe(false);
    softDeletePost(db, reply);
    expect(listPosts(db, id, 1).total).toBe(1);
    expect(must(findThread(db, id)).reply_count).toBe(0);
    expect(must(findUserById(db, bob.id)).post_count).toBe(0);
  });

  it('edits posts and records who edited', () => {
    const id = createThread(db, { forumId: 1, title: 'T', body: 'typo', user: alice });
    const first = must(listPosts(db, id, 1).items[0]);
    expect(isFirstPost(db, first)).toBe(true);
    editPost(db, first.id, 'fixed', bob.id);
    expect(must(findPost(db, first.id))).toMatchObject({ body: 'fixed', edited_by: bob.id });
  });

  it('pins, locks, moves and deletes threads', () => {
    const older = createThread(db, { forumId: 1, title: 'Older', body: 'x', user: alice });
    createThread(db, { forumId: 1, title: 'Newer', body: 'x', user: alice });
    setThreadFlag(db, older, 'is_sticky', true);
    setThreadFlag(db, older, 'is_locked', true);
    expect(listThreads(db, 1, 1).items[0]?.title).toBe('Older');
    expect(must(findThread(db, older)).is_locked).toBe(1);
    moveThread(db, older, 2);
    expect(must(findThread(db, older)).forum_id).toBe(2);
    softDeleteThread(db, older);
    expect(listThreads(db, 2, 1).total).toBe(0);
  });
});

describe('forums', () => {
  it('only deletes empty boards', () => {
    const empty = createForum(db, { category: 'Community', name: 'Empty', description: '', sortOrder: 9 });
    expect(deleteEmptyForum(db, empty)).toBe(true);
    createThread(db, { forumId: 1, title: 'T', body: 'x', user: alice });
    expect(deleteEmptyForum(db, 1)).toBe(false);
  });
});

describe('sessions and bans', () => {
  it('finds the user for a live session only', () => {
    createSession(db, 'live', alice.id, 60);
    createSession(db, 'dead', alice.id, -1);
    expect(findSessionUser(db, 'live')?.username).toBe('alice');
    expect(findSessionUser(db, 'dead')).toBeUndefined();
    expect(purgeExpiredSessions(db)).toBe(1);
  });

  it('ends sessions when a member is banned and restores them on unban', () => {
    createSession(db, 's', bob.id, 60);
    setUserBan(db, bob.id, 'spam');
    expect(findSessionUser(db, 's')).toBeUndefined();
    expect(must(findUserById(db, bob.id))).toMatchObject({ ban_reason: 'spam' });
    setUserBan(db, bob.id, null);
    expect(must(findUserById(db, bob.id)).banned_at).toBeNull();
  });

  it('lists members newest first', () => {
    expect(listMembers(db, 1).items.map((u) => u.username)).toEqual(['bob', 'alice']);
  });
});

describe('reports and the moderation log', () => {
  it('opens and resolves reports once', () => {
    const id = createThread(db, { forumId: 1, title: 'T', body: 'rude', user: alice });
    const postId = must(listPosts(db, id, 1).items[0]).id;
    const reportId = createReport(db, postId, bob.id, 'rude');
    expect(listOpenReports(db)).toMatchObject([{ reporter: 'bob', post_author: 'alice', reason: 'rude' }]);
    expect(resolveReport(db, reportId, bob.id)).toBe(true);
    expect(resolveReport(db, reportId, bob.id)).toBe(false);
    expect(listOpenReports(db)).toHaveLength(0);
  });

  it('records actions newest first', () => {
    logAction(db, { actorId: alice.id, action: 'lock', targetType: 'thread', targetId: 1 });
    logAction(db, { actorId: null, action: 'role', targetType: 'user', targetId: 2, detail: 'admin' });
    expect(recentModLog(db).map((e) => [e.actor, e.action])).toEqual([
      [null, 'role'],
      ['alice', 'lock'],
    ]);
  });
});

describe('search', () => {
  it('turns user input into a safe full-text query', () => {
    expect(toFtsQuery('  GeForce "6800 ultra"  ')).toBe('"GeForce" "6800" "ultra"');
    expect(toFtsQuery('   ')).toBeNull();
    expect(toFtsQuery('OR AND NEAR(')).toBe('"OR" "AND" "NEAR("');
  });

  it('finds posts by words and marks the matches', () => {
    const id = createThread(db, {
      forumId: 1,
      title: 'Cards',
      body: 'My GeForce 6800 runs hot',
      user: alice,
    });
    addReply(db, { threadId: id, body: 'Radeon here', user: bob });
    const hits = searchPosts(db, 'geforce', 1);
    expect(hits.total).toBe(1);
    expect(hits.items[0]?.snippet).toContain(`${SNIPPET_MARKS.start}GeForce${SNIPPET_MARKS.end}`);
    expect(searchPosts(db, '', 1).total).toBe(0);
  });

  it('hides deleted posts and threads from results', () => {
    const id = createThread(db, { forumId: 1, title: 'Gone', body: 'secret words', user: alice });
    softDeleteThread(db, id);
    expect(searchPosts(db, 'secret', 1).total).toBe(0);
  });
});

describe('board running totals', () => {
  // What the front page used to count from scratch on every change.
  const recount = (db: Db) =>
    db
      .prepare(
        `SELECT f.id AS forum_id,
           (SELECT COUNT(*) FROM threads t WHERE t.forum_id = f.id AND t.deleted_at IS NULL) AS threads,
           (SELECT COUNT(*) FROM threads t JOIN posts p ON p.thread_id = t.id AND p.deleted_at IS NULL
             WHERE t.forum_id = f.id AND t.deleted_at IS NULL) AS posts
         FROM forums f ORDER BY f.id`,
      )
      .all();
  const stored = (db: Db) =>
    db.prepare('SELECT forum_id, threads, posts FROM forum_stats ORDER BY forum_id').all();

  it('match a full recount through posting, deleting, moving and new boards', async () => {
    const db = openDb(':memory:');
    const user = must(findUserById(db, await addUser(db, 'alice')));
    const board = createForum(db, { category: 'Community', name: 'Extra', description: '', sortOrder: 9 });
    const a = createThread(db, { forumId: 1, title: 'A', body: 'first', user });
    const b = createThread(db, { forumId: 1, title: 'B', body: 'first', user });
    addReply(db, { threadId: a, body: 'two', user });
    const reply = addReply(db, { threadId: a, body: 'three', user });
    addReply(db, { threadId: b, body: 'two', user });
    expect(stored(db)).toEqual(recount(db));

    softDeletePost(db, must(findPost(db, reply)));
    expect(stored(db)).toEqual(recount(db));
    moveThread(db, a, board);
    expect(stored(db)).toEqual(recount(db));
    softDeleteThread(db, b);
    expect(stored(db)).toEqual(recount(db));
    addReply(db, { threadId: b, body: 'into a deleted thread', user });
    moveThread(db, b, board);
    expect(stored(db)).toEqual(recount(db));
    db.prepare('UPDATE threads SET deleted_at = NULL WHERE id = ?').run(b);
    expect(stored(db)).toEqual(recount(db));

    const summary = listForumSummaries(db).find((f) => f.id === board);
    expect([summary?.thread_count, summary?.post_count]).toEqual([2, 5]);
    expect(siteTotals(db)).toMatchObject({ threads: 2, posts: 5 });
  });
});
