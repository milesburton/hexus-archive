import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { boardPrefix, boardSlugs, pageKey, vb4PageKey } from '../src/archive/cdx.ts';
import {
  bestCcRecords,
  type CcRecord,
  ccPageUrl,
  clusterUrl,
  findBlocks,
  indexFileUrl,
  parseCcIndex,
  parseClusterLine,
  recordsInBlocks,
  SURT_PREFIX,
  warcBody,
} from '../src/archive/commoncrawl.ts';
import { curlArgs, USER_AGENT } from '../src/archive/http.ts';
import { backfillFingerprints, importPage, nameFromSlug, postFingerprint } from '../src/archive/importer.ts';
import { isLitePage, parseLitePage } from '../src/archive/lite.ts';
import type { ParsedThread } from '../src/archive/parse.ts';
import { parseSavedPage, STATIC_TIMESTAMP, savedPages } from '../src/archive/sources.ts';
import {
  boardListingUrl,
  firstPageUrl,
  isStaticBoardUrl,
  listingPageCount,
  staticFileName,
  threadCandidates,
  threadPageUrl,
  threadUrlsInListing,
} from '../src/archive/static-site.ts';
import { boardSlugFromUrl, isVb4Page, parseVb4Page, threadIdFromUrl } from '../src/archive/vb4.ts';
import { openDb } from '../src/db.ts';
import { findThread, listForumSummaries, listPosts } from '../src/repo.ts';

const fixture = (name: string): string =>
  readFileSync(path.join(import.meta.dirname, 'fixtures', name), 'utf8');

const THREAD_URL = 'https://forums.hexus.net/graphics-cards/200001-best-budget-graphics-card-2.html';
const PRINT_URL = 'https://forums.hexus.net/graphics-cards/200001-best-budget-graphics-card-print.html';

const thread = (): ParsedThread => {
  const r = parseVb4Page(fixture('vb4-thread.html'), THREAD_URL, '20120320120000');
  if (r.kind !== 'thread') throw new Error('fixture did not parse');
  return r;
};

const printed = (): ParsedThread => {
  const r = parseVb4Page(fixture('vb4-print.html'), PRINT_URL, '20120320120000');
  if (r.kind !== 'thread') throw new Error('fixture did not parse');
  return r;
};

describe('vBulletin 4 pages', () => {
  it('reads thread pages: numbers, authors, dates, quotes and code', () => {
    const t = thread();
    expect(t).toMatchObject({
      threadId: 200001,
      title: 'Best budget graphics card?',
      page: 2,
      pages: 3,
      forum: { legacyId: null, slug: 'graphics-cards', name: 'Graphics Cards', category: 'HARDWARE' },
    });
    const [first, second] = t.posts;
    expect(first).toMatchObject({ legacyId: 3000001, author: 'Old Timer' });
    expect(new Date((first?.postedAt ?? 0) * 1000).toISOString()).toBe('2012-03-14T21:05:00.000Z');
    expect(first?.body).toBe(
      '> Newbie wrote:\n> Should I get a 7850?\n\nYes, the 7850 is great value.\n\nCode:\n  clock: 860\n  memory: 2GB',
    );
    expect(second).toMatchObject({ legacyId: 3000002, author: 'A Guest', body: 'Agreed.' });
    expect(new Date((second?.postedAt ?? 0) * 1000).toISOString()).toBe('2012-03-20T10:15:00.000Z');
  });

  it('reads printable pages the same way, without post numbers', () => {
    const p = printed();
    expect(p).toMatchObject({ threadId: 200001, page: 1, pages: 1, forum: { slug: 'graphics-cards' } });
    expect(p.posts.map((x) => [x.legacyId, x.author])).toEqual([
      [null, 'Old Timer'],
      [null, 'Newbie'],
    ]);
    expect(p.posts[0]?.body).toBe(thread().posts[0]?.body);
  });

  it('recognises vBulletin 4 and skips pages without posts', () => {
    expect(isVb4Page(fixture('vb4-thread.html'))).toBe(true);
    expect(isVb4Page(fixture('vb3-thread.html'))).toBe(false);
    const empty = '<html><body>vBulletin 4<div id="postlist"><ol id="posts"></ol></div></body></html>';
    expect(parseVb4Page(empty, THREAD_URL, '')).toEqual({ kind: 'skip', reason: 'no-posts' });
    expect(parseVb4Page('<html><body>vBulletin 4</body></html>', THREAD_URL, '')).toEqual({
      kind: 'skip',
      reason: 'not-a-thread',
    });
  });

  it('finds thread numbers and board slugs in URLs', () => {
    expect(threadIdFromUrl(THREAD_URL)).toBe(200001);
    expect(threadIdFromUrl('https://forums.hexus.net/showthread.php?t=55')).toBe(55);
    expect(threadIdFromUrl('https://forums.hexus.net/showthread.php/77-Title')).toBe(77);
    expect(threadIdFromUrl('https://forums.hexus.net/')).toBeNull();
    expect(boardSlugFromUrl(THREAD_URL)).toBe('graphics-cards');
    expect(boardSlugFromUrl('https://forums.hexus.net/archive/f-7.html')).toBeNull();
    expect(boardSlugFromUrl('https://forums.hexus.net/x.html')).toBeNull();
  });
});

