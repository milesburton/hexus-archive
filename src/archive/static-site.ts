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
