import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileNameFor, PUBLIC_UNTIL, rawUrl } from './cdx.ts';
import { createPacer, politeGet } from './http.ts';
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

const done = new Set(
  readJsonl<ManifestEntry>(p.manifest)
    .filter((e) => e.status === 200 || e.status === 404)
    .map((e) => e.key),
);
const pending = readJsonl<Keyed>(p.snapshots)
  // The static copy on forums.hexus.net serves these boards whole, so the archive is spared them.
  .filter((s) => !done.has(s.key) && !isStaticBoardUrl(s.original))
  .toSorted(
    (a, b) => Number(b.timestamp < PUBLIC_UNTIL) - Number(a.timestamp < PUBLIC_UNTIL) || b.length - a.length,
  );

log(`${done.size} pages already fetched, ${pending.length} to go`);

const pacer = createPacer(INTERVAL_MS);
const queue = pending.entries();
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
      log(`${finished}/${pending.length} ${snapshot.key} HTTP ${res.status} ${res.body.length} bytes`);
    }
  }
};

log(`${WORKERS} workers, one request every ${INTERVAL_MS / 1000}s at most`);
await Promise.all(Array.from({ length: WORKERS }, worker));
log('fetch complete');
