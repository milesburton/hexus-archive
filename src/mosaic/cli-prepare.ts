import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { contactSheet, inspect } from './image.ts';
import {
  type Candidate,
  dedupe,
  type FetchedRecord,
  type ImageInfo,
  type Rejection,
  rejectionOf,
} from './select.ts';

/**
 * Step 1 of the background mosaic: from the pictures the fetcher saved, keep the usable ones,
 * drop near-duplicates, and draw numbered contact sheets to review by eye. Usage:
 *
 *   node dist/mosaic/cli-prepare.js <source folder>
 *
 * The source folder holds the fetcher's fetched.jsonl and img/. Writes candidates.jsonl
 * (numbered from 1) and sheets/sheet-NNN.jpg into <source folder>/review/.
 */

const PER_SHEET = 48;
const SHEET_COLS = 8;
const SHEET_SIZE = 150;

const source = process.argv[2];
if (!source || !existsSync(path.join(source, 'fetched.jsonl'))) {
  console.error('Usage: npm run mosaic:prepare -- <folder with fetched.jsonl and img/>');
  process.exit(2);
}

const records = readFileSync(path.join(source, 'fetched.jsonl'), 'utf8')
  .split('\n')
  .flatMap((line): FetchedRecord[] => {
    try {
      return line ? [JSON.parse(line) as FetchedRecord] : [];
    } catch {
      return [];
    }
  });

const infos = new Map<string, ImageInfo | null>();
const rejected = new Map<Rejection, number>();
const kept: (ImageInfo & { postId: number; src: string })[] = [];

for (const [i, record] of records.entries()) {
  const file = record.file ? path.join(source, 'img', record.file) : null;
  if (file && record.file && !infos.has(record.file)) {
    infos.set(record.file, existsSync(file) ? await inspect(file, statSync(file).size) : null);
  }
  const info = record.file ? (infos.get(record.file) ?? null) : null;
  const why = rejectionOf(record, info);
  if (why) rejected.set(why, (rejected.get(why) ?? 0) + 1);
  else if (info) kept.push({ ...info, postId: Number(record.postId), src: record.src });
  if ((i + 1) % 2_000 === 0) console.log(`${i + 1} / ${records.length} read`);
}

const candidates: readonly Candidate[] = dedupe(kept);
const review = path.join(source, 'review');
mkdirSync(path.join(review, 'sheets'), { recursive: true });
writeFileSync(
  path.join(review, 'candidates.jsonl'),
  candidates.map((c, i) => JSON.stringify({ n: i + 1, ...c })).join('\n') + '\n',
);

for (let start = 0; start < candidates.length; start += PER_SHEET) {
  const page = candidates.slice(start, start + PER_SHEET);
  const sheet = await contactSheet(
    page.map((c, i) => ({ path: path.join(source, 'img', c.file), label: String(start + i + 1) })),
    SHEET_COLS,
    SHEET_SIZE,
  );
  const name = `sheet-${String(start / PER_SHEET + 1).padStart(3, '0')}.jpg`;
  writeFileSync(path.join(review, 'sheets', name), sheet);
}

console.log(`records ${records.length}, usable ${kept.length}, after de-duplication ${candidates.length}`);
console.log(`rejected: ${[...rejected].map(([why, n]) => `${why} ${n}`).join(', ')}`);
console.log(`review in ${review}: ${Math.ceil(candidates.length / PER_SHEET)} sheets`);
