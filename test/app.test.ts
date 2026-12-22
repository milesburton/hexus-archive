import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import {
  createForum,
  createThread,
  findThread,
  findUserById,
  findUserByName,
  listPosts,
} from '../src/repo.ts';
import { createRateLimiter } from '../src/security.ts';
import {
  addUser,
  csrfFrom,
  formFor,
  loginAs,
  makeApp,
  PASSWORD,
  post,
  testLimits,
  userId,
} from './helpers.ts';

let db: Db;
let app: ReturnType<typeof makeApp>['app'];

beforeEach(async () => {
  ({ db, app } = makeApp());
  await addUser(db, 'alice');
  await addUser(db, 'bob');
  await addUser(db, 'mod', 'moderator');
  await addUser(db, 'admin', 'admin');
});

const aliceThread = () => {
  const alice = findUserByName(db, 'alice');
  if (!alice) throw new Error('no alice');
  return createThread(db, { forumId: 1, title: 'Hello Hexus', body: 'First post', user: alice });
};

describe('public pages', () => {
  it.each(['/', '/forum/1', '/members', '/search?q=hexus', '/about', '/register', '/login', '/member/1'])(
    '%s renders',
    async (path) => {
      const res = await request(app).get(path);
      expect(res.status).toBe(200);
      expect(res.text).toContain('Hexus Archive @ MilesBurton.com');
    },
  );

  it('returns 404 pages for unknown things', async () => {
    for (const path of ['/forum/999', '/thread/999', '/post/999', '/member/999', '/forum/abc', '/nowhere']) {
      expect((await request(app).get(path)).status).toBe(404);
    }
  });

  it('serves the stylesheet and a health check', async () => {
    expect((await request(app).get('/assets/site.css')).type).toBe('text/css');
    expect((await request(app).get('/healthz')).body).toEqual({ ok: true });
    const icon = await request(app).get('/favicon.svg');
    expect(icon.status).toBe(200);
    expect(icon.type).toBe('image/svg+xml');
    expect((await request(app).get('/favicon.ico')).headers.location).toBe('/favicon.svg');
  });

  it('sends security headers', async () => {
    const res = await request(app).get('/');
    expect(res.headers['content-security-policy']).toContain("script-src 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('escapes user content in pages', async () => {
    const alice = findUserByName(db, 'alice');
    if (!alice) throw new Error('no alice');
    const id = createThread(db, {
      forumId: 1,
      title: '<script>x</script>',
      body: '<img src=x onerror=y>',
      user: alice,
    });
    const res = await request(app).get(`/thread/${id}`);
    expect(res.text).not.toContain('<script>x');
    expect(res.text).toContain('&lt;img src=x onerror=y&gt;');
  });

  it('redirects post links to the right page and anchor', async () => {
    const id = aliceThread();
    const first = listPosts(db, id, 1).items[0];
    const res = await request(app).get(`/post/${first?.id}`);
    expect(res.headers.location).toBe(`/thread/${id}#post-${first?.id}`);
  });
});

describe('registration and login', () => {
  it('registers, logs the new member in and shows a welcome', async () => {
    const agent = request.agent(app);
    const csrf = await formFor(agent, '/register');
    const res = await agent.post('/register').type('form').send({
      _csrf: csrf,
      username: 'New Hexite',
      email: 'new@example.com',
      password: 'a good long password',
      confirm: 'a good long password',
      website: '',
    });
    expect(res.status).toBe(303);
    const home = await agent.get('/');
    expect(home.text).toContain('Welcome! Your account is ready.');
    expect(home.text).toContain('Welcome back');
    expect(findUserByName(db, 'new hexite')?.role).toBe('member');
  });

  it('shows validation errors and keeps what was typed', async () => {
    const agent = request.agent(app);
    const csrf = await formFor(agent, '/register');
    const res = await agent
      .post('/register')
      .type('form')
      .send({ _csrf: csrf, username: 'x', email: 'x@example.com', password: 'p', confirm: 'p' });
    expect(res.status).toBe(400);
    expect(res.text).toContain('role="alert"');
    expect(res.text).toContain('value="x@example.com"');
  });

  it('refuses duplicate usernames and emails', async () => {
    const agent = request.agent(app);
    const csrf = await formFor(agent, '/register');
    const res = await agent.post('/register').type('form').send({
      _csrf: csrf,
      username: 'ALICE',
      email: 'other@example.com',
      password: 'a good long password',
      confirm: 'a good long password',
    });
    expect(res.status).toBe(409);
  });

  it('rejects bots that fill the hidden field', async () => {
    const agent = request.agent(app);
    const csrf = await formFor(agent, '/register');
    const res = await agent.post('/register').type('form').send({
      _csrf: csrf,
      username: 'botty',
      email: 'bot@example.com',
      password: 'a good long password',
      confirm: 'a good long password',
      website: 'http://spam.example',
    });
    expect(res.status).toBe(400);
    expect(findUserByName(db, 'botty')).toBeUndefined();
  });

  it('rate limits registrations per address', async () => {
    const limited = makeApp({ ...testLimits, register: createRateLimiter(0, 60_000) });
    const agent = request.agent(limited.app);
    const csrf = await formFor(agent, '/register');
    const res = await agent.post('/register').type('form').send({ _csrf: csrf, username: 'someone' });
    expect(res.status).toBe(429);
  });

  it('rejects bad passwords without saying which part was wrong', async () => {
    const agent = request.agent(app);
    const csrf = await formFor(agent);
    for (const username of ['alice', 'nobody']) {
      const res = await agent
        .post('/login')
        .type('form')
        .send({ _csrf: csrf, username, password: 'wrong password' });
      expect(res.status).toBe(401);
      expect(res.text).toContain('That username and password do not match.');
    }
  });

  it('rate limits login attempts', async () => {
    const limited = makeApp({ ...testLimits, login: createRateLimiter(0, 60_000) });
    const agent = request.agent(limited.app);
    const csrf = await formFor(agent);
    const res = await agent.post('/login').type('form').send({ _csrf: csrf, username: 'x', password: 'y' });
    expect(res.status).toBe(429);
  });

  it('only redirects to local addresses after login', async () => {
    const agent = request.agent(app);
    const csrf = await formFor(agent);
    const res = await agent
      .post('/login')
      .type('form')
      .send({ _csrf: csrf, username: 'alice', password: PASSWORD, next: '//evil.example/' });
    expect(res.headers.location).toBe('/');
  });

  it('logs out', async () => {
    const agent = await loginAs(app, 'alice');
    const res = await post(agent, '/logout');
    expect(res.status).toBe(303);
    expect((await agent.get('/')).text).toContain('You have logged out.');
  });

  it('refuses banned members', async () => {
    const agent = await loginAs(app, 'mod');
    await post(agent, `/admin/user/${userId(db, 'bob')}/ban`, { reason: 'spamming' });
    const fresh = request.agent(app);
    const csrf = await formFor(fresh);
    const res = await fresh
      .post('/login')
      .type('form')
      .send({ _csrf: csrf, username: 'bob', password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.text).toContain('spamming');
  });
});

describe('CSRF protection', () => {
  it('rejects form posts without a matching token', async () => {
    const agent = await loginAs(app, 'alice');
    const id = aliceThread();
    const res = await agent.post(`/thread/${id}/reply`).type('form').send({ _csrf: 'forged', body: 'hi' });
    expect(res.status).toBe(403);
    expect(listPosts(db, id, 1).total).toBe(1);
  });

  it('rejects posts from a browser with no token cookie', async () => {
    const res = await request(app)
      .post('/login')
      .type('form')
      .send({ _csrf: 'x', username: 'alice', password: PASSWORD });
    expect(res.status).toBe(403);
  });
});

describe('posting', () => {
  it('sends visitors to log in before posting', async () => {
    const res = await request(app).get('/forum/1/new-thread');
    expect(res.status).toBe(303);
    expect(res.headers.location).toBe('/login?next=%2Fforum%2F1%2Fnew-thread');
  });

  it('starts a thread and replies to it', async () => {
    const agent = await loginAs(app, 'alice');
    const created = await post(
      agent,
      '/forum/1/new-thread',
      { title: 'Remember Hexus?', body: 'Good times' },
      '/forum/1/new-thread',
    );
    expect(created.status).toBe(303);
    const threadId = Number(created.headers.location?.split('/').pop());
    const bob = await loginAs(app, 'bob');
    const reply = await post(bob, `/thread/${threadId}/reply`, { body: 'I do!' }, `/thread/${threadId}`);
    expect(reply.status).toBe(303);
    const page = await bob.get(`/thread/${threadId}`);
    expect(page.text).toContain('Good times');
    expect(page.text).toContain('I do!');
  });

  it('refuses empty and over-long posts', async () => {
    const agent = await loginAs(app, 'alice');
    const empty = await post(agent, '/forum/1/new-thread', { title: '', body: 'x' }, '/forum/1/new-thread');
    expect(empty.status).toBe(400);
    const id = aliceThread();
    const long = await post(agent, `/thread/${id}/reply`, { body: 'x'.repeat(20_001) }, `/thread/${id}`);
    expect(long.status).toBe(400);
  });

  it('refuses threads in archive boards and replies to locked threads', async () => {
    const archive = createForum(db, {
      category: 'Archive',
      name: 'Old',
      description: '',
      sortOrder: 1,
      isArchive: true,
    });
    const agent = await loginAs(app, 'alice');
    expect((await agent.get(`/forum/${archive}/new-thread`)).status).toBe(403);
    const id = aliceThread();
    const mod = await loginAs(app, 'mod');
    await post(mod, `/thread/${id}/lock`, {}, `/thread/${id}`);
    const res = await post(agent, `/thread/${id}/reply`, { body: 'late' }, `/thread/${id}`);
    expect(res.status).toBe(403);
  });

  it('rate limits posting', async () => {
    const limited = makeApp({ ...testLimits, post: createRateLimiter(0, 60_000) });
    await addUser(limited.db, 'carol');
    const agent = await loginAs(limited.app, 'carol');
    const res = await post(agent, '/forum/1/new-thread', { title: 'Hi', body: 'x' }, '/forum/1/new-thread');
    expect(res.status).toBe(429);
  });

  it('lets authors edit their posts but not other people’s', async () => {
    const id = aliceThread();
    const postId = listPosts(db, id, 1).items[0]?.id;
    const alice = await loginAs(app, 'alice');
    const edited = await post(alice, `/post/${postId}/edit`, { body: 'Edited text' }, `/post/${postId}/edit`);
    expect(edited.status).toBe(303);
    expect(listPosts(db, id, 1).items[0]?.body).toBe('Edited text');
    const bob = await loginAs(app, 'bob');
    expect((await bob.get(`/post/${postId}/edit`)).status).toBe(403);
  });

  it('lets authors delete replies but not the first post', async () => {
    const id = aliceThread();
    const bob = await loginAs(app, 'bob');
    await post(bob, `/thread/${id}/reply`, { body: 'oops' }, `/thread/${id}`);
    const [first, reply] = listPosts(db, id, 1).items;
    expect((await post(bob, `/post/${reply?.id}/delete`, {}, `/thread/${id}`)).status).toBe(303);
    expect(listPosts(db, id, 1).total).toBe(1);
    const alice = await loginAs(app, 'alice');
    expect((await post(alice, `/post/${first?.id}/delete`, {}, `/thread/${id}`)).status).toBe(400);
  });

  it('lets members report posts for moderators to review', async () => {
    const id = aliceThread();
    const postId = listPosts(db, id, 1).items[0]?.id;
    const bob = await loginAs(app, 'bob');
    const res = await post(bob, `/post/${postId}/report`, { reason: 'Off topic' }, `/thread/${id}`);
    expect(res.status).toBe(303);
    const mod = await loginAs(app, 'mod');
    const queue = await mod.get('/mod');
    expect(queue.text).toContain('Off topic');
    const reportId = queue.text.match(/\/mod\/report\/(\d+)\/resolve/)?.[1];
    expect((await post(mod, `/mod/report/${reportId}/resolve`, {}, '/mod')).status).toBe(303);
    expect((await mod.get('/mod')).text).toContain('Nothing to review.');
  });
});

describe('moderation', () => {
  it('keeps members out of the moderation and admin pages', async () => {
    const alice = await loginAs(app, 'alice');
    expect((await alice.get('/mod')).status).toBe(403);
    expect((await alice.get('/admin')).status).toBe(403);
    const id = aliceThread();
    expect((await post(alice, `/thread/${id}/lock`, {}, `/thread/${id}`)).status).toBe(403);
  });

  it('lets moderators pin, lock, move and delete threads, and logs it', async () => {
    const id = aliceThread();
    const mod = await loginAs(app, 'mod');
    for (const action of ['sticky', 'lock']) {
      expect((await post(mod, `/thread/${id}/${action}`, {}, `/thread/${id}`)).status).toBe(303);
    }
    expect(findThread(db, id)).toMatchObject({ is_sticky: 1, is_locked: 1 });
    await post(mod, `/thread/${id}/move`, { forum_id: '2' }, `/thread/${id}`);
    expect(findThread(db, id)?.forum_id).toBe(2);
    expect((await post(mod, `/thread/${id}/move`, { forum_id: '999' }, `/thread/${id}`)).status).toBe(400);
    await post(mod, `/thread/${id}/unsticky`, {}, `/thread/${id}`);
    await post(mod, `/thread/${id}/unlock`, {}, `/thread/${id}`);
    await post(mod, `/thread/${id}/delete`, {}, `/thread/${id}`);
    expect(findThread(db, id)?.deleted_at).not.toBeNull();
    expect((await request(app).get(`/thread/${id}`)).status).toBe(404);
    expect((await mod.get('/mod')).text).toContain('delete thread');
  });

  it('lets moderators edit anyone’s post', async () => {
    const id = aliceThread();
    const postId = listPosts(db, id, 1).items[0]?.id;
    const mod = await loginAs(app, 'mod');
    expect(
      (await post(mod, `/post/${postId}/edit`, { body: 'Moderated' }, `/post/${postId}/edit`)).status,
    ).toBe(303);
  });

  it('lets moderators ban and unban members but not admins', async () => {
    const mod = await loginAs(app, 'mod');
    const bob = userId(db, 'bob');
    expect((await post(mod, `/admin/user/${bob}/ban`, { reason: '' })).status).toBe(400);
    expect((await post(mod, `/admin/user/${bob}/ban`, { reason: 'spam' })).status).toBe(303);
    expect(findUserById(db, bob)?.banned_at).not.toBeNull();
    expect((await post(mod, `/admin/user/${bob}/unban`)).status).toBe(303);
    expect(findUserById(db, bob)?.banned_at).toBeNull();
    expect((await post(mod, `/admin/user/${userId(db, 'admin')}/ban`, { reason: 'x' })).status).toBe(403);
  });
});

describe('administration', () => {
  it('lets admins change roles, but not their own', async () => {
    const admin = await loginAs(app, 'admin');
    const alice = userId(db, 'alice');
    expect((await post(admin, `/admin/user/${alice}/role`, { role: 'moderator' }, '/admin')).status).toBe(
      303,
    );
    expect(findUserById(db, alice)?.role).toBe('moderator');
    expect((await post(admin, `/admin/user/${alice}/role`, { role: 'emperor' }, '/admin')).status).toBe(400);
    expect(
      (await post(admin, `/admin/user/${userId(db, 'admin')}/role`, { role: 'member' }, '/admin')).status,
    ).toBe(403);
  });

  it('does not let moderators change roles', async () => {
    const mod = await loginAs(app, 'mod');
    expect((await post(mod, `/admin/user/${userId(db, 'alice')}/role`, { role: 'admin' })).status).toBe(403);
  });

  it('adds and edits boards', async () => {
    const admin = await loginAs(app, 'admin');
    await post(
      admin,
      '/admin/forum',
      { category: 'Community', name: 'Retro', description: 'Old kit', sort_order: '7' },
      '/admin',
    );
    const page = await admin.get('/');
    expect(page.text).toContain('Retro');
    expect((await post(admin, '/admin/forum', { name: '' }, '/admin')).status).toBe(400);
    expect(
      (await post(admin, '/admin/forum/1', { name: 'Chat', category: 'Community' }, '/admin')).status,
    ).toBe(303);
    expect((await admin.get('/')).text).toContain('Chat');
    expect((await post(admin, '/admin/forum/999', { name: 'x' }, '/admin')).status).toBe(404);
  });

  it('shows the admin and moderation tabs only to staff', async () => {
    const admin = await loginAs(app, 'admin');
    const page = (await admin.get('/')).text;
    expect(page).toContain('href="/admin"');
    expect(page).toContain('href="/mod"');
    const visitor = (await request(app).get('/')).text;
    expect(visitor).not.toContain('href="/admin"');
  });
});

describe('search', () => {
  it('finds posts and highlights matches', async () => {
    aliceThread();
    const res = await request(app).get('/search?q=first');
    expect(res.text).toContain('1 post matching');
    expect(res.text).toContain('<mark>First</mark>');
  });

  it('keeps the csrf token helper honest', async () => {
    expect(() => csrfFrom('<p>nothing</p>')).toThrow();
  });
});
