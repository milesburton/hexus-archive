import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  bestCcRecords,
  CC_DATA,
  CC_INDEX,
  type CcRecord,
  clusterUrl,
  findBlocks,
  recordsInBlocks,
  warcBody,
} from './commoncrawl.ts';
import { createPacer, curlGet, type Fetched, politeGet } from './http.ts';
import { isStaticBoardUrl } from './static-site.ts';
import { appendJsonl, archiveDir, readJsonl } from './store.ts';

/**
 * Finds forums.hexus.net thread pages in every Common Crawl (reading the published index files with
 * ranged requests, since the index server is often overloaded), then reads each chosen page out
 * of its WARC file. The index server is fragile, so it gets one request every
 * ARCHIVE_CC_INDEX_INTERVAL_MS (default 3 s); data reads are spaced ARCHIVE_CC_DATA_INTERVAL_MS
 * (default 0.5 s). Resumable at every step.
 */

const root = path.join(archiveDir(), 'cc');
const raw = path.join(root, 'raw');
const listedFile = path.join(root, 'listed.json');
const recordsFile = path.join(root, 'records.jsonl');
const manifest = path.join(root, 'fetched.jsonl');
mkdirSync(raw, { recursive: true });

const log = (line: string): void => console.log(`${new Date().toISOString()} cc ${line}`);
const indexPacer = createPacer(Number(process.env.ARCHIVE_CC_INDEX_INTERVAL_MS ?? 3_000));
const dataPacer = createPacer(Number(process.env.ARCHIVE_CC_DATA_INTERVAL_MS ?? 500));

const indexGet = async (url: string): Promise<Fetched> => {
  await indexPacer.next();
  return politeGet(url, {
    get: (u) => curlGet(u, { timeoutSeconds: 180 }),
    log,
    attempts: 4,
    onRetry: (status, ms) => {
      if (status === 429 || status === 503) indexPacer.holdFor(ms);
    },
  });
};

const listed: string[] = existsSync(listedFile)
  ? (JSON.parse(readFileSync(listedFile, 'utf8')) as string[])
  : [];

const crawls = (
  JSON.parse((await indexGet(`${CC_INDEX}/collinfo.json`)).body.toString('utf8')) as { id: string }[]
)
  .map((c) => c.id)
  .filter((id) => !listed.includes(id))
  // Newest first: the later crawls cover the vBulletin 4 years that the Wayback Machine lacks.
  .sort()
  .reverse();
log(`${listed.length} crawls already listed, ${crawls.length} to go`);

const dataGet = async (url: string, offset: number, length: number): Promise<Buffer | null> => {
  await dataPacer.next();
  const res = await politeGet(url, {
    get: (u) => curlGet(u, { timeoutSeconds: 120, range: { offset, length } }),
    log,
    attempts: 4,
  });
  return res.status === 206 || res.status === 200 ? res.body : null;
};

// The published index files are read directly: the index server is often overloaded.
for (const crawl of crawls) {
  try {
    const blocks = await findBlocks(dataGet, clusterUrl(crawl));
    const rows = await recordsInBlocks(dataGet, crawl, blocks);
    for (const row of rows) await appendJsonl(recordsFile, row);
    listed.push(crawl);
    writeFileSync(listedFile, JSON.stringify(listed));
    log(`${crawl}: ${blocks.length} index blocks, ${rows.length} thread pages`);
  } catch (err) {
    log(`${crawl}: ${err instanceof Error ? err.message : String(err)}; will retry next run`);
  }
}

type Saved = { readonly key: string; readonly file: string | null; readonly status: number };
const done = new Set(readJsonl<Saved>(manifest).map((e) => e.key));
const best = bestCcRecords(readJsonl<CcRecord>(recordsFile));
// The static copy serves the news and reviews boards whole; their URLs only seed it.
const pending = [...best].filter(([key, r]) => !done.has(key) && !isStaticBoardUrl(r.url));
log(`${best.size} distinct thread pages, ${pending.length} to read`);

let n = 0;
for (const [key, record] of pending) {
  const data = await dataGet(`${CC_DATA}/${record.filename}`, record.offset, record.length);
  let body: Buffer | null = null;
  try {
    body = data ? warcBody(data) : null;
  } catch {
    body = null;
  }
  const file = body ? `${key.replace(/[^a-z0-9-]+/gi, '_').slice(0, 180)}.html.gz` : null;
  if (body && file) await writeFile(path.join(raw, file), gzipSync(body));
  await appendJsonl(manifest, {
    key,
    url: record.url,
    timestamp: record.timestamp,
    crawl: record.crawl,
    file,
    status: body ? 200 : 0,
    at: new Date().toISOString(),
  });
  n += 1;
  if (n % 250 === 0) log(`${n}/${pending.length} read`);
}
log('read complete');
