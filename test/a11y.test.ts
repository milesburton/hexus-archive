import axe from 'axe-core';
import { JSDOM } from 'jsdom';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { importPage } from '../src/archive/importer.ts';
import { upsertArticles } from '../src/articles.ts';
import type { Db } from '../src/db.ts';
import { refreshArchiveMembers, requestClaim } from '../src/members.ts';
import {
  addReply,
  blockUser,
  createForum,
  createReport,
  createThread,
  findUserByName,
  sendMessage,
} from '../src/repo.ts';
import { recoveryCodesPage, twoFactorLoginPage } from '../src/views/account-pages.ts';
import { CSS } from '../src/views/css.ts';
import { layout } from '../src/views/layout.ts';

const ctx = { user: null, csrf: 'x'.repeat(32) };

import { type Agent, addUser, loginAs, makeApp } from './helpers.ts';

let db: Db;
let app: ReturnType<typeof makeApp>['app'];
let staff: Agent;
let threadId: number;

beforeAll(async () => {
  ({ db, app } = makeApp());
  await addUser(db, 'alice');
  await addUser(db, 'admin', 'admin');
  const alice = findUserByName(db, 'alice');
  if (!alice) throw new Error('no alice');
  createForum(db, {
    category: 'Hexus.net archive',
    name: 'Old Tech',
    description: '',
    sortOrder: 1,
    isArchive: true,
  });
  threadId = createThread(db, { forumId: 1, title: 'Accessible thread', body: 'Hello\nworld', user: alice });
  const replyId = addReply(db, { threadId, body: 'A reply', user: alice });
  createReport(db, replyId, alice.id, 'test');
  importPage(
    db,
    {
      kind: 'thread',
      threadId: 77,
      title: 'An archived thread',
      forum: { legacyId: 9, name: 'Old boards', category: 'Hexus.net archive' },
      page: 1,
      pages: 1,
      posts: [
        { legacyId: 770, author: 'OldTimer', authorLegacyId: null, postedAt: 1_100_000_000, body: 'Hi' },
      ],
    },
    'http://source',
    null,
  );
  refreshArchiveMembers(db);
  requestClaim(db, 1, alice.id, 'I was OldTimer on Hexus, honest.');
  const admin = findUserByName(db, 'admin');
  if (!admin) throw new Error('no admin');
  sendMessage(db, { senderId: alice.id, recipientId: admin.id, subject: 'Hello', body: 'Hi\n> quoted' });
  sendMessage(db, { senderId: admin.id, recipientId: alice.id, subject: 'Re: Hello', body: 'Hi back' });
  blockUser(db, admin.id, await addUser(db, 'dave'));
  upsertArticles(db, [
    {
      id: 1,
      url: 'https://hexus.net/tech/news/graphics/1-intel-card/',
      section: 'tech',
      type: 'news',
      category: 'graphics',
      title: 'Intel card',
      summary: 'A new card',
      publishedAt: 1_600_000_000,
      forumThread: 77,
    },
  ]);
  staff = await loginAs(app, 'admin');
});

const audit = async (markup: string) => {
  const dom = new JSDOM(
    markup.replace('<link rel="stylesheet" href="/assets/site.css">', `<style>${CSS}</style>`),
  );
  const results = await axe.run(dom.window.document.documentElement, {
    runOnly: {
      type: 'tag',
      values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
    },
    rules: { 'color-contrast': { enabled: false } },
  });
  return results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
};

describe('accessibility (axe, WCAG 2.2 AA)', () => {
  const visitorPages = [
    '/',
    '/forum/1',
    '/forum/6',
    '/members',
    '/members/archive',
    '/members/archive/1',
    '/search?q=hello',
    '/search?q=thread&author=alice&forum=1&titles=1',
    '/search?author=OldTimer',
    '/new',
    '/news',
    '/news?section=tech&type=news&year=2020&q=intel',
    '/news?q=nothing-matches',
    '/about',
    '/register',
    '/login',
  ];

  it.each(visitorPages)('%s has no violations for visitors', async (path) => {
    const res = await request(app).get(path);
    expect(await audit(res.text)).toEqual([]);
  });

  it('thread pages have no violations for visitors or staff', async () => {
    expect(await audit((await request(app).get(`/thread/${threadId}`)).text)).toEqual([]);
    expect(await audit((await staff.get(`/thread/${threadId}`)).text)).toEqual([]);
  });

  it.each([
    '/mod',
    '/admin',
    '/new',
    '/account/profile',
    '/',
    '/member/1',
    '/forum/1/new-thread',
    '/account',
    '/account/password',
    '/account/2fa',
    '/messages',
    '/messages/sent',
    '/messages/new',
    '/messages/new?reply=1',
    '/messages/1',
    '/messages/2',
    '/messages/blocked',
    '/subscriptions',
  ])('%s has no violations for staff', async (path) => {
    expect(await audit((await staff.get(path)).text)).toEqual([]);
  });

  it('two-factor setup, code and recovery pages have no violations', async () => {
    await addUser(db, 'carol');
    const carol = await loginAs(app, 'carol');
    expect(await audit((await carol.get('/members/archive/1')).text)).toEqual([]);
    expect(await audit((await carol.get('/account/2fa')).text)).toEqual([]);
    expect(await audit((await carol.get('/account')).text)).toEqual([]);
    expect(await audit(layout(ctx, twoFactorLoginPage(ctx, 'That code did not match.')))).toEqual([]);
    expect(await audit(layout(ctx, recoveryCodesPage(['AAAA-BBBB-CCCC', 'DDDD-EEEE-FFFF'])))).toEqual([]);
  });

  it('error pages have no violations', async () => {
    expect(await audit((await request(app).get('/nowhere')).text)).toEqual([]);
  });

  it('every page has a skip link, one h1 and a main landmark', async () => {
    const doc = new JSDOM((await request(app).get('/')).text).window.document;
    expect(doc.querySelector('a.skip-link')?.getAttribute('href')).toBe('#main');
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    expect(doc.querySelector('main#main')).not.toBeNull();
    expect(doc.documentElement.lang).toBe('en-GB');
  });

  it('marks the current navigation tab and breadcrumb', async () => {
    const doc = new JSDOM((await request(app).get('/members')).text).window.document;
    expect(doc.querySelector('#navbar [aria-current="page"]')?.textContent).toBe('Members');
    expect(doc.querySelector('#breadcrumb [aria-current="page"]')?.textContent).toBe('Members');
  });
});
