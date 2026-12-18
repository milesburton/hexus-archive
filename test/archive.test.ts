import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  bestSnapshots,
  cdxPageCountUrl,
  cdxPageUrl,
  fileNameFor,
  pageKey,
  parseCdx,
  rawUrl,
  type Snapshot,
} from '../src/archive/cdx.ts';
import {
  backoffFor,
  backoffMs,
  createPacer,
  type Fetched,
  isRetryable,
  politeGet,
} from '../src/archive/http.ts';
import { importPage, snapshotTime } from '../src/archive/importer.ts';
import {
  decodePage,
  londonToUnix,
  messageToText,
  type ParsedThread,
  parseThreadPage,
  parseVbDate,
} from '../src/archive/parse.ts';
import { openDb } from '../src/db.ts';
import { findThread, listForumSummaries, listPosts } from '../src/repo.ts';

const fixture = (name: string): Buffer => readFileSync(path.join(import.meta.dirname, 'fixtures', name));
const iso = (unix: number | null): string | null =>
  unix === null ? null : new Date(unix * 1000).toISOString();

describe('CDX index', () => {
  it('builds paged index URLs', () => {
    expect(cdxPageCountUrl('forums.hexus.net/showthread.php')).toContain('showNumPages=true');
    expect(cdxPageUrl('forums.hexus.net/showthread.php', 7)).toMatch(/filter=statuscode:200.*page=7$/);
  });

  it('parses index lines and ignores junk such as error pages', () => {
    const text = [
      '20050827122943 http://forums.hexus.net:80/showthread.php?t=1 200 29747',
      '<html><title>Temporarily Offline</title>',
      '2005 short line',
      '',
    ].join('\n');
    expect(parseCdx(text)).toEqual([
      {
        timestamp: '20050827122943',
        original: 'http://forums.hexus.net:80/showthread.php?t=1',
        status: '200',
        length: 29747,
      },
    ]);
  });

  it.each([
    ['http://forums.hexus.net:80/showthread.php?t=34128&amp;page=2&amp;pp=15', 't:34128:2:15'],
    ['http://forums.hexus.net/showthread.php?s=abc&t=34128', 't:34128:1:'],
    ['http://forums.hexus.net/showthread.php?threadid=5', 't:5:1:'],
    ['http://forums.hexus.net/showthread.php?p=353564', 'p:353564'],
    ['http://forums.hexus.net/archive/index.php/t-34128-p-2.html', 'lite:34128:2'],
    ['http://forums.hexus.net/showthread.php?t=1&page=last', null],
    ['http://forums.hexus.net/forumdisplay.php?f=5', null],
  ])('keys %s as %s', (url, key) => {
    expect(pageKey(url)).toBe(key);
  });

  it('prefers public-era copies, then the largest copy, of each page', () => {
    const rows: Snapshot[] = [
      {
        timestamp: '20080101000000',
        original: 'http://forums.hexus.net/showthread.php?t=1',
        status: '200',
        length: 90000,
      },
      {
        timestamp: '20050101000000',
        original: 'http://forums.hexus.net/showthread.php?s=x&t=1',
        status: '200',
        length: 20000,
      },
      {
        timestamp: '20060101000000',
        original: 'http://forums.hexus.net/showthread.php?t=1',
        status: '200',
        length: 25000,
      },
      {
        timestamp: '20060101000000',
        original: 'http://forums.hexus.net/showthread.php?t=2',
        status: '404',
        length: 1,
      },
      {
        timestamp: '20060101000000',
        original: 'http://forums.hexus.net/index.php',
        status: '200',
        length: 1,
      },
    ];
    const best = bestSnapshots(rows);
    expect([...best.keys()]).toEqual(['t:1:1:']);
    expect(best.get('t:1:1:')?.timestamp).toBe('20060101000000');
  });

  it('makes raw Wayback URLs and safe file names', () => {
    const s: Snapshot = {
      timestamp: '20050101000000',
      original: 'http://x/showthread.php?t=1&amp;page=2',
      status: '200',
      length: 1,
    };
    expect(rawUrl(s)).toBe(
      'https://web.archive.org/web/20050101000000id_/http://x/showthread.php?t=1&page=2',
    );
    expect(fileNameFor('t:1:2:')).toBe('t_1_2_.html.gz');
  });
});

