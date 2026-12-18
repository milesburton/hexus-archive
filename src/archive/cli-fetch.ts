import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileNameFor, PUBLIC_UNTIL, rawUrl } from './cdx.ts';
import { politeGet, sleep } from './http.ts';
import {
  appendJsonl,
  archiveDir,
  ensureDirs,
  type Keyed,
  type ManifestEntry,
  paths,
  readJsonl,
} from './store.ts';

const DELAY_MS = Number(process.env.ARCHIVE_DELAY_MS ?? 4_000);
const p = paths(archiveDir());
ensureDirs(p);
const log = (line: string): void => console.log(`${new Date().toISOString()} ${line}`);

const done = new Set(
  readJsonl<ManifestEntry>(p.manifest)
    .filter((e) => e.status === 200 || e.status === 404)
    .map((e) => e.key),
);
const pending = readJsonl<Keyed>(p.snapshots)
  .filter((s) => !done.has(s.key))
  .toSorted(
    (a, b) => Number(b.timestamp < PUBLIC_UNTIL) - Number(a.timestamp < PUBLIC_UNTIL) || b.length - a.length,
  );

log(`${done.size} pages already fetched, ${pending.length} to go`);

for (const [i, snapshot] of pending.entries()) {
  await sleep(DELAY_MS);
  const res = await politeGet(rawUrl(snapshot), { log });
  const file = res.status === 200 ? fileNameFor(snapshot.key) : null;
  if (file) await writeFile(path.join(p.raw, file), gzipSync(res.body));
  await appendJsonl(p.manifest, { ...snapshot, file, status: res.status, at: new Date().toISOString() });
  if (i % 25 === 0 || res.status !== 200) {
    log(`${i + 1}/${pending.length} ${snapshot.key} HTTP ${res.status} ${res.body.length} bytes`);
  }
}
log('fetch complete');
