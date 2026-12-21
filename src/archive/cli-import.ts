import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { upsertArticles } from '../articles.ts';
import { loadConfig } from '../config.ts';
import { openDb } from '../db.ts';
import { refreshArchiveMembers } from '../members.ts';
import { type ArticleRef, toNewArticle } from './hexusnet.ts';
import { backfillFingerprints, importPage, snapshotTime } from './importer.ts';
import { decodePage } from './parse.ts';
import { parseSavedPage, savedPages } from './sources.ts';
import { appendJsonl, archiveDir, readJsonl } from './store.ts';

/**
 * Imports every saved page from every source that has not been imported yet. Pages that parse to
 * nothing useful are remembered too, so each run only reads new files.
 */

const root = archiveDir();
const ledgerFile = path.join(root, 'imported.jsonl');
const db = openDb(loadConfig().dbPath);

const backfilled = backfillFingerprints(db);
if (backfilled > 0) console.log(`Fingerprinted ${backfilled} earlier posts`);

const done = new Set(readJsonl<{ id: string }>(ledgerFile).map((e) => e.id));
const pending = savedPages(root).filter((p) => !done.has(p.id));

const skipped = new Map<string, number>();
const bySource = new Map<string, number>();
let pages = 0;
let posts = 0;
let failed = 0;
for (const page of pending) {
  try {
    if (!existsSync(page.file)) continue;
    const parsed = parseSavedPage(decodePage(gunzipSync(readFileSync(page.file))), page);
    if (parsed.kind === 'skip') {
      skipped.set(parsed.reason, (skipped.get(parsed.reason) ?? 0) + 1);
    } else {
      const added = importPage(db, parsed, page.sourceUrl, snapshotTime(page.timestamp)).added;
      posts += added;
      bySource.set(page.source, (bySource.get(page.source) ?? 0) + added);
      pages += 1;
    }
    await appendJsonl(ledgerFile, { id: page.id });
  } catch (err) {
    // One bad page must not stop the rest; it is retried on the next run.
    failed += 1;
    console.error(`Could not import ${page.id}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log(
  `Imported ${pages} thread pages, ${posts} new posts ${JSON.stringify(Object.fromEntries(bySource))}, ` +
    `${failed} failed. Skipped: ${JSON.stringify(Object.fromEntries(skipped))}`,
);

// hexus.net headlines from the article copier, for /news.
const articles = readJsonl<ArticleRef>(path.join(root, 'hexusnet', 'articles.jsonl')).flatMap((ref) => {
  const row = toNewArticle(ref);
  return row ? [row] : [];
});
console.log(`Articles: ${upsertArticles(db, articles)} added or changed of ${articles.length}`);

// Member profiles follow the posts; cheap enough to rebuild on every run.
console.log(`Archived members: ${refreshArchiveMembers(db)}`);
