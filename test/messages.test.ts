import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { deleteMessageFor, listMessages, MESSAGE_LIMITS, sendMessage, setUserBan } from '../src/repo.ts';
import { validateMessage } from '../src/routes/messages.ts';
import { createRateLimiter } from '../src/security.ts';
import { type Agent, addUser, loginAs, makeApp, post, testLimits } from './helpers.ts';

let db: Db;
let app: ReturnType<typeof makeApp>['app'];
let alice: Agent;
let bob: Agent;
let aliceId: number;
let bobId: number;

const send = (agent: Agent, body: Record<string, string>) =>
  post(agent, '/messages/new', body, '/messages/new');

beforeEach(async () => {
  ({ db, app } = makeApp());
  aliceId = await addUser(db, 'alice');
  bobId = await addUser(db, 'bob');
  alice = await loginAs(app, 'alice');
  bob = await loginAs(app, 'bob');
});

describe('private messages', () => {
  it('are only for signed-in members', async () => {
    for (const path of ['/messages', '/messages/sent', '/messages/new', '/messages/1']) {
      const res = await request(app).get(path);
      expect(res.status).toBe(303);
      expect(res.headers.location).toBe(`/login?next=${encodeURIComponent(path)}`);
    }
  });

  it('go from sender to recipient, who sees an unread count until they open it', async () => {
    const sent = await send(alice, { to: 'BOB', subject: 'Old rigs', body: 'Still got that <b>Athlon</b>?' });
    expect(sent.status).toBe(303);
    expect(sent.headers.location).toBe('/messages/sent');

    expect((await alice.get('/messages/sent')).text).toContain('Old rigs');
    const inbox = await bob.get('/messages');
    expect(inbox.text).toContain('Private messages: 1 unread');
    expect(inbox.text).toMatch(/class="thread-title unread" href="\/messages\/1">Old rigs/);

    const read = await bob.get('/messages/1');
    expect(read.status).toBe(200);
    expect(read.text).toContain('Still got that &lt;b&gt;Athlon&lt;/b&gt;?');
    expect(read.text).not.toContain('1 unread');
    expect((await bob.get('/messages')).text).not.toContain('unread');
    expect((await alice.get('/messages/sent')).text).not.toContain('Not yet');
  });

  it('cannot be read by anyone else', async () => {
    await send(alice, { to: 'bob', subject: 'Private', body: 'Just for Bob' });
    await addUser(db, 'carol');
    const carol = await loginAs(app, 'carol');
    expect((await carol.get('/messages/1')).status).toBe(404);
    expect((await carol.get('/messages/new?reply=1')).text).not.toContain('Just for Bob');
    expect((await post(carol, '/messages/1/delete', {}, '/messages')).status).toBe(404);
    expect(listMessages(db, bobId, 'inbox', 1).total).toBe(1);
  });

  it('refuse unknown, banned or self recipients and bad input, keeping the draft', async () => {
    const unknown = await send(alice, { to: 'nobody', subject: 'Hi', body: 'Draft text' });
    expect(unknown.status).toBe(400);
    expect(unknown.text).toContain('no member here called');
    expect(unknown.text).toContain('Draft text');

    expect((await send(alice, { to: 'alice', subject: 'Hi', body: 'Me' })).text).toContain('to yourself');
    expect((await send(alice, { to: 'bob', subject: '', body: 'x' })).status).toBe(400);

    setUserBan(db, await addUser(db, 'mallory'), 'spam');
    expect((await send(alice, { to: 'mallory', subject: 'Hi', body: 'x' })).status).toBe(400);
    expect(listMessages(db, bobId, 'inbox', 1).total).toBe(0);
  });

  it('validate subject and body lengths', () => {
    const ok = { to: 'bob', subject: 'Hi', body: 'Hello' };
    expect(validateMessage(ok)).toBeNull();
    expect(validateMessage({ ...ok, subject: 'x'.repeat(MESSAGE_LIMITS.subject + 1) })).toContain('subject');
    expect(validateMessage({ ...ok, body: 'x'.repeat(MESSAGE_LIMITS.body + 1) })).toContain('at most');
    expect(validateMessage({ ...ok, body: '' })).toContain('empty');
  });

  it('reply with the sender, a Re: subject and the message quoted', async () => {
    sendMessage(db, {
      senderId: aliceId,
      recipientId: bobId,
      subject: 'Overclocking',
      body: 'Line one\nLine two',
    });
    const reply = (await bob.get('/messages/new?reply=1')).text;
    expect(reply).toContain('value="alice"');
    expect(reply).toContain('value="Re: Overclocking"');
    expect(reply).toContain('&gt; Line one\n&gt; Line two');
    // The sender cannot "reply" to their own message.
    expect((await alice.get('/messages/new?reply=1')).text).not.toContain('Re: Overclocking');
  });

  it('are deleted from each side separately, and from the database once both have', async () => {
    sendMessage(db, { senderId: aliceId, recipientId: bobId, subject: 'Bye', body: 'x' });
    const del = await post(bob, '/messages/1/delete', {}, '/messages');
    expect(del.headers.location).toBe('/messages');
    expect((await bob.get('/messages/1')).status).toBe(404);
    expect((await alice.get('/messages/1')).status).toBe(200);
    deleteMessageFor(db, 1, aliceId);
    expect((db.prepare('SELECT COUNT(*) AS n FROM private_messages').get() as { n: number }).n).toBe(0);
  });

  it('are rate limited', async () => {
    const limited = makeApp({ ...testLimits, message: createRateLimiter(1, 60_000) });
    await addUser(limited.db, 'alice');
    await addUser(limited.db, 'bob');
    const a = await loginAs(limited.app, 'alice');
    expect((await send(a, { to: 'bob', subject: 'One', body: 'x' })).status).toBe(303);
    expect((await send(a, { to: 'bob', subject: 'Two', body: 'x' })).status).toBe(429);
  });

  it('are offered from member pages', async () => {
    expect((await alice.get(`/member/${bobId}`)).text).toContain('/messages/new?to=bob');
    expect((await alice.get(`/member/${aliceId}`)).text).not.toContain('/messages/new?to=');
    expect((await alice.get('/messages/new?to=bob')).text).toContain('value="bob"');
  });
});
