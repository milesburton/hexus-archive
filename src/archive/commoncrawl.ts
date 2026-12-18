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

// Reading the published index files directly (the "zipnum" CDX), for when the index server is down.

/** Hexus forum URLs sort under this SURT key in Common Crawl's index. */
export const SURT_PREFIX = 'net,hexus,forums)/';

export type RangeGet = (url: string, offset: number, length: number) => Promise<Buffer | null>;

export type IndexBlock = { readonly file: string; readonly offset: number; readonly length: number };

export const clusterUrl = (crawl: string): string =>
  `${CC_DATA}/cc-index/collections/${crawl}/indexes/cluster.idx`;

export const indexFileUrl = (crawl: string, file: string): string =>
  `${CC_DATA}/cc-index/collections/${crawl}/indexes/${file}`;

const keyOf = (line: string): string => line.split(' ')[0] ?? '';

/** A cluster.idx line: "<surt> <timestamp>\t<cdx file>\t<offset>\t<length>\t<seq>". */
export const parseClusterLine = (line: string): (IndexBlock & { readonly key: string }) | null => {
  const [head, file, offset, length] = line.split('\t');
  if (!head || !file || !offset || !length) return null;
  return { key: keyOf(head), file, offset: Number(offset), length: Number(length) };
};

const completeLines = (chunk: Buffer, fromStart: boolean): readonly string[] => {
  const lines = chunk.toString('utf8').split('\n');
  lines.pop(); // possibly cut off
  return fromStart ? lines : lines.slice(1); // first one possibly cut off
};

/**
 * Finds the index blocks that can hold keys starting with `prefix`, using ranged reads of the
 * sorted cluster.idx: a binary search for the last block starting before the prefix, then a short
 * forward scan.
 */
export const findBlocks = async (
  get: RangeGet,
  url: string,
  prefix = SURT_PREFIX,
  probe = 8_192,
): Promise<readonly IndexBlock[]> => {
  let lo = 0;
  let hi = 2 ** 33;
  while (hi - lo > probe) {
    const mid = Math.floor((lo + hi) / 2);
    const chunk = await get(url, mid, probe);
    const first = chunk && chunk.length > 0 ? completeLines(chunk, false)[0] : undefined;
    if (first !== undefined && keyOf(first) < prefix) lo = mid;
    else hi = mid;
  }
  const blocks: IndexBlock[] = [];
  let previous: IndexBlock | null = null;
  // The first read lands mid-line unless it starts the file; later reads start on a line.
  let at = lo;
  let aligned = lo === 0;
  for (;;) {
    const chunk = await get(url, at, probe * 8);
    if (!chunk || chunk.length === 0) break;
    const text = chunk.toString('utf8');
    const lines = completeLines(chunk, aligned)
      .map(parseClusterLine)
      .filter((l) => l !== null);
    for (const line of lines) {
      if (line.key.startsWith(prefix)) {
        if (previous && blocks.length === 0) blocks.push(previous);
        blocks.push(line);
      } else if (line.key > prefix) {
        if (blocks.length === 0 && previous) blocks.push(previous);
        return blocks;
      }
      previous = line;
    }
    if (chunk.length < probe * 8) break; // end of file
    at += Buffer.byteLength(text.slice(0, text.lastIndexOf('\n') + 1));
    aligned = true;
  }
  if (blocks.length === 0 && previous) blocks.push(previous);
  return blocks;
};

/** Reads index blocks and keeps the Hexus thread-page records in them. */
export const recordsInBlocks = async (
  get: RangeGet,
  crawl: string,
  blocks: readonly IndexBlock[],
): Promise<readonly CcRecord[]> => {
  const records: CcRecord[] = [];
  for (const block of blocks) {
    const data = await get(indexFileUrl(crawl, block.file), block.offset, block.length);
    if (!data) continue;
    const lines = gunzipSync(data)
      .toString('utf8')
      .split('\n')
      .filter((line) => line.startsWith(SURT_PREFIX))
      .map((line) => line.slice(line.indexOf('{')));
    records.push(...parseCcIndex(crawl, lines.join('\n')));
  }
  return records;
};
