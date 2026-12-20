import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import * as zlib from 'node:zlib';
import { fileNameFor } from './cdx.ts';
import { USER_AGENT } from './http.ts';
import { appendJsonl, archiveDir, readJsonl } from './store.ts';
import { isWantedRecord, warcPages, warcRecords } from './warc.ts';

/**
 * Reads forum thread pages out of WARC files, from disk or streamed from a URL, into
 * data/archive/warc/. Usage:
 *
 *   node dist/archive/cli-warc.js <file | folder | https URL>... [--list <file of paths or URLs>]
 *
 * Each source is read once; a source that fails part-way is read again on the next run. Extra
 * request headers for URLs (for example an access key) come from the file named by
 * ARCHIVE_WARC_HEADERS_FILE, one "Name: value" per line, never from the command line.
 */

const root = path.join(archiveDir(), 'warc');
const raw = path.join(root, 'raw');
const manifest = path.join(root, 'fetched.jsonl');
const ledger = path.join(root, 'sources.jsonl');
mkdirSync(raw, { recursive: true });

const log = (line: string): void => console.log(`${new Date().toISOString()} warc ${line}`);

const isUrl = (s: string): boolean => /^https?:\/\//i.test(s);
const isWarcName = (s: string): boolean => /\.warc(\.gz|\.zst)?$/i.test(s.split('?')[0] ?? '');

const args = process.argv.slice(2);
const named: string[] = [];
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i] ?? '';
  if (arg === '--list') {
    i += 1;
    const listFile = args[i];
    if (!listFile) throw new Error('--list needs a file');
    named.push(
      ...readFileSync(listFile, 'utf8')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith('#')),
    );
  } else named.push(arg);
}
const sources = named.flatMap((s) =>
  !isUrl(s) && existsSync(s) && statSync(s).isDirectory()
    ? readdirSync(s)
        .filter(isWarcName)
        .sort()
        .map((f) => path.join(s, f))
    : [s],
);
if (sources.length === 0) {
  console.error('Usage: cli-warc <file | folder | URL>... [--list file]');
  process.exit(2);
}

const extraHeaders = (): Record<string, string> => {
  const file = process.env.ARCHIVE_WARC_HEADERS_FILE;
  if (!file) return {};
  return Object.fromEntries(
    readFileSync(file, 'utf8')
      .split('\n')
      .map((l) => l.match(/^([^:#\s][^:]*):\s*(.*)$/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => [m[1]?.trim() ?? '', m[2]?.trim() ?? '']),
  );
};

const open = async (source: string): Promise<Readable> => {
  if (!isUrl(source)) return createReadStream(source);
  const res = await fetch(source, { headers: { 'user-agent': USER_AGENT, ...extraHeaders() } });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  return Readable.fromWeb(res.body as WebReadableStream<Uint8Array>);
};

const decompressor = (source: string): Transform | null => {
  const name = (source.split('?')[0] ?? '').toLowerCase();
  if (name.endsWith('.gz')) return zlib.createGunzip(); // reads every gzip member in turn
  if (name.endsWith('.zst')) {
    const zstd = (zlib as { createZstdDecompress?: () => Transform }).createZstdDecompress;
    if (!zstd) throw new Error('this Node.js cannot read .zst files');
    return zstd();
  }
  return null;
};

type Saved = { readonly key: string; readonly file: string; readonly length: number };
const held = new Map<string, number>();
const files = new Map<string, string>();
for (const e of readJsonl<Saved>(manifest)) {
  held.set(e.key, e.length);
  files.set(e.key, e.file);
}

type Done = { readonly source: string; readonly ok: boolean };
const finished = new Set(
  readJsonl<Done>(ledger)
    .filter((e) => e.ok)
    .map((e) => e.source),
);

for (const source of sources) {
  if (finished.has(source)) {
    log(`${source}: already read`);
    continue;
  }
  let bytes = 0;
  let nextReport = 512 << 20;
  let pages = 0;
  try {
    const input = await open(source);
    const counted = input.pipe(
      new Transform({
        transform(chunk: Buffer, _enc, done) {
          bytes += chunk.length;
          if (bytes >= nextReport) {
            log(`${source}: ${Math.round(bytes / 2 ** 20)} MB read, ${pages} pages kept`);
            nextReport += 512 << 20;
          }
          done(null, chunk);
        },
      }),
    );
    const unpack = decompressor(source);
    const stream = unpack ? counted.pipe(unpack) : counted;
    input.on('error', (err) => stream.destroy(err));
    for await (const page of warcPages(warcRecords(stream, isWantedRecord), held)) {
      const file = fileNameFor(page.key).replace(/\.html\.gz$/, `.${page.timestamp}.html.gz`);
      await writeFile(path.join(raw, file), zlib.gzipSync(page.body));
      const previous = files.get(page.key);
      if (previous && previous !== file) await rm(path.join(raw, previous), { force: true });
      held.set(page.key, page.body.length);
      files.set(page.key, file);
      await appendJsonl(manifest, {
        key: page.key,
        url: page.url,
        timestamp: page.timestamp,
        source,
        file,
        length: page.body.length,
        at: new Date().toISOString(),
      });
      pages += 1;
    }
    await appendJsonl(ledger, { source, ok: true, bytes, pages, at: new Date().toISOString() });
    log(`${source}: done, ${Math.round(bytes / 2 ** 20)} MB, ${pages} pages kept`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await appendJsonl(ledger, {
      source,
      ok: false,
      bytes,
      pages,
      error: message,
      at: new Date().toISOString(),
    });
    log(`${source}: ${message}; will read again next run`);
  }
}
log(`${held.size} thread pages held from WARC files`);
