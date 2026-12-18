export type Snapshot = {
  readonly timestamp: string;
  readonly original: string;
  readonly status: string;
  readonly length: number;
};

export const CDX_ENDPOINT = 'https://web.archive.org/cdx/search/cdx';

/** URL prefixes on the old forum that hold thread pages the parser understands. */
export const THREAD_PREFIXES = ['forums.hexus.net/showthread.php'] as const;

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

/** Before 2007 the forum was public; later copies are mostly the log-in page. */
export const PUBLIC_UNTIL = '20070101000000';

const better = (a: Snapshot, b: Snapshot): Snapshot => {
  const aPublic = a.timestamp < PUBLIC_UNTIL;
  const bPublic = b.timestamp < PUBLIC_UNTIL;
  if (aPublic !== bPublic) return aPublic ? a : b;
  return b.length > a.length ? b : a;
};

/** Picks one copy per thread page: prefer the public era, then the largest copy. */
export const bestSnapshots = (rows: readonly Snapshot[]): ReadonlyMap<string, Snapshot> => {
  // Local accumulator: copying a map per row would be quadratic over ~100k rows.
  const best = new Map<string, Snapshot>();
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
