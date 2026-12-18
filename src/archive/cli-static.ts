import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createPacer, curlGet, type Fetched, politeGet } from './http.ts';
import { decodePage } from './parse.ts';
import {
  boardListingUrl,
  listingPageCount,
  STATIC_BOARDS,
  staticFileName,
  threadPageUrl,
  threadUrlsInListing,
} from './static-site.ts';
import { appendJsonl, archiveDir, readJsonl } from './store.ts';
import { parseVb4Page } from './vb4.ts';

/**
 * Copies the static forum pages Hexus left online. One request at a time, at least
 * ARCHIVE_STATIC_INTERVAL_MS apart (default 2 s). Resumable: pages already saved are skipped.
 */

const INTERVAL_MS = Number(process.env.ARCHIVE_STATIC_INTERVAL_MS ?? 2_000);
const root = path.join(archiveDir(), 'static');
const raw = path.join(root, 'raw');
const threadsFile = path.join(root, 'threads.json');
const manifest = path.join(root, 'fetched.jsonl');
mkdirSync(raw, { recursive: true });

const log = (line: string): void => console.log(`${new Date().toISOString()} static ${line}`);
const pacer = createPacer(INTERVAL_MS);

const get = async (url: string): Promise<Fetched> => {
  await pacer.next();
  return politeGet(url, {
    get: (u) => curlGet(u, { timeoutSeconds: 60 }),
    log,
    onRetry: (status, ms) => {
      if (status === 429) pacer.holdFor(ms);
    },
  });
};

type Saved = {
  readonly url: string;
  readonly file: string | null;
  readonly status: number;
  readonly at: string;
};

const saved = new Map(readJsonl<Saved>(manifest).map((e) => [e.url, e]));

const save = async (url: string, res: Fetched): Promise<void> => {
  const file = res.status === 200 ? staticFileName(url) : null;
  if (file) await writeFile(path.join(raw, file), gzipSync(res.body));
  const entry = { url, file, status: res.status, at: new Date().toISOString() };
  saved.set(url, entry);
  await appendJsonl(manifest, entry);
};

const listThreads = async (): Promise<readonly string[]> => {
  if (existsSync(threadsFile)) return JSON.parse(readFileSync(threadsFile, 'utf8')) as string[];
  const all: string[] = [];
  for (const board of STATIC_BOARDS) {
    const first = await get(boardListingUrl(board, 1));
    const pages = listingPageCount(first.body.toString('utf8'), board);
    all.push(...threadUrlsInListing(first.body.toString('utf8')));
    for (let page = 2; page <= pages; page++) {
      const res = await get(boardListingUrl(board, page));
      all.push(...threadUrlsInListing(res.body.toString('utf8')));
    }
    log(`board ${board}: ${pages} listing pages, ${all.length} threads so far`);
  }
  const unique = [...new Set(all)];
  writeFileSync(threadsFile, JSON.stringify(unique));
  return unique;
};

const pageCount = (url: string, body: Buffer): number => {
  const parsed = parseVb4Page(decodePage(body), url, '');
  return parsed.kind === 'thread' ? parsed.pages : 1;
};

const threads = await listThreads();
log(`${threads.length} threads; ${saved.size} pages already saved`);
let done = 0;
for (const first of threads) {
  const known = saved.get(first);
  const firstBody = known?.file && known.status === 200 ? readFileSync(path.join(raw, known.file)) : null;
  let pages = 1;
  if (firstBody) {
    pages = pageCount(first, gunzipSync(firstBody));
  } else if (known?.status !== 404) {
    const res = await get(first);
    await save(first, res);
    if (res.status === 200) pages = pageCount(first, res.body);
  }
  for (let page = 2; page <= pages; page++) {
    const url = threadPageUrl(first, page);
    if (saved.get(url)?.status === 200) continue;
    await save(url, await get(url));
  }
  done += 1;
  if (done % 100 === 0) log(`${done}/${threads.length} threads`);
}
log('static copy complete');
