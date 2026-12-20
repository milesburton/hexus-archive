import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { now } from '../src/db.ts';
import { createPresence } from '../src/presence.ts';
import {
  addReply,
  createThread,
  findUserByName,
  indexVersion,
  listNewThreads,
  listOnlineMembers,
  markThreadRead,
  touchActivity,
} from '../src/repo.ts';
import { addUser, loginAs, makeApp, post } from './helpers.ts';

const setup = async () => {
  const { db, app } = makeApp();
  await addUser(db, 'alice');
  await addUser(db, 'bob');
  const user = (name: string) => {
    const u = findUserByName(db, name);
    if (!u) throw new Error(`no ${name}`);
    return u;
  };
  return { db, app, user };
};

describe('visits', () => {
  it('start a new visit after 15 minutes away, keeping the old one as the last visit', async () => {
    const { db, user } = await setup();
    const t = 1_800_000_000;
    const first = touchActivity(db, user('alice'), t);
    expect(first).toMatchObject({ last_activity_at: t, last_visit_at: t });
    expect(touchActivity(db, first, t + 30)).toBe(first);
    const later = touchActivity(db, first, t + 600);
    expect(later).toMatchObject({ last_activity_at: t + 600, last_visit_at: t });
    const back = touchActivity(db, later, t + 600 + 16 * 60);
    expect(back).toMatchObject({ last_activity_at: t + 600 + 16 * 60, last_visit_at: t + 600 });
    expect(user('alice')).toMatchObject({ last_visit_at: t + 600 });
  });

  it('list unread threads posted since the last visit until they are read', async () => {
    const { db, user } = await setup();
    const t = now();
    const threadId = createThread(db, { forumId: 1, title: 'Fresh', body: 'Hi', user: user('bob') });
    const alice = user('alice').id;
    expect(listNewThreads(db, alice, t - 100, 1).items.map((x) => x.title)).toEqual(['Fresh']);
    markThreadRead(db, alice, threadId, t + 5);
    expect(listNewThreads(db, alice, t - 100, 1).total).toBe(0);
    db.prepare('UPDATE threads SET last_post_at = ? WHERE id = ?').run(t + 10, threadId);
    expect(listNewThreads(db, alice, t - 100, 1).total).toBe(1);
    expect(listNewThreads(db, 0, t - 100, 1).total).toBe(1);
  });

  it('move the content version for posts but not for activity', async () => {
    const { db, user } = await setup();
    const before = indexVersion(db);
    touchActivity(db, user('alice'));
    expect(indexVersion(db)).toBe(before);
    const threadId = createThread(db, { forumId: 1, title: 'Counted', body: 'x', user: user('bob') });
    const afterThread = indexVersion(db);
    expect(afterThread).not.toBe(before);
    addReply(db, { threadId, body: 'y', user: user('alice') });
    expect(indexVersion(db)).not.toBe(afterThread);
  });

  it('list members active in the last 15 minutes', async () => {
    const { db, user } = await setup();
    const t = 1_800_000_000;
    touchActivity(db, user('alice'), t - 60);
    touchActivity(db, user('bob'), t - 3600);
    expect(listOnlineMembers(db, t).map((m) => m.username)).toEqual(['alice']);
  });
});

describe('guest presence', () => {
  it('counts each address once and forgets old ones', () => {
    const presence = createPresence();
    presence.seen('10.0.0.1', 1000);
    presence.seen('10.0.0.1', 1010);
    presence.seen('10.0.0.2', 1020);
    expect(presence.guests(1030, 900)).toBe(2);
    expect(presence.guests(1915, 900)).toBe(1);
  });
});

describe('new posts pages', () => {
  it('show guests the last day and members what is new to them', async () => {
    const { db, app, user } = await setup();
    const agent = await loginAs(app, 'alice');
    const t = now();
    db.prepare('UPDATE users SET last_visit_at = ?, last_activity_at = ? WHERE username = ?').run(
      t - 1000,
      t,
      'alice',
    );
    const threadId = createThread(db, { forumId: 1, title: 'Unread news', body: 'Hi', user: user('bob') });

    const guest = await request(app).get('/new');
    expect(guest.status).toBe(200);
    expect(guest.text).toContain('Unread news');

    const mine = await agent.get('/new');
    expect(mine.text).toContain('Unread news');
    expect((await agent.get('/forum/1')).text).toMatch(/class="thread-title unread"[^>]*>Unread news/);

    await agent.get(`/thread/${threadId}`);
    expect((await agent.get('/new')).text).not.toContain('Unread news');
    expect((await agent.get('/forum/1')).text).not.toMatch(/thread-title unread/);
  });

  it('mark everything read', async () => {
    const { db, app, user } = await setup();
    const agent = await loginAs(app, 'alice');
    const t = now();
    db.prepare('UPDATE users SET last_visit_at = ?, last_activity_at = ? WHERE username = ?').run(
      t - 1000,
      t,
      'alice',
    );
    createThread(db, { forumId: 1, title: 'Unread news', body: 'Hi', user: user('bob') });
    const res = await post(agent, '/new/mark-read', {}, '/new');
    expect(res.status).toBe(303);
    expect((await agent.get('/new')).text).not.toContain('Unread news');
  });

  it('shows who is online on the index', async () => {
    const { app } = await setup();
    const agent = await loginAs(app, 'alice');
    const res = await agent.get('/');
    expect(res.text).toContain('Currently active users');
    expect(res.text).toMatch(/<li><a href="\/member\/\d+">alice<\/a><\/li>/);
  });
});