describe('page keys', () => {
  it('keys vBSEO pages by thread and file name, and leaves out single-post links', () => {
    expect(vb4PageKey(THREAD_URL)).toBe('v4:200001:best-budget-graphics-card-2');
    expect(
      vb4PageKey('http://forums.hexus.net:80/graphics-cards/200001-best-budget-graphics-card-print.html'),
    ).toBe('v4:200001:best-budget-graphics-card-print');
    expect(vb4PageKey('https://forums.hexus.net/graphics-cards/200001-best-post3000001.html')).toBeNull();
    expect(vb4PageKey('https://forums.hexus.net/members/oldtimer.html')).toBeNull();
    expect(pageKey(THREAD_URL)).toBe('v4:200001:best-budget-graphics-card-2');
    expect(pageKey('https://forums.hexus.net/archive/index.php/t-9-p-2.html')).toBe('lite:9:2');
  });
});

describe('Common Crawl', () => {
  const record = (url: string, length: number): CcRecord => ({
    crawl: 'CC-MAIN-2020-50',
    url,
    timestamp: '20201125000000',
    status: '200',
    filename: 'crawl-data/x.warc.gz',
    offset: 10,
    length,
  });

  it('parses index lines, keeping successful thread pages', () => {
    const lines = [
      JSON.stringify({
        url: THREAD_URL,
        status: '200',
        filename: 'f',
        offset: '5',
        length: '9',
        timestamp: 't',
      }),
      JSON.stringify({ url: THREAD_URL, status: '301', filename: 'f', offset: '5', length: '9' }),
      JSON.stringify({ url: 'https://forums.hexus.net/members/x.html', status: '200', filename: 'f' }),
      '{not json',
      'garbage',
    ].join('\n');
    expect(parseCcIndex('C', lines)).toEqual([
      { crawl: 'C', url: THREAD_URL, timestamp: 't', status: '200', filename: 'f', offset: 5, length: 9 },
    ]);
    expect(ccPageUrl('C', 3)).toBe(
      'https://index.commoncrawl.org/C-index?url=forums.hexus.net%2F*&output=json&filter=status:200&page=3',
    );
  });

  it('keeps the largest copy of each page', () => {
    const best = bestCcRecords([record(THREAD_URL, 5), record(THREAD_URL, 9), record(PRINT_URL, 1)]);
    expect([...best.values()].map((r) => r.length)).toEqual([9, 1]);
  });

  it('extracts the page from a WARC record, chunked or not', () => {
    const warc = (http: string) => gzipSync(Buffer.from(`WARC/1.0\r\nWARC-Type: response\r\n\r\n${http}`));
    expect(warcBody(warc('HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n<p>hi</p>'))?.toString()).toBe(
      '<p>hi</p>',
    );
    expect(
      warcBody(
        warc('HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n4\r\n<p>h\r\n5\r\ni</p>\r\n0\r\n\r\n'),
      )?.toString(),
    ).toBe('<p>hi</p>');
    expect(warcBody(gzipSync(Buffer.from('WARC/1.0 no blank lines')))).toBeNull();
  });

  it('sends an honest user agent and byte ranges', () => {
    expect(curlArgs('u', 'o', { range: { offset: 10, length: 5 } })).toEqual(
      expect.arrayContaining(['-A', USER_AGENT, '-r', '10-14']),
    );
    expect(curlArgs('u', 'o')).not.toContain('-r');
  });
});

