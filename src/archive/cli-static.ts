import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { parseCdx } from './cdx.ts';
import { createPacer, curlGet, type Fetched, politeGet } from './http.ts';
import { decodePage } from './parse.ts';
import {
  boardListingUrl,
  firstPageUrl,
  isStaticBoardUrl,
  STATIC_BOARDS,
  staticFileName,
  threadCandidates,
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
    // Only the first listing page of each board survived; later pages show a log-in form.
    all.push(...threadUrlsInListing((await get(boardListingUrl(board, 1))).body.toString('utf8')));
  }
  writeFileSync(threadsFile, JSON.stringify([...new Set(all)]));
  return all;
};

/** Thread URLs on the static boards seen by Common Crawl or the Wayback Machine. */
const seenElsewhere = (): readonly string[] => {
  const fromCc = readJsonl<{ url: string }>(path.join(archiveDir(), 'cc', 'records.jsonl')).map((r) => r.url);
  const cdxDir = path.join(archiveDir(), 'cdx');
  const fromWayback = existsSync(cdxDir)
    ? readdirSync(cdxDir)
        .filter((f) => f.endsWith('.txt'))
        .flatMap((f) => parseCdx(readFileSync(path.join(cdxDir, f), 'utf8')).map((r) => r.original))
    : [];
  return [...fromCc, ...fromWayback].filter(isStaticBoardUrl);
};

const parsePage = (url: string, body: Buffer) => {
  const parsed = parseVb4Page(decodePage(body), url, '');
  return parsed.kind === 'thread' ? parsed : null;
};

const fetchOnce = async (url: string): Promise<Buffer | null> => {
  const known = saved.get(url);
  if (known?.status === 200 && known.file) return gunzipSync(readFileSync(path.join(raw, known.file)));
  if (known?.status === 404) return null;
  const res = await get(url);
  await save(url, res);
  return res.status === 200 ? res.body : null;
};

const candidates = threadCandidates([...(await listThreads()), ...seenElsewhere()]);
log(`${candidates.size} threads known; ${saved.size} pages already saved`);
let done = 0;
for (const [, start] of candidates) {
  const body = await fetchOnce(start);
  const page = body ? parsePage(start, body) : null;
  if (page) {
    const first = firstPageUrl(start, page.page);
    const firstPage =
      first === start ? page : await fetchOnce(first).then((b) => (b ? parsePage(first, b) : null));
    for (let n = 2; n <= (firstPage ?? page).pages; n++) await fetchOnce(threadPageUrl(first, n));
  }
  done += 1;
  if (done % 100 === 0) log(`${done}/${candidates.size} threads`);
}
log('static copy complete');
