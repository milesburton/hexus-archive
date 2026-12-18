import { gunzipSync } from 'node:zlib';
import { pageKey } from './cdx.ts';

/**
 * Common Crawl: monthly-ish public crawls since 2008, each with a URL index. A record is read with
 * a byte-range request into one gzip member of a WARC file on data.commoncrawl.org.
 */

export const CC_INDEX = 'https://index.commoncrawl.org';
export const CC_DATA = 'https://data.commoncrawl.org';
export const CC_QUERY = 'forums.hexus.net/*';

export type CcRecord = {
  readonly crawl: string;
  readonly url: string;
  readonly timestamp: string;
  readonly status: string;
  readonly filename: string;
  readonly offset: number;
  readonly length: number;
};

export const ccPageCountUrl = (crawl: string): string =>
  `${CC_INDEX}/${crawl}-index?url=${encodeURIComponent(CC_QUERY)}&output=json&showNumPages=true`;

export const ccPageUrl = (crawl: string, page: number): string =>
  `${CC_INDEX}/${crawl}-index?url=${encodeURIComponent(CC_QUERY)}&output=json&filter=status:200&page=${page}`;

/** Parses index lines, keeping thread pages only. */
export const parseCcIndex = (crawl: string, text: string): readonly CcRecord[] =>
  text
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .flatMap((line) => {
      try {
        const r = JSON.parse(line) as Record<string, string>;
        if (r.status !== '200' || !r.url || !r.filename || pageKey(r.url) === null) return [];
        return [
          {
            crawl,
            url: r.url,
            timestamp: r.timestamp ?? '',
            status: r.status,
            filename: r.filename,
            offset: Number(r.offset),
            length: Number(r.length),
          },
        ];
      } catch {
        return [];
      }
    });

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

/** Extracts the HTTP response body from one gzipped WARC response record. */
export const warcBody = (record: Buffer): Buffer | null => {
  const warc = gunzipSync(record);
  const headersEnd = warc.indexOf('\r\n\r\n');
  const httpEnd = headersEnd < 0 ? -1 : warc.indexOf('\r\n\r\n', headersEnd + 4);
  if (httpEnd < 0) return null;
  const httpHeaders = warc.subarray(headersEnd + 4, httpEnd).toString('latin1');
  let body: Buffer = warc.subarray(httpEnd + 4);
  if (/^transfer-encoding:\s*chunked/im.test(httpHeaders)) body = dechunk(body);
  if (/^content-encoding:\s*(x-)?gzip/im.test(httpHeaders) && body[0] === 0x1f && body[1] === 0x8b) {
    try {
      body = gunzipSync(body);
    } catch {
      return null;
    }
  }
  return body;
};

/** Keeps the largest copy of each page, preferring printable pages' 16 posts over nothing. */
export const bestCcRecords = (rows: readonly CcRecord[]): ReadonlyMap<string, CcRecord> => {
  const best = new Map<string, CcRecord>();
  for (const row of rows) {
    const key = pageKey(row.url);
    if (key === null) continue;
    const current = best.get(key);
    if (!current || row.length > current.length) best.set(key, row);
  }
  return best;
};