describe('the static copy', () => {
  it('builds listing and page URLs and reads listings', () => {
    expect(boardListingUrl(79, 1)).toBe('https://forums.hexus.net/archive/f-79.html');
    expect(boardListingUrl(79, 3)).toBe('https://forums.hexus.net/archive/f-79-p-3.html');
    const listing =
      '<a href="f-79-p-2.html">2</a><a href="f-79-p-145.html">145</a>' +
      '<a href="../hexus-news/1-a.html">a</a><a href="../hexus-news/1-a.html">dup</a>' +
      '<a href="../hexus-news/index.html">board</a><a href="../hexus-news/2-b.html#post9">b</a>';
    expect(listingPageCount(listing, 79)).toBe(145);
    expect(listingPageCount('', 7)).toBe(1);
    expect(threadUrlsInListing(listing)).toEqual(['https://forums.hexus.net/hexus-news/1-a.html']);
    expect(threadPageUrl('https://x/hexus-news/1-a.html', 1)).toBe('https://x/hexus-news/1-a.html');
    expect(threadPageUrl('https://x/hexus-news/1-a.html', 3)).toBe('https://x/hexus-news/1-a-3.html');
    expect(staticFileName('https://forums.hexus.net/hexus-news/1-a.html')).toBe(
      'hexus-news_1-a_html.html.gz',
    );
  });
});

