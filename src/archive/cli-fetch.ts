import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import Database from 'better-sqlite3';
import { fileNameFor, rawUrl } from './cdx.ts';
import { createPacer, politeGet } from './http.ts';
import { planQueue, printedThreadIds } from './queue.ts';
import { isStaticBoardUrl } from './static-site.ts';
import {
  appendJsonl,
  archiveDir,
  ensureDirs,
  type Keyed,
  type ManifestEntry,
  paths,
  readJsonl,
} from './store.ts';

/** Minimum gap between request starts across all workers: 4.5 s is about 13 a minute. */
const INTERVAL_MS = Number(process.env.ARCHIVE_INTERVAL_MS ?? 4_500);
/** Parallel downloads. Wayback responses take several seconds, so two keep the pacer busy. */
const WORKERS = Math.max(1, Number(process.env.ARCHIVE_WORKERS ?? 2));
const p = paths(archiveDir());
ensureDirs(p);
const log = (line: string): void => console.log(`${new Date().toISOString()} ${line}`);

/** Outcomes that are settled: the page, a missing capture, or a capture of the forum refusing the crawler. */
const FINAL_STATUSES: ReadonlySet<number> = new Set([200, 403, 404]);

/** Pages fetched before the queue is planned again, so new finds and fresh imports are picked up (~2 h). */
const BATCH = Math.max(1, Number(process.env.ARCHIVE_BATCH ?? 1_500));

/** What the library already holds, so covered pages are not fetched again. Empty without a database. */
const held = (): { threads: ReadonlySet<number>; posts: ReadonlySet<number> } => {
  const dbPath = process.env.DB_PATH;
  if (!dbPath || !existsSync(dbPath)) return { threads: new Set(), posts: new Set() };
  const db = new Database(dbPath, { readonly: true });
  const ids = (sql: string): ReadonlySet<number> =>
    new Set(
      db
        .prepare<[], { id: number }>(sql)
        .all()
        .map((r) => r.id),
    );
  const result = {
    threads: ids('SELECT legacy_id AS id FROM threads WHERE legacy_id IS NOT NULL'),
    posts: ids('SELECT legacy_id AS id FROM posts WHERE legacy_id IS NOT NULL'),
  };
  db.close();
  return result;
};

const plan = (): readonly Keyed[] => {
  const done = new Set(
    readJsonl<ManifestEntry>(p.manifest)
      // 403 is the forum's own refusal replayed from the capture (Hexus blocked that crawl), so it will
      // never change; only outages and rate limits are worth another try.
      .filter((e) => FINAL_STATUSES.has(e.status))
      .map((e) => e.key),
  );
  const library = held();
  const fromWarc = new Set(
    readJsonl<{ key: string }>(path.join(p.root, 'warc', 'fetched.jsonl')).map((e) => e.key),
  );
  const { queue, skipped } = planQueue({
    snapshots: readJsonl<Keyed>(p.snapshots),
    done,
    printedThreads: printedThreadIds(
      readJsonl<{ id: string }>(path.join(p.root, 'imported.jsonl')).map((e) => e.id),
    ),
    heldThreads: library.threads,
    heldPosts: library.posts,
    // The static copy on forums.hexus.net serves these boards whole, and pages read from WARC files
    // are already here, so the archive is spared them.
    exclude: (s) => isStaticBoardUrl(s.original) || fromWarc.has(s.key),
  });
  log(`${done.size} pages already fetched, ${queue.length} to go; skipped ${JSON.stringify(skipped)}`);
  return queue;
};

const pacer = createPacer(INTERVAL_MS);

const fetchBatch = async (batch: readonly Keyed[]): Promise<void> => {
  const queue = batch.entries();
  let finished = 0;
  const worker = async (): Promise<void> => {
    for (const [, snapshot] of queue) {
      await pacer.next();
      const res = await politeGet(rawUrl(snapshot), {
        log,
        // A rate limit seen by one worker pauses them all.
        onRetry: (status, ms) => {
          if (status === 429) pacer.holdFor(ms);
        },
      });
      const file = res.status === 200 ? fileNameFor(snapshot.key) : null;
      if (file) await writeFile(path.join(p.raw, file), gzipSync(res.body));
      await appendJsonl(p.manifest, { ...snapshot, file, status: res.status, at: new Date().toISOString() });
      finished += 1;
      if (finished % 25 === 0 || res.status !== 200) {
        log(`${finished}/${batch.length} ${snapshot.key} HTTP ${res.status} ${res.body.length} bytes`);
      }
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
};

log(`${WORKERS} workers, one request every ${INTERVAL_MS / 1000}s at most, re-planning every ${BATCH} pages`);
for (let queue = plan(); queue.length > 0; queue = plan()) {
  await fetchBatch(queue.slice(0, BATCH));
}
log('fetch complete');