describe('polite fetching', () => {
  it('retries rate limits and outages with growing waits, then gives up', async () => {
    const statuses = [429, 503, 200];
    const waits: number[] = [];
    const get = async (): Promise<Fetched> => ({ status: statuses.shift() ?? 0, body: Buffer.from('ok') });
    const retries: number[] = [];
    const res = await politeGet('u', {
      get,
      wait: async (ms) => void waits.push(ms),
      onRetry: (status) => void retries.push(status),
    });
    expect(res.status).toBe(200);
    expect(waits).toEqual([60_000, 30_000]);
    expect(retries).toEqual([429, 503]);
  });

  it('does not retry missing pages and stops after the last attempt', async () => {
    const calls: number[] = [];
    const get = async (): Promise<Fetched> => {
      calls.push(1);
      return { status: 404, body: Buffer.alloc(0) };
    };
    expect((await politeGet('u', { get, wait: async () => {} })).status).toBe(404);
    const always503 = async (): Promise<Fetched> => ({ status: 503, body: Buffer.alloc(0) });
    expect((await politeGet('u', { get: always503, wait: async () => {}, attempts: 2 })).status).toBe(503);
    expect(calls).toHaveLength(1);
  });

  it('classifies statuses and caps the back-off', () => {
    expect([0, 429, 500, 503, 200, 404].map(isRetryable)).toEqual([true, true, true, true, false, false]);
    expect(backoffMs(10)).toBe(15 * 60_000);
    expect([backoffFor(429, 0), backoffFor(503, 0), backoffFor(0, 2), backoffFor(504, 10)]).toEqual([
      60_000,
      15_000,
      60_000,
      15 * 60_000,
    ]);
  });

  it('spaces requests across workers and holds them all after a rate limit', async () => {
    let t = 1_000;
    const waited: number[] = [];
    const pacer = createPacer(
      4_500,
      () => t,
      async (ms) => {
        waited.push(ms);
      },
    );
    await Promise.all([pacer.next(), pacer.next(), pacer.next()]);
    expect(waited).toEqual([4_500, 9_000]);
    t = 20_000;
    await pacer.next();
    expect(waited).toHaveLength(2);
    pacer.holdFor(60_000);
    await pacer.next();
    expect(waited.at(-1)).toBe(60_000);
  });
});

describe('dates', () => {
  it('reads UK forum times in GMT and BST', () => {
    expect(iso(parseVbDate('19-12-2004, 08:44 PM', ''))).toBe('2004-12-19T20:44:00.000Z');
    expect(iso(parseVbDate('01-07-2005, 12:30 AM', ''))).toBe('2005-06-30T23:30:00.000Z');
    expect(iso(parseVbDate('01-07-2005, 13:30', ''))).toBe('2005-07-01T12:30:00.000Z');
    expect(londonToUnix(2005, 1, 1, 0, 0)).toBe(Date.UTC(2005, 0, 1) / 1000);
  });

  it('resolves Today and Yesterday against when the copy was saved', () => {
    expect(iso(parseVbDate('Today, 10:15 AM', '20050827122943'))).toBe('2005-08-27T09:15:00.000Z');
    expect(iso(parseVbDate('Yesterday, 11:05 PM', '20050101000000'))).toBe('2004-12-31T23:05:00.000Z');
    expect(parseVbDate('Today, 10:15 AM', 'bad')).toBeNull();
    expect(parseVbDate('sometime', '20050101000000')).toBeNull();
  });
});

describe('message text', () => {
  it('keeps line breaks, link targets and smilies, and quotes quotes', () => {
    const text = messageToText(
      'Hi<br />see <a href="http://a.example/">this</a> <img src="/smilies/x.gif" alt=":)" /><br /><div><div class="smallfont">Quote:</div><table><tr><td><div>Originally Posted by <strong>Bob</strong></div><div style="font-style:italic">yes<br />no</div></td></tr></table></div>end',
    );
    expect(text).toBe('Hi\nsee this (http://a.example/) :)\n\n> Bob wrote:\n> yes\n> no\n\nend');
  });

  it('does not repeat links whose text is the address', () => {
    expect(messageToText('<a href="http://a.example/">http://a.example/</a>')).toBe('http://a.example/');
  });
});

