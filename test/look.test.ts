import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { stripSiteName } from '../src/archive/parse.ts';
import { cachedBy } from '../src/cache.ts';
import { htmlToString } from '../src/html.ts';
import { addReply, createThread, findUserByName, listForumSummaries, siteTotals } from '../src/repo.ts';
import { avatarCells, avatarHue, avatarSvg } from '../src/views/avatar.ts';
import { clock, rankBadge, rankFor } from '../src/views/components.ts';
import { boardState, HOT_REPLIES, isUnread, newSince, threadState } from '../src/views/icons.ts';
import { addUser, makeApp } from './helpers.ts';

describe('generated avatars', () => {
  it('give the same picture for the same name, whatever the case', () => {
    expect(avatarSvg('OldTimer')).toBe(avatarSvg('oldtimer'));
    expect(avatarSvg('OldTimer')).not.toBe(avatarSvg('NewTimer'));
  });

  it('are mirrored left to right and stay inside the grid', () => {
    const cells = avatarCells('CAT-THE-FIFTH');
    const key = (x: number, y: number) => `${x},${y}`;
    const set = new Set(cells.map(([x, y]) => key(x, y)));
    for (const [x, y] of cells) {
      expect(set.has(key(4 - x, y))).toBe(true);
      expect(x >= 0 && x < 5 && y >= 0 && y < 5).toBe(true);
    }
  });

  it('use a hue in steps of ten degrees', () => {
    expect(avatarHue('anyone') % 10).toBe(0);
    expect(avatarHue('anyone')).toBeLessThan(360);
  });
});

describe('ranks', () => {
  it.each([
    [0, 'Newcomer', 1],
    [24, 'Newcomer', 1],
    [25, 'Regular', 2],
    [100, 'Member', 3],
    [500, 'Senior Member', 4],
    [2000, 'Forum Veteran', 5],
    [14_836, 'Part of the Furniture', 6],
  ])('%i posts make a %s with %i pips', (posts, title, pips) => {
    expect(rankFor(posts)).toEqual({ title, pips });
  });

  it('render the title and one pip each, hidden from screen readers', () => {
    const markup = htmlToString(rankBadge(600));
    expect(markup).toContain('Senior Member');
    expect(markup.match(/class="pip"/g)).toHaveLength(4);
    expect(markup).toContain('aria-hidden="true"');
  });
});

describe('status icons', () => {
  const now = 1_800_000_000;
  const thread = { is_locked: 0, is_sticky: 0, reply_count: 1 };

  it('count posts after the last visit as new for members, and the last day for guests', () => {
    expect(newSince({ last_visit_at: now - 500 }, now)).toBe(now - 500);
    expect(newSince(null, now)).toBe(now - 86_400);
    expect(isUnread(now - 100, now - 500)).toBe(true);
    expect(isUnread(now - 100, now - 500, now - 50)).toBe(false);
    expect(isUnread(now - 100, now - 500, now - 200)).toBe(true);
    expect(isUnread(now - 900, now - 500)).toBe(false);
    expect(isUnread(null, now - 500)).toBe(false);
  });

  it('light a board with new posts', () => {
    expect(boardState(false, true)).toBe('active');
    expect(boardState(false, false)).toBe('quiet');
    expect(boardState(true, false)).toBe('archive');
  });

  it('put locked before pinned before unread before hot', () => {
    expect(threadState({ ...thread, is_locked: 1, is_sticky: 1 }, true)).toBe('locked');
    expect(threadState({ ...thread, is_sticky: 1 }, true)).toBe('sticky');
    expect(threadState({ ...thread, reply_count: HOT_REPLIES }, true)).toBe('active');
    expect(threadState({ ...thread, reply_count: HOT_REPLIES }, false)).toBe('hot');
    expect(threadState(thread, false)).toBe('quiet');
  });
});

describe('cachedBy', () => {
  it('recomputes only when the key changes', () => {
    let key = 'a';
    let runs = 0;
    const get = cachedBy(
      () => key,
      () => ++runs,
    );
    expect([get(), get()]).toEqual([1, 1]);
    key = 'b';
    expect(get()).toBe(2);
  });
});

describe('the period look', () => {
  it('shows the UK time in the footer', () => {
    expect(clock(Date.UTC(2026, 6, 1, 12, 5) / 1000)).toBe('13:05');
  });

  it('serves avatars as cached SVG', async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get('/avatar/Old%20Timer')
      .buffer(true)
      .parse((r, done) => {
        let text = '';
        r.on('data', (c: Buffer) => {
          text += c.toString();
        });
        r.on('end', () => done(null, text));
      });
    expect(res.status).toBe(200);
    expect(res.type).toBe('image/svg+xml');
    expect(res.headers['cache-control']).toContain('max-age=86400');
    expect(res.body).toBe(avatarSvg('Old Timer'));
  });

  it('counts posts per board, names the last poster and updates the index after a reply', async () => {
    const { db, app } = makeApp();
    await addUser(db, 'alice');
    await addUser(db, 'bob');
    const alice = findUserByName(db, 'alice');
    const bob = findUserByName(db, 'bob');
    if (!alice || !bob) throw new Error('no users');
    const threadId = createThread(db, { forumId: 1, title: 'Overclocking tips', body: 'Go', user: alice });
    const before = await request(app).get('/');
    expect(before.text).toContain('Overclocking tips');
    expect(before.text).toContain('by alice');

    addReply(db, { threadId, body: 'Careful', user: bob });
    const board = listForumSummaries(db).find((f) => f.id === 1);
    expect(board).toMatchObject({
      thread_count: 1,
      post_count: 2,
      last_thread_id: threadId,
      last_post_author: 'bob',
    });
    expect((await request(app).get('/')).text).toContain('by bob');
    expect(siteTotals(db)).toMatchObject({ members: 2, newest_member: 'bob', original_members: 0 });
  });

  it('offers guests a quick login in the header and members a welcome', async () => {
    const { db, app } = makeApp();
    await addUser(db, 'alice');
    const res = await request(app).get('/');
    expect(res.text).toContain('class="quick-login"');
    expect(res.text).toContain('Welcome to our newest member');
  });
});

describe('thread titles from page titles', () => {
  it.each([
    ['FSP350-60PN problems - HEXUS.community discussion forums', 'FSP350-60PN problems'],
    ['HEXUS.community - Which PSU?', 'Which PSU?'],
    ['X1900 - any good?', 'X1900 - any good?'],
  ])('%s becomes %s', (input, expected) => {
    expect(stripSiteName(input)).toBe(expected);
  });
});