describe('importing from several sources', () => {
  it('stores a post once when it appears on a printable page and a normal page', () => {
    const db = openDb(':memory:');
    const fromPrint = importPage(db, printed(), PRINT_URL, 0);
    expect(fromPrint.added).toBe(2);
    const t = thread();
    // The same first post, now with its real number; the second post is new.
    const fromThread = importPage(db, t, THREAD_URL, 0);
    expect(fromThread.added).toBe(1);
    const posts = listPosts(db, fromPrint.threadId, 1).items;
    expect(posts).toHaveLength(3);
    expect(posts.find((p) => p.author === 'Old Timer')?.legacy_id).toBe(3000001);
    expect(importPage(db, t, THREAD_URL, 0).added).toBe(0);
  });

  it('matches posts whose author was anonymised in the static copy', () => {
    const db = openDb(':memory:');
    importPage(db, thread(), THREAD_URL, 0);
    const anonymous = {
      ...thread(),
      posts: thread().posts.map((p) => ({ ...p, legacyId: null, author: 'deleted' })),
    };
    expect(importPage(db, anonymous, THREAD_URL, 0).added).toBe(0);
  });

  it('creates boards from slugs and names them properly when a page shows the name', () => {
    const db = openDb(':memory:');
    const slugOnly = {
      ...printed(),
      forum: { legacyId: null, slug: 'graphics-cards', name: nameFromSlug('graphics-cards'), category: null },
    };
    const { threadId } = importPage(db, slugOnly, PRINT_URL, 0);
    expect(listForumSummaries(db).find((f) => f.name === 'Graphics Cards')).toBeDefined();
    importPage(db, thread(), THREAD_URL, 0);
    const board = listForumSummaries(db).find((f) => f.name === 'Graphics Cards');
    expect(board?.category).toBe('Hexus.net archive: HARDWARE');
    expect(findThread(db, threadId)?.forum_id).toBe(board?.id);
    expect(nameFromSlug('antec-care-hexus')).toBe('Antec Care Hexus');
  });

  it('treats the same author posting in the same minute of a thread as the same post', () => {
    const db = openDb(':memory:');
    importPage(db, thread(), THREAD_URL, 0);
    const titled = {
      ...thread(),
      posts: thread().posts.map((p) => ({ ...p, legacyId: null, body: `A title\n\n${p.body}` })),
    };
    expect(importPage(db, titled, THREAD_URL, 0).added).toBe(0);
    const anonymous = { ...titled, posts: titled.posts.map((p) => ({ ...p, author: 'deleted' })) };
    // Without a real author to go on, a changed short post is a different post.
    expect(importPage(db, anonymous, THREAD_URL, 0).added).toBe(2);
  });

  it('reuses a board seen earlier under the same name', () => {
    const db = openDb(':memory:');
    const vb3 = {
      ...thread(),
      threadId: 9,
      forum: { legacyId: 18, name: 'Graphics Cards', category: 'HARDWARE' },
    };
    importPage(db, vb3, 'u', 0);
    importPage(db, thread(), THREAD_URL, 0);
    expect(listForumSummaries(db).filter((f) => f.name === 'Graphics Cards')).toHaveLength(1);
  });

  it('fingerprints ignore quotes, case and punctuation, and earlier posts get one', () => {
    expect(postFingerprint(1, 5, '> quoted\nHello, World!')).toBe(postFingerprint(1, 5, 'hello world'));
    // A title or plain-text quote in front does not matter; the end of the post does.
    const long =
      'and that is why the 7850 was the best value graphics card you could buy in the spring of 2012, or so everybody on the forum said at the time';
    expect(postFingerprint(1, 5, `Post title\n\nQuote: earlier words\n${long}`)).toBe(
      postFingerprint(1, 5, long),
    );
    expect(postFingerprint(1, 5, '> only a quote')).not.toBe(postFingerprint(1, 5, '> another quote'));
    expect(postFingerprint(1, 5, 'x')).not.toBe(postFingerprint(2, 5, 'x'));
    const db = openDb(':memory:');
    importPage(db, thread(), THREAD_URL, 0);
    db.prepare('UPDATE posts SET fingerprint = NULL').run();
    expect(backfillFingerprints(db)).toBe(2);
    expect(backfillFingerprints(db)).toBe(0);
  });
});

