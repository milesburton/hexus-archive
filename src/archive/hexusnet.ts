import * as cheerio from 'cheerio';
import type { NewArticle } from '../articles.ts';

/**
 * hexus.net, the news and reviews site, stopped publishing on 1 November 2021 but is still served.
 * Listings page backwards in time with /<section>/?end=<unix time>; articles live at
 * /<section>/<type>/<category>/<id>-<slug>/, and long reviews add ?page=N. See the "hexus.net
 * articles" section of the archive-import guide.
 */

export const HEXUSNET = 'https://hexus.net';

/** Tech first: Miles asked for the tech news above everything else. */
export const SECTIONS = ['tech', 'gaming', 'business', 'ce', 'mobile'] as const;
export type Section = (typeof SECTIONS)[number];

const TYPE_ORDER = ['news', 'reviews', 'features', 'tech-explained', 'items'];

export type ArticleRef = {
  readonly id: number;
  readonly url: string;
  readonly section: string;
  readonly type: string;
  readonly category: string;
  readonly title: string;
  readonly snippet: string;
  /** As the listing shows it, e.g. "1 November 2021, 13:00" (UK time); empty when not shown. */
  readonly date: string;
  /** The forum thread where readers discussed it, when the listing links one. */
  readonly forumThread: number | null;
};

const ARTICLE_PATH = /^(?:https?:\/\/hexus\.net)?\/([a-z]+)\/([a-z-]+)\/([a-z0-9_-]+)\/(\d+)-[^/?#]*\/$/i;

/** The canonical absolute URL of an article path, or null for anything else. */
export const articleUrl = (href: string): string | null => {
  const m = href.trim().match(ARTICLE_PATH);
  if (!m) return null;
  const path = href.trim().replace(/^https?:\/\/hexus\.net/i, '');
  return `${HEXUSNET}${path.toLowerCase()}`;
};

export const sectionUrl = (section: string): string => `${HEXUSNET}/${section}/`;

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** The articles on one listing page, and the link to the next (older) page. */
export const parseListing = (
  html: string,
  section: string,
): { readonly articles: readonly ArticleRef[]; readonly next: string | null } => {
  const $ = cheerio.load(html);
  const found = new Map<number, ArticleRef>();
  // Listing pages use li.article with the title in h2; "related reading" boxes use div.article.
  $('.article').each((_, el) => {
    const block = $(el);
    const link = block.find('h2 a, a.title').first();
    const url = articleUrl(link.attr('href') ?? '');
    const m = url?.match(ARTICLE_PATH);
    if (!url || !m) return;
    const thread = (block.find('a.comments').attr('href') ?? '').match(/[?&]t=(\d+)/)?.[1];
    found.set(Number(m[4]), {
      id: Number(m[4]),
      url,
      section: (m[1] ?? '').toLowerCase(),
      type: (m[2] ?? '').toLowerCase(),
      category: (m[3] ?? '').toLowerCase(),
      title: clean(link.text()),
      snippet: clean(block.find('p.snippet').text()),
      date: clean(block.find('p.date').first().text()),
      forumThread: thread ? Number(thread) : null,
    });
  });
  const nextHref = $(`a[href^="/${section}/?end="]`).first().attr('href');
  return { articles: [...found.values()], next: nextHref ? `${HEXUSNET}${nextHref}` : null };
};

/** The cursor in a listing URL (the unix time it lists back from), or null. */
export const listingEnd = (url: string): number | null => {
  const m = url.match(/[?&]end=(\d+)/);
  return m ? Number(m[1]) : null;
};

/** Later pages of a multi-page article, from its "Page Jump" menu. */
export const articlePageUrls = (html: string, url: string): readonly string[] => {
  const $ = cheerio.load(html);
  const base = new URL(url).pathname.toLowerCase();
  const pages = new Set<number>();
  $('option[value]').each((_, el) => {
    const value = ($(el).attr('value') ?? '').toLowerCase();
    const m = value.match(/^(?:https?:\/\/hexus\.net)?([^?]+)\?page=(\d+)$/);
    if (m && m[1] === base && Number(m[2]) > 1) pages.add(Number(m[2]));
  });
  return [...pages].sort((a, b) => a - b).map((n) => `${url}?page=${n}`);
};

/** Fetch order: by section (tech first), then news, reviews, features, the rest; newest first. */
export const fetchOrder = (a: ArticleRef, b: ArticleRef): number => {
  const rank = (r: ArticleRef): [number, number] => {
    const s = SECTIONS.indexOf(r.section as Section);
    const t = TYPE_ORDER.indexOf(r.type);
    return [s < 0 ? SECTIONS.length : s, t < 0 ? TYPE_ORDER.length : t];
  };
  const [as, at] = rank(a);
  const [bs, bt] = rank(b);
  return as - bs || at - bt || b.id - a.id;
};

/** e.g. 148529-p3.html.gz for page 3 of article 148529. */
export const articleFileName = (url: string): string | null => {
  const m = url.match(/\/(\d+)-[^/?#]*\/(?:\?page=(\d+))?$/);
  return m ? `${m[1]}-p${m[2] ?? '1'}.html.gz` : null;
};

const MONTHS = 'january february march april may june july august september october november december'.split(
  ' ',
);

/** Unix seconds for a listing date such as "6 October 2021, 13:11", which is UK time. */
export const ukDateToUnix = (date: string): number | null => {
  const m = date.match(/(\d{1,2}) ([a-z]+) (\d{4}), (\d{1,2}):(\d{2})/i);
  const month = MONTHS.indexOf((m?.[2] ?? '').toLowerCase());
  if (!m || month < 0) return null;
  const wall = Date.UTC(Number(m[3]), month, Number(m[1]), Number(m[4]), Number(m[5]));
  // The UK offset at that moment (0 or 1 hour), found by asking what London's clock read then.
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(new Date(wall));
  const n = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  const london = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'));
  return (wall - (london - wall)) / 1000;
};

/** The next (older) listing page worked out from the last article shown: its time plus one second. */
export const nextCursorUrl = (section: string, shown: readonly ArticleRef[]): string | null => {
  const last = shown.findLast((a) => a.date !== '');
  const at = last ? ukDateToUnix(last.date) : null;
  return at === null ? null : `${HEXUSNET}/${section}/?end=${at + 1}`;
};

/** The row the site shows for a listed article, or null when its date cannot be read. */
export const toNewArticle = (ref: ArticleRef): NewArticle | null => {
  const publishedAt = ukDateToUnix(ref.date);
  return publishedAt === null
    ? null
    : {
        id: ref.id,
        url: ref.url,
        section: ref.section,
        type: ref.type,
        category: ref.category,
        title: ref.title,
        summary: ref.snippet,
        publishedAt,
        forumThread: ref.forumThread,
      };
};
