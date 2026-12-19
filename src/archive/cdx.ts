export type Snapshot = {
  readonly timestamp: string;
  readonly original: string;
  readonly status: string;
  readonly length: number;
};

export const CDX_ENDPOINT = 'https://web.archive.org/cdx/search/cdx';

/** URL prefixes on the old forum that hold thread pages the parsers understand. */
export const THREAD_PREFIXES = [
  'forums.hexus.net/showthread.php',
  'forums.hexus.net/archive/index.php/t-',
] as const;

/** From 2008 thread pages live under each board's folder, so each board is its own prefix. */
export const boardPrefix = (slug: string): string => `forums.hexus.net/${slug}/`;

/** Board folders seen in thread URLs, e.g. from Common Crawl's index. */
export const boardSlugs = (urls: Iterable<string>): readonly string[] =>
  [
    ...new Set(
      [...urls]
        .map((u) => u.match(/forums\.hexus\.net(?::80)?\/([a-z0-9-]+)\/\d+-/i)?.[1]?.toLowerCase())
        .filter((s): s is string => s !== undefined),
    ),
  ].sort();

export const cdxPageCountUrl = (prefix: string): string =>
  `${CDX_ENDPOINT}?url=${encodeURIComponent(prefix)}&matchType=prefix&showNumPages=true`;

export const cdxPageUrl = (prefix: string, page: number): string =>
  `${CDX_ENDPOINT}?url=${encodeURIComponent(prefix)}&matchType=prefix&filter=statuscode:200` +
  `&fl=timestamp,original,statuscode,length&page=${page}`;

export const parseCdx = (text: string): readonly Snapshot[] =>
  text
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter(
      (parts): parts is [string, string, string, string] =>
        parts.length === 4 && /^\d{14}$/.test(parts[0] ?? ''),
    )
    .map(([timestamp, original, status, length]) => ({
      timestamp,
      original,
      status,
      length: Number.parseInt(length, 10) || 0,
    }));

const params = (original: string): URLSearchParams => {
  const query = original.replace(/&amp;/g, '&').split('?')[1] ?? '';
  return new URLSearchParams(query.replace(/;/g, '&'));
};

/**
 * A stable key for one page of one thread, so copies of the same page made at different times
 * (or with different session ids) collapse to one. Returns null for URLs that are not thread pages.
 */
export const pageKey = (original: string): string | null => {
  const lite = original.match(/archive\/index\.php\/t-(\d+)(?:-p-(\d+))?\.html/);
  if (lite) return `lite:${lite[1]}:${lite[2] ?? '1'}`;
  const seo = vb4PageKey(original);
  if (seo) return seo;
  if (!/showthread\.php/.test(original)) return null;
  const q = params(original);
  const thread = q.get('t') ?? q.get('threadid');
  if (thread && /^\d+$/.test(thread)) {
    const page = q.get('page') ?? '1';
    const perPage = q.get('pp') ?? '';
    return /^\d+$/.test(page) ? `t:${thread}:${page}:${perPage}` : null;
  }
  const post = q.get('p') ?? q.get('postid');
  return post && /^\d+$/.test(post) ? `p:${post}` : null;
};

/**
 * vBSEO thread pages from 2008 on: /<board>/<thread>-<title>[-<page>][-print].html. The key keeps the
 * rest of the file name, so every page and the printable pages stay distinct. Single-post links
 * (-post123.html) are left out: they show a page already covered.
 */
export const vb4PageKey = (original: string): string | null => {
  const m = original
    .replace(/^https?:\/\//, '')
    .replace(/:80\//, '/')
    .match(/^forums\.hexus\.net\/[a-z0-9-]+\/(\d+)-([^/?#]*)\.html$/i);
  if (!m?.[1] || /-post\d+(?:-\d+)?$/i.test(m[2] ?? '')) return null;
  return `v4:${m[1]}:${(m[2] ?? '').toLowerCase()}`;
};

/** Before 2007 the forum was public; later copies are mostly the log-in page. */
export const PUBLIC_UNTIL = '20070101000000';

const better = (a: Snapshot, b: Snapshot): Snapshot => {
  const aPublic = a.timestamp < PUBLIC_UNTIL;
  const bPublic = b.timestamp < PUBLIC_UNTIL;
  if (aPublic !== bPublic) return aPublic ? a : b;
  return b.length > a.length ? b : a;
};

/** Picks one copy per thread page: prefer the public era, then the largest copy. */
export const bestSnapshots = (rows: readonly Snapshot[]): ReadonlyMap<string, Snapshot> =>
  addBestSnapshots(new Map(), rows);

/**
 * Adds rows to a running pick of best copies, so a long listing can publish what it has found so far
 * without re-reading every index page. Mutates and returns `best`: copying a map of ~500k pages per
 * index page would be needlessly slow.
 */
export const addBestSnapshots = (
  best: Map<string, Snapshot>,
  rows: readonly Snapshot[],
): Map<string, Snapshot> => {
  for (const row of rows) {
    const key = row.status === '200' ? pageKey(row.original) : null;
    if (key === null) continue;
    const current = best.get(key);
    best.set(key, current ? better(current, row) : row);
  }
  return best;
};

export const rawUrl = (snapshot: Snapshot): string =>
  `https://web.archive.org/web/${snapshot.timestamp}id_/${snapshot.original.replace(/&amp;/g, '&')}`;

export const fileNameFor = (key: string): string => `${key.replace(/[^a-z0-9]+/gi, '_')}.html.gz`;
