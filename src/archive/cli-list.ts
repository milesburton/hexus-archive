import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  addBestSnapshots,
  boardPrefix,
  boardSlugs,
  cdxPageCountUrl,
  cdxPageUrl,
  parseCdx,
  THREAD_PREFIXES,
} from './cdx.ts';
import { politeGet, sleep } from './http.ts';
import { STATIC_SLUGS } from './static-site.ts';
import { archiveDir, ensureDirs, paths, readJsonl } from './store.ts';

const DELAY_MS = Number(process.env.ARCHIVE_DELAY_MS ?? 10_000);
const p = paths(archiveDir());
ensureDirs(p);
const log = (line: string): void => console.log(`${new Date().toISOString()} ${line}`);

// Boards are learnt from Common Crawl's index (run cli-cc first); the static boards are always known.
const slugs = boardSlugs([
  ...readJsonl<{ url: string }>(path.join(p.root, 'cc', 'records.jsonl')).map((r) => r.url),
  ...STATIC_SLUGS.map((s) => `https://forums.hexus.net/${s}/1-x.html`),
]);
const prefixes = [...THREAD_PREFIXES, ...slugs.map(boardPrefix)];
log(`${prefixes.length} prefixes (${slugs.length} boards)`);

// Index pages saved by earlier runs, picked into best copies once; new pages are added as they arrive.
const best = addBestSnapshots(
  new Map(),
  readdirSync(p.cdx)
    .filter((f) => f.endsWith('.txt'))
    .flatMap((f) => parseCdx(readFileSync(path.join(p.cdx, f), 'utf8'))),
);

/** Publishes the pages found so far for the fetcher. Written whole then renamed, so a reader never sees half. */
const publish = async (): Promise<void> => {
  const tmp = `${p.snapshots}.tmp`;
  await writeFile(
    tmp,
    [...best].map(([key, s]) => JSON.stringify({ key, ...s })).join('\n') + (best.size ? '\n' : ''),
  );
  await rename(tmp, p.snapshots);
  log(`${best.size} distinct thread pages written to ${p.snapshots}`);
};

await publish();

for (const prefix of prefixes) {
  const countRes = await politeGet(cdxPageCountUrl(prefix), { log });
  const pages = Number.parseInt(countRes.body.toString('utf8').trim(), 10);
  if (!Number.isFinite(pages)) {
    log(`Could not read page count for ${prefix} (HTTP ${countRes.status}); run again later to retry`);
    continue;
  }
  log(`${prefix}: ${pages} index pages`);
  let added = 0;
  for (let page = 0; page < pages; page++) {
    const file = path.join(
      p.cdx,
      `${prefix.replace(/[^a-z0-9]+/gi, '_')}-${String(page).padStart(4, '0')}.txt`,
    );
    if (existsSync(file)) continue;
    await sleep(DELAY_MS);
    const res = await politeGet(cdxPageUrl(prefix, page), { log });
    if (res.status !== 200) {
      log(`index page ${page} failed with HTTP ${res.status}; run again later to retry`);
      continue;
    }
    await writeFile(file, res.body);
    const rows = parseCdx(res.body.toString('utf8'));
    addBestSnapshots(best, rows);
    added += 1;
    log(`index page ${page + 1}/${pages}: ${rows.length} rows`);
  }
  // Each board's finds reach the fetcher straight away rather than after the whole listing.
  if (added > 0) await publish();
}

await publish();
