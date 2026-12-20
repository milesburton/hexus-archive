import path from 'node:path';
import { rawUrl } from './cdx.ts';
import { isLitePage, parseLitePage } from './lite.ts';
import { type ParseResult, parseThreadPage } from './parse.ts';
import { type ManifestEntry, paths, readJsonl } from './store.ts';
import { isVb4Page, parseVb4Page } from './vb4.ts';

/** One saved page from any source, ready to parse. */
export type SavedPage = {
  readonly source: 'wayback' | 'static' | 'cc' | 'warc';
  /** Unique across sources: used to remember what has been imported. */
  readonly id: string;
  readonly file: string;
  readonly url: string;
  /** Where readers can see the original: a Wayback copy or the page itself. */
  readonly sourceUrl: string;
  /** 14-digit capture time, for "Today"/"Yesterday" dates and posts with no date. */
  readonly timestamp: string;
};

/** The static copy was frozen when the forum closed. */
export const STATIC_TIMESTAMP = '20250301000000';

const isoToTimestamp = (iso: string): string =>
  iso
    .replace(/[^0-9]/g, '')
    .slice(0, 14)
    .padEnd(14, '0');

export const savedPages = (root: string): readonly SavedPage[] => {
  const p = paths(root);
  const wayback = readJsonl<ManifestEntry>(p.manifest)
    .filter((e): e is ManifestEntry & { file: string } => e.status === 200 && e.file !== null)
    .map(
      (e): SavedPage => ({
        source: 'wayback',
        id: `wayback/${e.file}`,
        file: path.join(p.raw, e.file),
        url: e.original,
        sourceUrl: rawUrl(e).replace('id_/', '/'),
        timestamp: e.timestamp,
      }),
    );
  type Static = { url: string; file: string | null; status: number };
  const staticPages = readJsonl<Static>(path.join(root, 'static', 'fetched.jsonl'))
    .filter((e): e is Static & { file: string } => e.status === 200 && e.file !== null)
    .map(
      (e): SavedPage => ({
        source: 'static',
        id: `static/${e.file}`,
        file: path.join(root, 'static', 'raw', e.file),
        url: e.url,
        sourceUrl: e.url,
        timestamp: STATIC_TIMESTAMP,
      }),
    );
  type Cc = { url: string; timestamp: string; crawl?: string; file: string | null; status: number };
  // fetched.jsonl entries written before 2026-12-20 have an empty timestamp; the listing has it.
  type CcRecord = { url: string; crawl: string; timestamp: string };
  const ccTimes = new Map(
    readJsonl<CcRecord>(path.join(root, 'cc', 'records.jsonl')).map((r) => [
      `${r.crawl} ${r.url}`,
      r.timestamp,
    ]),
  );
  const ccTimestamp = (e: Cc): string | null => {
    const t = e.timestamp || ccTimes.get(`${e.crawl ?? ''} ${e.url}`) || '';
    if (/^\d{14}$/.test(t)) return t;
    return t ? isoToTimestamp(t) : null;
  };
  const cc = readJsonl<Cc>(path.join(root, 'cc', 'fetched.jsonl'))
    .filter((e): e is Cc & { file: string } => e.status === 200 && e.file !== null)
    .map((e): SavedPage => {
      const timestamp = ccTimestamp(e);
      return {
        source: 'cc',
        id: `cc/${e.file}`,
        file: path.join(root, 'cc', 'raw', e.file),
        url: e.url,
        sourceUrl: timestamp ? `https://web.archive.org/web/${timestamp}/${e.url}` : e.url,
        timestamp: timestamp ?? '',
      };
    });
  // WARC files (ArchiveBot crawls): one entry per page, the last being the largest copy.
  type Warc = { key: string; url: string; timestamp: string; file: string };
  const warcLatest = new Map(
    readJsonl<Warc>(path.join(root, 'warc', 'fetched.jsonl')).map((e) => [e.key, e]),
  );
  const warc = [...warcLatest.values()].map(
    (e): SavedPage => ({
      source: 'warc',
      id: `warc/${e.file}`,
      file: path.join(root, 'warc', 'raw', e.file),
      url: e.url,
      sourceUrl: `https://web.archive.org/web/${e.timestamp}/${e.url}`,
      timestamp: e.timestamp,
    }),
  );
  // Wayback first: its vBulletin 3 pages carry real post numbers and author names.
  return [...wayback, ...cc, ...warc, ...staticPages];
};

/** Picks the parser for the page's vBulletin version. */
export const parseSavedPage = (html: string, page: Pick<SavedPage, 'url' | 'timestamp'>): ParseResult => {
  if (isLitePage(html, page.url)) return parseLitePage(html, page.url, page.timestamp);
  if (isVb4Page(html)) return parseVb4Page(html, page.url, page.timestamp);
  return parseThreadPage(html, page.timestamp);
};