describe('saved pages', () => {
  it('lists pages from every source and picks the right parser', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'hexus-sources-'));
    for (const dir of ['raw', 'static/raw', 'cc/raw']) mkdirSync(path.join(root, dir), { recursive: true });
    writeFileSync(
      path.join(root, 'fetched.jsonl'),
      `${JSON.stringify({ key: 't:1:1:', timestamp: '20050101000000', original: 'http://forums.hexus.net/showthread.php?t=1', status: 200, file: 'w.html.gz' })}\n` +
        `${JSON.stringify({ key: 't:2:1:', timestamp: '20050101000000', original: 'x', status: 404, file: null })}\n`,
    );
    writeFileSync(
      path.join(root, 'static', 'fetched.jsonl'),
      `${JSON.stringify({ url: THREAD_URL, status: 200, file: 's.html.gz' })}\n`,
    );
    writeFileSync(
      path.join(root, 'cc', 'fetched.jsonl'),
      `${JSON.stringify({ url: PRINT_URL, timestamp: '20201125093000', status: 200, file: 'c.html.gz' })}\n`,
    );
    const pages = savedPages(root);
    expect(pages.map((p) => [p.source, p.id])).toEqual([
      ['wayback', 'wayback/w.html.gz'],
      ['cc', 'cc/c.html.gz'],
      ['static', 'static/s.html.gz'],
    ]);
    expect(pages[0]?.sourceUrl).toBe(
      'https://web.archive.org/web/20050101000000/http://forums.hexus.net/showthread.php?t=1',
    );
    expect(pages[2]?.timestamp).toBe(STATIC_TIMESTAMP);
  });

  it('takes a Common Crawl capture time from the listing when the fetch log lost it', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'hexus-sources-'));
    mkdirSync(path.join(root, 'cc', 'raw'), { recursive: true });
    writeFileSync(
      path.join(root, 'cc', 'fetched.jsonl'),
      `${JSON.stringify({ url: PRINT_URL, timestamp: '', crawl: 'CC-MAIN-2024-51', status: 200, file: 'a.html.gz' })}\n` +
        `${JSON.stringify({ url: THREAD_URL, timestamp: '', crawl: 'CC-MAIN-2024-51', status: 200, file: 'b.html.gz' })}\n`,
    );
    writeFileSync(
      path.join(root, 'cc', 'records.jsonl'),
      `${JSON.stringify({ crawl: 'CC-MAIN-2024-51', url: PRINT_URL, timestamp: '20241205101112' })}\n`,
    );
    const [found, missing] = savedPages(root);
    expect(found).toMatchObject({ timestamp: '20241205101112' });
    expect(found?.sourceUrl).toBe(`https://web.archive.org/web/20241205101112/${PRINT_URL}`);
    expect(missing).toMatchObject({ timestamp: '', sourceUrl: THREAD_URL });
    expect(parseSavedPage(fixture('vb4-print.html'), { url: PRINT_URL, timestamp: '' }).kind).toBe('thread');
    expect(parseSavedPage(fixture('vb3-thread.html'), { url: 'x', timestamp: '20050101000000' }).kind).toBe(
      'thread',
    );
  });
});

describe('finding threads in the indexes', () => {
  it('learns board folders from thread URLs', () => {
    expect(
      boardSlugs([
        THREAD_URL,
        'http://forums.hexus.net:80/Automotive/5-x.html',
        'https://forums.hexus.net/members/x.html',
      ]),
    ).toEqual(['automotive', 'graphics-cards']);
    expect(boardPrefix('automotive')).toBe('forums.hexus.net/automotive/');
  });

  it('turns every URL variant into one starting URL per thread on the static boards', () => {
    const urls = [
      'http://forums.hexus.net:80/hexus-news/5-big-news-print.html',
      'https://forums.hexus.net/hexus-news/5-big-news-post77.html',
      'https://forums.hexus.net/hexus-news/5-big-news.html?s=abc',
      'https://forums.hexus.net/hexus-news/6-other-news-3.html',
      'https://forums.hexus.net/members/x.html',
    ];
    expect([...threadCandidates(urls)]).toEqual([
      [5, 'https://forums.hexus.net/hexus-news/5-big-news.html'],
      [6, 'https://forums.hexus.net/hexus-news/6-other-news-3.html'],
    ]);
    expect(firstPageUrl('https://x/hexus-news/6-other-news-3.html', 3)).toBe(
      'https://x/hexus-news/6-other-news.html',
    );
    expect(firstPageUrl('https://x/hexus-news/6-a.html', 1)).toBe('https://x/hexus-news/6-a.html');
    expect(isStaticBoardUrl('http://forums.hexus.net:80/hexus-reviews/9-x.html')).toBe(true);
    expect(isStaticBoardUrl(THREAD_URL)).toBe(false);
  });
});

