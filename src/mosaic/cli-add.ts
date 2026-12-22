import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../config.ts';
import { openDb } from '../db.ts';
import { THUMB_PX } from './background.ts';
import { tile } from './image.ts';
import type { Candidate } from './select.ts';
import { addTile, parseApproved } from './tiles.ts';

/**
 * Step 2 of the background mosaic: adds the pictures approved on the contact sheets. Usage:
 *
 *   node dist/mosaic/cli-add.js <source folder> <approved file>
 *
 * Reads <source folder>/review/candidates.jsonl and the pictures in <source folder>/img/, and stores
 * a small square copy of each approved one in the database. Pictures already added are skipped.
 */

const [source, approvedFile] = process.argv.slice(2);
const candidatesFile = source ? path.join(source, 'review', 'candidates.jsonl') : '';
if (!source || !approvedFile || !existsSync(candidatesFile) || !existsSync(approvedFile)) {
  console.error(
    'Usage: npm run mosaic:add -- <folder with img/ and review/candidates.jsonl> <approved file>',
  );
  process.exit(2);
}

type Numbered = Candidate & { readonly n: number };

const byNumber = new Map(
  readFileSync(candidatesFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Numbered)
    .map((c) => [c.n, c] as const),
);

const db = openDb(loadConfig().dbPath);
const counts = { added: 0, already: 0, missing: 0 };

for (const n of parseApproved(readFileSync(approvedFile, 'utf8'))) {
  const c = byNumber.get(n);
  const file = c ? path.join(source, 'img', c.file) : '';
  const legacyPostId = c?.postIds[0];
  if (!c || legacyPostId === undefined || !existsSync(file)) {
    counts.missing += 1;
    console.warn(`candidate ${n}: not found, skipped`);
    continue;
  }
  const added = addTile(db, {
    sha: path.parse(c.file).name,
    legacyPostId,
    src: c.src,
    thumb: await tile(file, THUMB_PX),
  });
  counts[added ? 'added' : 'already'] += 1;
}

const linked = db.prepare('SELECT count(*) AS n FROM mosaic_tiles WHERE post_id IS NOT NULL').get() as {
  n: number;
};
console.log(
  `${counts.added} added, ${counts.already} already there, ${counts.missing} missing; ${linked.n} linked to a post`,
);
db.close();
