import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  bestSnapshots,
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

for (const prefix of prefixes) {
  const countRes = await politeGet(cdxPageCountUrl(prefix), { log });
  const pages = Number.parseInt(countRes.body.toString('utf8').trim(), 10);
  if (!Number.isFinite(pages)) {
    log(`Could not read page count for ${prefix} (HTTP ${countRes.status}); run again later to retry`);
    continue;
  }
  log(`${prefix}: ${pages} index pages`);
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
    log(`index page ${page + 1}/${pages}: ${parseCdx(res.body.toString('utf8')).length} rows`);
  }
}

const rows = readdirSync(p.cdx)
  .filter((f) => f.endsWith('.txt'))
  .flatMap((f) => parseCdx(readFileSync(path.join(p.cdx, f), 'utf8')));
const best = bestSnapshots(rows);
await writeFile(
  p.snapshots,
  [...best].map(([key, s]) => JSON.stringify({ key, ...s })).join('\n') + (best.size ? '\n' : ''),
);
log(`${rows.length} captures, ${best.size} distinct thread pages written to ${p.snapshots}`);
