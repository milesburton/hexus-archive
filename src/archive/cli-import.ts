import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { loadConfig } from '../config.ts';
import { openDb } from '../db.ts';
import { rawUrl } from './cdx.ts';
import { importPage, snapshotTime } from './importer.ts';
import { decodePage, parseThreadPage } from './parse.ts';
import { archiveDir, type ManifestEntry, paths, readJsonl } from './store.ts';

const p = paths(archiveDir());
const db = openDb(loadConfig().dbPath);

const entries = readJsonl<ManifestEntry>(p.manifest).filter(
  (e): e is ManifestEntry & { file: string } => e.status === 200 && e.file !== null,
);

const skipped = new Map<string, number>();
let pages = 0;
let posts = 0;
let failed = 0;
for (const entry of entries) {
  try {
    const html = decodePage(gunzipSync(readFileSync(path.join(p.raw, entry.file))));
    const parsed = parseThreadPage(html, entry.timestamp);
    if (parsed.kind === 'skip') {
      skipped.set(parsed.reason, (skipped.get(parsed.reason) ?? 0) + 1);
      continue;
    }
    posts += importPage(db, parsed, rawUrl(entry), snapshotTime(entry.timestamp)).added;
    pages += 1;
  } catch (err) {
    // One bad page must not stop the rest; it is retried on the next run.
    failed += 1;
    console.error(`Could not import ${entry.file}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
const stats = { pages, posts, failed, skipped: Object.fromEntries(skipped) };

console.log(
  `Imported ${stats.pages} thread pages, ${stats.posts} new posts, ${stats.failed} failed. Skipped: ${JSON.stringify(stats.skipped)}`,
);
