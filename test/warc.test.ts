import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createGunzip, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { printedThreadIds } from '../src/archive/queue.ts';
import { savedPages } from '../src/archive/sources.ts';
import {
  httpResponse,
  isWantedRecord,
  parseWarcHeaders,
  WarcFormatError,
  type WarcRecord,
  warcPages,
  warcRecords,
  warcTimestamp,
} from '../src/archive/warc.ts';

const PRINT_URL = 'https://forums.hexus.net/graphics-cards/200001-best-budget-graphics-card-print.html';
const THREAD_URL = 'http://forums.hexus.net/graphics-cards/200001-best-budget-graphics-card-2.html';

const ok = (html: string): string => `HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n${html}`;

const record = (type: string, uri: string, block: string, date = '2021-11-02T19:27:10Z'): Buffer => {
  const body = Buffer.from(block);
  return Buffer.concat([
    Buffer.from(
      `WARC/1.0\r\nWARC-Type: ${type}\r\nWARC-Target-URI: ${uri}\r\nWARC-Date: ${date}\r\n` +
        `Content-Length: ${body.length}\r\n\r\n`,
    ),
    body,
    Buffer.from('\r\n\r\n'),
  ]);
};

/** Feeds bytes in chunks of `size`, so records split at awkward places. */
const chunks = (data: Buffer, size: number): Readable =>
  Readable.from(
    Array.from({ length: Math.ceil(data.length / size) }, (_, i) => data.subarray(i * size, (i + 1) * size)),
  );

const collect = async <T>(items: AsyncIterable<T>): Promise<T[]> => {
  const out: T[] = [];
  for await (const item of items) out.push(item);
  return out;
};

const sample = Buffer.concat([
  Buffer.from('WARC/1.0\r\nWARC-Type: warcinfo\r\nContent-Length: 5\r\n\r\nhello\r\n\r\n'),
  record('request', PRINT_URL, 'GET / HTTP/1.1\r\n\r\n'),
  record('response', PRINT_URL, ok('<p>print</p>')),
  record('response', 'https://forums.hexus.net/images/logo.png', ok('PNG')),
  record('response', 'https://example.com/1-x.html', ok('other site')),
  record('response', 'https://forums.hexus.net/hexus-news/5-big-news.html', ok('static board')),
  record('response', `<${THREAD_URL}>`, ok('<p>page 2</p>')),
]);

describe('reading WARC files', () => {
  it('reads headers case-insensitively and refuses non-WARC text', () => {
    const h = parseWarcHeaders('WARC/1.1\r\nWARC-Type: response\r\ncontent-length: 7');
    expect(h?.get('warc-type')).toBe('response');
    expect(h?.get('content-length')).toBe('7');
    expect(parseWarcHeaders('HTTP/1.1 200 OK')).toBeNull();
  });

  it.each([1, 7, 4096])('yields only forum thread pages, however the bytes are split (%i)', async (size) => {
    const found = await collect(warcRecords(chunks(sample, size), isWantedRecord));
    expect(found.map((r) => r.headers.get('warc-target-uri'))).toEqual([PRINT_URL, `<${THREAD_URL}>`]);
    expect(httpResponse(found[0]?.block ?? Buffer.alloc(0))?.body.toString()).toBe('<p>print</p>');
  });

  it('reads gzip files with one member per record', async () => {
    const members = Buffer.concat([
      gzipSync(record('response', PRINT_URL, ok('a'))),
      gzipSync(record('response', THREAD_URL, ok('b'))),
    ]);
    const found = await collect(warcRecords(chunks(members, 100).pipe(createGunzip()), isWantedRecord));
    expect(found).toHaveLength(2);
  });

  it('skips blocks over the size limit without keeping them', async () => {
    const found = await collect(warcRecords(chunks(sample, 64), () => true, 10));
    expect(found.map((r) => r.headers.get('warc-type'))).toEqual(['warcinfo']);
  });

  it('reports a file cut off part-way through', async () => {
    const cut = sample.subarray(0, sample.length - 20);
    await expect(collect(warcRecords(chunks(cut, 50), () => true))).rejects.toThrow(WarcFormatError);
    await expect(collect(warcRecords(chunks(Buffer.from('garbage\r\n\r\n'), 4), () => true))).rejects.toThrow(
      'not a WARC record',
    );
  });

  it('decodes the HTTP response: status, chunks and gzip', () => {
    expect(httpResponse(Buffer.from('HTTP/1.0 403 Forbidden\r\n\r\nno'))).toMatchObject({ status: 403 });
    const gz = gzipSync('<p>zipped</p>');
    const block = Buffer.concat([
      Buffer.from(
        `HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nTransfer-Encoding: chunked\r\n\r\n${gz.length.toString(16)}\r\n`,
      ),
      gz,
      Buffer.from('\r\n0\r\n\r\n'),
    ]);
    expect(httpResponse(block)?.body.toString()).toBe('<p>zipped</p>');
    expect(httpResponse(Buffer.from('no header end'))).toBeNull();
  });

  it('keeps only 200 pages larger than the copy already held, with capture times', async () => {
    const records = async function* (): AsyncGenerator<WarcRecord> {
      yield* warcRecords(
        chunks(
          Buffer.concat([
            record('response', PRINT_URL, ok('<p>bigger copy</p>')),
            record('response', THREAD_URL, ok('<p>x</p>')),
            record('response', THREAD_URL.replace('-2.', '-3.'), 'HTTP/1.1 403 Forbidden\r\n\r\nrefused'),
          ]),
          32,
        ),
        isWantedRecord,
      );
    };
    const held = new Map([
      ['v4:200001:best-budget-graphics-card-print', 5],
      ['v4:200001:best-budget-graphics-card-2', 100],
    ]);
    const pages = await collect(warcPages(records(), held));
    expect(pages.map((p) => [p.key, p.timestamp, p.body.toString()])).toEqual([
      ['v4:200001:best-budget-graphics-card-print', '20211102192710', '<p>bigger copy</p>'],
    ]);
    expect(warcTimestamp('2025-02-23T22:48:05.123Z')).toBe('20250223224805');
  });

  it('feeds the importer the latest copy of each page and counts printable pages as held', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'hexus-warc-'));
    mkdirSync(path.join(root, 'warc', 'raw'), { recursive: true });
    const entry = (file: string, timestamp: string) =>
      `${JSON.stringify({ key: 'v4:200001:best-budget-graphics-card-print', url: PRINT_URL, timestamp, file, length: 1 })}\n`;
    writeFileSync(
      path.join(root, 'warc', 'fetched.jsonl'),
      entry('v4_200001_best_budget_graphics_card_print.20211102192710.html.gz', '20211102192710') +
        entry('v4_200001_best_budget_graphics_card_print.20250223224805.html.gz', '20250223224805'),
    );
    const pages = savedPages(root);
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({
      source: 'warc',
      id: 'warc/v4_200001_best_budget_graphics_card_print.20250223224805.html.gz',
      sourceUrl: `https://web.archive.org/web/20250223224805/${PRINT_URL}`,
    });
    expect([...printedThreadIds(pages.map((p) => p.id))]).toEqual([200001]);
  });
});
