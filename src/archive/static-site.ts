/**
 * The frozen copy of the forum Hexus left online in 2025 (three boards: closure notice, news and
 * reviews). Its "archive" board listings link every thread; thread pages are vBulletin 4 HTML.
 */

export const STATIC_ROOT = 'https://forums.hexus.net';
export const STATIC_BOARDS = [324, 79, 7] as const;

export const boardListingUrl = (board: number, page: number): string =>
  `${STATIC_ROOT}/archive/f-${board}${page > 1 ? `-p-${page}` : ''}.html`;

/** The highest listing page linked from a board listing (1 when there is only one). */
export const listingPageCount = (html: string, board: number): number =>
  Math.max(1, ...[...html.matchAll(new RegExp(`f-${board}-p-(\\d+)\\.html`, 'g'))].map((m) => Number(m[1])));

/** Absolute thread URLs linked from a listing page, e.g. ../hexus-news/123-title.html. */
export const threadUrlsInListing = (html: string): readonly string[] => [
  ...new Set(
    [...html.matchAll(/href="\.\.\/([a-z0-9-]+\/\d+-[^"#?]*?\.html)"/g)]
      .map((m) => `${STATIC_ROOT}/${m[1]}`)
      .filter((url) => !/\/index\.html$/.test(url)),
  ),
];

/** Page `page` of a vBSEO thread: 123-title.html → 123-title-2.html. */
export const threadPageUrl = (firstPage: string, page: number): string =>
  page <= 1 ? firstPage : firstPage.replace(/\.html$/, `-${page}.html`);

/** A short file name for a stored page. */
export const staticFileName = (url: string): string =>
  `${url.replace(/^https?:\/\/[^/]+\//, '').replace(/[^a-z0-9-]+/gi, '_')}.html.gz`;

/** Boards the static copy holds, by their vBSEO folder. */
export const STATIC_SLUGS = ['hexus-forums-closed', 'hexus-news', 'hexus-reviews'] as const;

export const isStaticBoardUrl = (url: string): boolean =>
  STATIC_SLUGS.some((slug) => new RegExp(`forums\\.hexus\\.net(?::80)?/${slug}/\\d+-`).test(url));

/**
 * One URL per thread to start from, out of every variant seen in the indexes: printable and
 * single-post links are turned back into plain thread URLs and the shortest is kept.
 */
export const threadCandidates = (urls: Iterable<string>): ReadonlyMap<number, string> => {
  const best = new Map<number, string>();
  for (const raw of urls) {
    const m = raw
      .replace(/^https?:\/\/forums\.hexus\.net(?::80)?\//, `${STATIC_ROOT}/`)
      .split(/[?#]/)[0]
      ?.match(/^(https:\/\/forums\.hexus\.net\/[a-z0-9-]+\/(\d+)-[^/]*?)(?:-post\d+|-print)?\.html$/i);
    if (!m?.[1] || !m[2]) continue;
    const url = `${m[1].toLowerCase()}.html`;
    const id = Number(m[2]);
    const current = best.get(id);
    if (current === undefined || url.length < current.length) best.set(id, url);
  }
  return best;
};

/** Given a thread page URL and the page number it turned out to be, the URL of page 1. */
export const firstPageUrl = (url: string, page: number): string =>
  page > 1 ? url.replace(new RegExp(`-${page}\\.html$`), '.html') : url;
