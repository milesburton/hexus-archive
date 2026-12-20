import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import type { User } from '../src/model.ts';
import {
  addReply,
  createThread,
  EMPTY_SEARCH,
  findUserById,
  isSubscribed,
  listSubscriptions,
  search,
  subscribe,
} from '../src/repo.ts';
import { type Agent, addUser, loginAs, makeApp, post } from './helpers.ts';

let db: Db;
let app: ReturnType<typeof makeApp>['app'];
let alice: User;
let bob: User;
let bobAgent: Agent;

const user = (id: number): User => {
  const u = findUserById(db, id);
  if (!u) throw new Error('no user');
  return u;
};

const backdate = (threadId: number, seconds: number) => {
  db.prepare('UPDATE thread_subscriptions SET created_at = created_at - ? WHERE thread_id = ?').run(
    seconds,
    threadId,
  );
  db.prepare('UPDATE thread_reads SET read_at = read_at - ? WHERE thread_id = ?').run(seconds, threadId);
  db.prepare('UPDATE threads SET last_post_at = last_post_at - ? WHERE id = ?').run(seconds, threadId);
};

beforeEach(async () => {
  ({ db, app } = makeApp());
  alice = user(await addUser(db, 'alice'));
  bob = user(await addUser(db, 'bob'));
  bobAgent = await loginAs(app, 'bob');
});

describe('thread subscriptions', () => {
  it('start automatically for the thread starter and repliers', () => {
    const id = createThread(db, { forumId: 1, title: 'Water cooling', body: 'Anyone?', user: alice });
    expect(isSubscribed(db, alice.id, id)).toBe(true);
    expect(isSubscribed(db, bob.id, id)).toBe(false);
    addReply(db, { threadId: id, body: 'Me', user: bob });
    expect(isSubscribed(db, bob.id, id)).toBe(true);
  });

  it('show new replies in the header and list until the thread is read', async () => {
    const id = createThread(db, { forumId: 1, title: 'Water cooling', body: 'Anyone?', user: alice });
    subscribe(db, bob.id, id);
    await bobAgent.get(`/thread/${id}`);
    backdate(id, 120);
    expect((await bobAgent.get('/')).text).not.toContain('Subscriptions: ');

    addReply(db, { threadId: id, body: 'A new reply', user: alice });
    expect((await bobAgent.get('/')).text).toContain('Subscriptions: 1 updated');
    const list = await bobAgent.get('/subscriptions');
    expect(list.text).toMatch(/class="thread-title unread" href="\/thread\/1">Water cooling/);

    await bobAgent.get(`/thread/${id}`);
    expect((await bobAgent.get('/subscriptions')).text).not.toContain('Subscriptions: 1 updated');
    expect(listSubscriptions(db, bob.id, 1).items[0]?.updated).toBe(0);
  });

  it('can be turned on and off from the thread and the list', async () => {
    const id = createThread(db, { forumId: 1, title: 'Case mods', body: 'Show yours', user: alice });
    const page = (await bobAgent.get(`/thread/${id}`)).text;
    expect(page).toContain(`action="/thread/${id}/subscribe"`);

    const on = await post(bobAgent, `/thread/${id}/subscribe`, {}, `/thread/${id}`);
    expect(on.headers.location).toBe(`/thread/${id}`);
    expect(isSubscribed(db, bob.id, id)).toBe(true);
    expect((await bobAgent.get(`/thread/${id}`)).text).toContain('You are subscribed');

    const off = await post(
      bobAgent,
      `/thread/${id}/unsubscribe`,
      { next: '/subscriptions' },
      '/subscriptions',
    );
    expect(off.headers.location).toBe('/subscriptions');
    expect(isSubscribed(db, bob.id, id)).toBe(false);
  });

  it('are for members only and ignore unsafe return addresses', async () => {
    expect((await request(app).get('/subscriptions')).status).toBe(303);
    const id = createThread(db, { forumId: 1, title: 'Case mods', body: 'x', user: alice });
    expect((await request(app).get(`/thread/${id}`)).text).not.toContain('/subscribe"');
    const off = await post(bobAgent, `/thread/${id}/subscribe`, { next: '//evil.example' }, `/thread/${id}`);
    expect(off.headers.location).toBe('/');
    expect((await post(bobAgent, '/thread/999/subscribe', {}, '/')).status).toBe(404);
  });
});

describe('search', () => {
  beforeEach(() => {
    createThread(db, {
      forumId: 1,
      title: 'Best 100% budget GPU',
      body: 'Radeon or GeForce for gaming?',
      user: alice,
    });
    createThread(db, { forumId: 2, title: 'Gaming chairs', body: 'Comfort matters', user: bob });
    db.prepare(
      `INSERT INTO posts (thread_id, user_id, author, body, created_at, is_archived) VALUES (1, NULL, 'OldTimer', 'Archived Radeon post', 1100000000, 1)`,
    ).run();
  });

  it('finds words in posts, optionally by author and board', () => {
    expect(search(db, { ...EMPTY_SEARCH, q: 'radeon' }, 1).total).toBe(2);
    expect(search(db, { ...EMPTY_SEARCH, q: 'radeon', author: 'oldtimer' }, 1).total).toBe(1);
    expect(search(db, { ...EMPTY_SEARCH, q: 'radeon', forumId: 2 }, 1).total).toBe(0);
  });

  it('lists an author’s posts, live or recovered, newest first', () => {
    const hits = search(db, { ...EMPTY_SEARCH, author: 'ALICE' }, 1);
    expect(hits.items.map((h) => h.thread_title)).toEqual(['Best 100% budget GPU']);
    expect(search(db, { ...EMPTY_SEARCH, author: 'OldTimer' }, 1).items[0]?.snippet).toBe(
      'Archived Radeon post',
    );
  });

  it('searches thread titles only, treating % and _ literally', () => {
    const titles = search(db, { ...EMPTY_SEARCH, q: 'gaming', titlesOnly: true }, 1);
    expect(titles.items.map((h) => h.thread_title)).toEqual(['Gaming chairs']);
    expect(titles.items[0]?.post_id).toBeNull();
    expect(search(db, { ...EMPTY_SEARCH, q: '100%', titlesOnly: true }, 1).total).toBe(1);
    expect(search(db, { ...EMPTY_SEARCH, q: '%', titlesOnly: true }, 1).total).toBe(1);
    expect(search(db, { ...EMPTY_SEARCH, q: '_', titlesOnly: true }, 1).total).toBe(0);
    expect(search(db, { ...EMPTY_SEARCH, author: 'bob', titlesOnly: true }, 1).total).toBe(1);
  });

  it('needs words or an author', () => {
    expect(search(db, { ...EMPTY_SEARCH, forumId: 1 }, 1).total).toBe(0);
  });

  it('keeps every option in the form and page links', async () => {
    const res = await request(app).get('/search?q=gaming&author=bob&forum=2&titles=1');
    expect(res.text).toContain('1 thread with “gaming” in the title by bob in');
    expect(res.text).toMatch(/<option value="2" selected>/);
    expect(res.text).toContain('name="titles" value="1" checked');
    expect(res.text).toContain('href="/thread/2"');
    const ignored = await request(app).get('/search?q=gaming&forum=999');
    expect(ignored.text).not.toContain('selected');
  });
});