describe('thread pages', () => {
  const page = parseThreadPage(decodePage(fixture('vb3-thread.html')), '20050101000000') as ParsedThread;

  it('reads the thread, board and paging', () => {
    expect(page).toMatchObject({
      kind: 'thread',
      threadId: 999,
      title: 'Test thread about "fast" cards',
      forum: { legacyId: 5, name: 'HEXUS.technical', category: 'HEXUS.core' },
      page: 2,
      pages: 3,
    });
  });

  it('reads each post’s author, date and text', () => {
    const [first, second] = page.posts;
    expect(first).toMatchObject({ legacyId: 1001, author: 'Test Author', authorLegacyId: 42 });
    expect(iso(first?.postedAt ?? null)).toBe('2004-12-19T20:44:00.000Z');
    expect(first?.body).toBe(
      'My heading\n\nFirst line\nsecond line with a link (http://example.com/x) and :D\n\n> Someone Else wrote:\n> quoted words\n> more quoted\n\nafter the quote & an apostrophe: it’s',
    );
    expect(second).toMatchObject({ legacyId: 1002, author: 'A Guest', authorLegacyId: null });
    expect(iso(second?.postedAt ?? null)).toBe('2004-12-31T23:05:00.000Z');
    expect(second?.body).toBe('Code below\n\nCode:\nint main() {\n  return 0;\n}\n\n[image]');
  });

  it('recognises log-in walls and pages without posts', () => {
    expect(parseThreadPage(decodePage(fixture('vb3-login.html')), '20080101000000')).toEqual({
      kind: 'skip',
      reason: 'login',
    });
    expect(parseThreadPage('<html><body>nothing</body></html>', '')).toEqual({
      kind: 'skip',
      reason: 'no-posts',
    });
    expect(parseThreadPage('<a name="post1">x</a>', '')).toEqual({ kind: 'skip', reason: 'no-thread-id' });
  });

  it('decodes declared and undeclared character sets', () => {
    expect(decodePage(Buffer.from([0x93, 0x68, 0x69, 0x94]))).toBe('“hi”');
    expect(decodePage(Buffer.from('<meta charset="utf-8">é', 'utf8'))).toContain('é');
    expect(decodePage(Buffer.from('<meta charset="no-such-charset">\x93', 'latin1'))).toContain('“');
  });
});

describe('importing', () => {
  const page = parseThreadPage(decodePage(fixture('vb3-thread.html')), '20050101000000') as ParsedThread;

  it('creates a read-only archive board, thread and posts', () => {
    const db = openDb(':memory:');
    const { threadId, added } = importPage(db, page, 'http://source', snapshotTime('20050101000000'));
    expect(added).toBe(2);
    const board = listForumSummaries(db).find((f) => f.legacy_id === 5);
    expect(board).toMatchObject({
      name: 'HEXUS.technical',
      is_archive: 1,
      category: 'Hexus.net archive: HEXUS.core',
    });
    expect(findThread(db, threadId)).toMatchObject({
      is_archived: 1,
      legacy_id: 999,
      author: 'Test Author',
      reply_count: 1,
      created_at: page.posts[0]?.postedAt,
    });
    expect(listPosts(db, threadId, 1).items.map((p) => [p.author, p.is_archived, p.user_id])).toEqual([
      ['Test Author', 1, null],
      ['A Guest', 1, null],
    ]);
  });

  it('is safe to run again and keeps moderator deletions', () => {
    const db = openDb(':memory:');
    const { threadId } = importPage(db, page, 'http://source', 0);
    db.prepare('UPDATE posts SET deleted_at = 1 WHERE legacy_id = 1002').run();
    expect(importPage(db, page, 'http://source', 0).added).toBe(0);
    expect(listPosts(db, threadId, 1).total).toBe(1);
  });

  it('files threads without a board under Unsorted and uses the first page title', () => {
    const db = openDb(':memory:');
    const later = { ...page, forum: null, page: 2, title: 'Later title' };
    const { threadId } = importPage(db, later, 'http://two', 0);
    importPage(db, { ...page, page: 1, title: 'Real title', posts: [] }, 'http://one', 0);
    expect(findThread(db, threadId)).toMatchObject({ title: 'Real title', source_url: 'http://one' });
    expect(listForumSummaries(db).find((f) => f.legacy_id === 0)?.name).toBe('Unsorted threads');
  });

  it('imports a page whose posts are all empty without losing the thread starter', () => {
    const db = openDb(':memory:');
    const blank = { ...page, posts: page.posts.map((p) => ({ ...p, body: '' })) };
    const { threadId, added } = importPage(db, blank, 'http://source', 1234);
    expect(added).toBe(0);
    expect(findThread(db, threadId)).toMatchObject({ reply_count: 0, created_at: page.posts[0]?.postedAt });
    expect(findThread(db, threadId)?.author).toBeTruthy();
    importPage(db, page, 'http://source', 1234);
    expect(findThread(db, threadId)).toMatchObject({ author: 'Test Author', reply_count: 1 });
  });

  it('converts Wayback timestamps', () => {
    expect(snapshotTime('20050827122943')).toBe(Date.UTC(2005, 7, 27, 12, 29, 43) / 1000);
  });
});
