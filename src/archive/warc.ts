import { gunzipSync } from 'node:zlib';
import { pageKey } from './cdx.ts';
import { isStaticBoardUrl } from './static-site.ts';

/**
 * Reads WARC files (the format ArchiveBot and Common Crawl write) as a stream, one record at a time,
 * so a 5 GB file never has to fit in memory or on disk. See the "WARC files" section of the
 * archive-import guide.
 */

export type WarcHeaders = ReadonlyMap<string, string>;
export type WarcRecord = { readonly headers: WarcHeaders; readonly block: Buffer };

const HEADER_END = Buffer.from('\r\n\r\n');
const MAX_HEADER_BYTES = 1 << 20;
/** Thread pages are well under 1 MB; anything bigger is a video or an archive, so it is skipped. */
export const MAX_PAGE_BYTES = 16 << 20;

export class WarcFormatError extends Error {}

/** Lower-cased header names, so lookups do not depend on the writer's capitalisation. */
export const parseWarcHeaders = (text: string): WarcHeaders | null => {
  const [version, ...lines] = text.split('\r\n');
  if (!version?.startsWith('WARC/')) return null;
  const headers = new Map<string, string>();
  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon > 0) headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return headers;
};

/**
 * Yields the records `want` accepts, skipping the bytes of the rest. `input` is the decompressed
 * stream; chunks can split anywhere.
 */
export async function* warcRecords(
  input: AsyncIterable<Buffer>,
  want: (headers: WarcHeaders) => boolean,
  maxBlock = MAX_PAGE_BYTES,
): AsyncGenerator<WarcRecord> {
  const source = input[Symbol.asyncIterator]();
  let buf: Buffer = Buffer.alloc(0);

  const pull = async (): Promise<boolean> => {
    const next = await source.next();
    if (next.done) return false;
    const chunk = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value);
    buf = buf.length === 0 ? chunk : Buffer.concat([buf, chunk]);
    return true;
  };

  /** Takes (or with keep=false, drops) exactly n bytes. */
  const take = async (n: number, keep: boolean): Promise<Buffer> => {
    const parts: Buffer[] = [];
    let left = n;
    while (left > 0) {
      if (buf.length === 0 && !(await pull())) throw new WarcFormatError('file ends inside a record');
      const size = Math.min(left, buf.length);
      if (keep) parts.push(buf.subarray(0, size));
      buf = buf.subarray(size);
      left -= size;
    }
    return keep ? Buffer.concat(parts) : Buffer.alloc(0);
  };

  for (;;) {
    // Records are separated by a blank line; tolerate extra ones.
    for (;;) {
      let skip = 0;
      while (skip < buf.length && (buf[skip] === 0x0d || buf[skip] === 0x0a)) skip += 1;
      buf = buf.subarray(skip);
      if (buf.length > 0) break;
      if (!(await pull())) return;
    }
    let end = buf.indexOf(HEADER_END);
    while (end < 0) {
      if (buf.length > MAX_HEADER_BYTES) throw new WarcFormatError('record header too long');
      if (!(await pull())) throw new WarcFormatError('file ends inside a record header');
      end = buf.indexOf(HEADER_END);
    }
    const headers = parseWarcHeaders(buf.subarray(0, end).toString('latin1'));
    if (!headers) throw new WarcFormatError('not a WARC record');
    const length = Number(headers.get('content-length'));
    if (!Number.isSafeInteger(length) || length < 0) throw new WarcFormatError('bad Content-Length');
    buf = buf.subarray(end + HEADER_END.length);
    if (want(headers) && length <= maxBlock) yield { headers, block: await take(length, true) };
    else await take(length, false);
  }
}

const dechunk = (body: Buffer): Buffer => {
  const parts: Buffer[] = [];
  let i = 0;
  while (i < body.length) {
    const eol = body.indexOf('\r\n', i);
    if (eol < 0) break;
    const size = Number.parseInt(body.subarray(i, eol).toString('latin1').split(';')[0] ?? '', 16);
    if (!Number.isFinite(size) || size <= 0) break;
    parts.push(body.subarray(eol + 2, eol + 2 + size));
    i = eol + 2 + size + 2;
  }
  return Buffer.concat(parts);
};

/** The status and decoded body of an HTTP response as a WARC response record holds it. */
export const httpResponse = (block: Buffer): { status: number; body: Buffer } | null => {
  const end = block.indexOf(HEADER_END);
  if (end < 0) return null;
  const head = block.subarray(0, end).toString('latin1');
  const status = Number(head.match(/^HTTP\/[\d.]+\s+(\d{3})/)?.[1] ?? Number.NaN);
  let body: Buffer = block.subarray(end + HEADER_END.length);
  if (/^transfer-encoding:\s*chunked/im.test(head)) body = dechunk(body);
  if (/^content-encoding:\s*(x-)?gzip/im.test(head) && body[0] === 0x1f && body[1] === 0x8b) {
    try {
      body = gunzipSync(body);
    } catch {
      return null;
    }
  }
  return { status, body };
};

/** "2021-11-02T19:27:10Z" -> "20211102192710", the 14-digit form the importer uses. */
export const warcTimestamp = (date: string): string =>
  date
    .replace(/[^0-9]/g, '')
    .slice(0, 14)
    .padEnd(14, '0');

/** Response records for old-forum thread pages the parsers understand. */
export const isWantedRecord = (headers: WarcHeaders): boolean => {
  if (headers.get('warc-type') !== 'response') return false;
  const url = (headers.get('warc-target-uri') ?? '').replace(/^<|>$/g, '');
  return /^https?:\/\/forums\.hexus\.net[:/]/i.test(url) && pageKey(url) !== null && !isStaticBoardUrl(url);
};

export type WarcPage = {
  readonly key: string;
  readonly url: string;
  readonly timestamp: string;
  readonly body: Buffer;
};

/**
 * The thread pages in a stream of records, keeping a copy only when it is larger than the one already
 * held for that page (`held`: key -> body length). Hexus's own refusal pages are not 200s, so
 * they are dropped here.
 */
export async function* warcPages(
  records: AsyncIterable<WarcRecord>,
  held: ReadonlyMap<string, number>,
): AsyncGenerator<WarcPage> {
  for await (const { headers, block } of records) {
    const url = (headers.get('warc-target-uri') ?? '').replace(/^<|>$/g, '');
    const key = pageKey(url);
    const response = httpResponse(block);
    if (key === null || !response || response.status !== 200 || response.body.length === 0) continue;
    if ((held.get(key) ?? 0) >= response.body.length) continue;
    yield { key, url, timestamp: warcTimestamp(headers.get('warc-date') ?? ''), body: response.body };
  }
}