describe("Common Crawl's published index", () => {
  // A small sorted cluster.idx and one gzipped index block holding Hexus lines.
  const hexusLine = (url: string) =>
    `${SURT_PREFIX}x 20201125000000 ${JSON.stringify({ url, status: '200', filename: 'w.gz', offset: '1', length: '2', timestamp: '20201125000000' })}`;
  const block = gzipSync(
    Buffer.from(
      [
        'net,hexus)/ 1 {}',
        hexusLine(THREAD_URL),
        hexusLine('https://forums.hexus.net/members/x.html'),
        hexusLine(PRINT_URL),
      ].join('\n'),
    ),
  );
  const keys = [
    'com,a)/',
    'com,b)/',
    'net,a)/',
    'net,hexus)/',
    `${SURT_PREFIX}m`,
    `${SURT_PREFIX}t`,
    'net,hexus,www)/',
    'org,z)/',
  ];
  const cluster = Buffer.from(
    `${keys
      .map(
        (k, i) =>
          `${k} 20201125000000\tcdx-0000${i}.gz\t${i === 3 ? 0 : 999}\t${i === 3 ? block.length : 1}\t${i}`,
      )
      .join('\n')}\n`,
  );
  const files: Record<string, Buffer> = { 'cluster.idx': cluster, 'cdx-00003.gz': block };
  const get = async (url: string, offset: number, length: number) => {
    const data = files[url.split('/').at(-1) ?? ''];
    return data ? data.subarray(offset, offset + length) : null;
  };

  it('finds the blocks that can hold Hexus keys with a ranged binary search', async () => {
    const blocks = await findBlocks(get, clusterUrl('C'), SURT_PREFIX, 16);
    expect(blocks.map((b) => b.file)).toEqual(['cdx-00003.gz', 'cdx-00004.gz', 'cdx-00005.gz']);
    expect(parseClusterLine('bad')).toBeNull();
  });

  it('reads the thread pages out of those blocks', async () => {
    const records = await recordsInBlocks(get, 'C', [
      { file: 'cdx-00003.gz', offset: 0, length: block.length },
      { file: 'missing.gz', offset: 0, length: 1 },
    ]);
    expect(records.map((r) => r.url)).toEqual([THREAD_URL, PRINT_URL]);
    expect(indexFileUrl('C', 'f')).toBe('https://data.commoncrawl.org/cc-index/collections/C/indexes/f');
  });
});

describe('lite archive pages', () => {
  const LITE_URL = 'http://forums.hexus.net:80/archive/index.php/t-500-p-2.html';

  it('reads every post with its board and page', () => {
    const r = parseLitePage(fixture('vb3-lite.html'), LITE_URL, '20060101000000');
    expect(r).toMatchObject({
      kind: 'thread',
      threadId: 500,
      title: 'Old & famous thread',
      page: 2,
      pages: 3,
      forum: { legacyId: 17, name: 'Question Time', category: 'HEXUS.channels' },
    });
    if (r.kind !== 'thread') return;
    expect(r.posts.map((p) => [p.legacyId, p.author, p.body])).toEqual([
      [null, 'Rave', 'First line\nsecond line'],
      [null, 'skins', 'Agreed'],
    ]);
    expect(new Date((r.posts[0]?.postedAt ?? 0) * 1000).toISOString()).toBe('2004-02-27T16:28:00.000Z');
  });

  it('is recognised by URL or markup and skips empty pages', () => {
    expect(isLitePage('', LITE_URL)).toBe(true);
    expect(isLitePage(fixture('vb3-lite.html'), 'x')).toBe(true);
    expect(isLitePage(fixture('vb3-thread.html'), 'x')).toBe(false);
    expect(parseLitePage('<html></html>', LITE_URL, '')).toEqual({ kind: 'skip', reason: 'no-posts' });
    expect(parseLitePage(fixture('vb3-lite.html'), 'x', '').kind).toBe('thread');
    expect(parseLitePage('<div class="post"><div class="posttext">x</div></div>', 'x', '')).toEqual({
      kind: 'skip',
      reason: 'no-thread-id',
    });
    expect(parseSavedPage(fixture('vb3-lite.html'), { url: LITE_URL, timestamp: '' }).kind).toBe('thread');
  });
});
