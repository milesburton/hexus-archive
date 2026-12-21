import type { Db } from './db.ts';
import type { Page } from './model.ts';
import { pageWindow } from './paging.ts';

/** hexus.net news and reviews, shown as headline, summary and links back to the original. */

export const ARTICLES_PER_PAGE = 30;

export const SECTION_LABELS: Readonly<Record<string, string>> = {
  tech: 'Tech',
  gaming: 'Gaming',
  business: 'Business',
  ce: 'Consumer electronics',
  mobile: 'Mobile',
};

export const TYPE_LABELS: Readonly<Record<string, string>> = {
  news: 'News',
  reviews: 'Reviews',
  features: 'Features',
  'tech-explained': 'Tech explained',
  previews: 'Previews',
};

const UPPER = new Set(['cpu', 'ram', 'psu', 'pc', 'ssd', 'tv', 'av']);

/** "graphics" → "Graphics", "general-business" → "General business", "cpu" → "CPU". */
export const categoryLabel = (category: string): string => {
  const words = category.split('-').map((w) => (UPPER.has(w) ? w.toUpperCase() : w));
  const text = words.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export type NewArticle = {
  readonly id: number;
  readonly url: string;
  readonly section: string;
  readonly type: string;
  readonly category: string;
  readonly title: string;
  readonly summary: string;
  readonly publishedAt: number;
  readonly forumThread: number | null;
};

export type Article = {
  readonly id: number;
  readonly url: string;
  readonly section: string;
  readonly type: string;
  readonly category: string;
  readonly title: string;
  readonly summary: string;
  readonly published_at: number;
  /** Our copy of the forum thread where readers discussed it, when we have one. */
  readonly thread_id: number | null;
};

/** Adds new articles and refreshes changed ones; returns how many rows were written. */
export const upsertArticles = (db: Db, articles: readonly NewArticle[]): number => {
  const stmt = db.prepare(`
    INSERT INTO articles (id, url, section, type, category, title, summary, published_at, forum_thread)
    VALUES (@id, @url, @section, @type, @category, @title, @summary, @publishedAt, @forumThread)
    ON CONFLICT(id) DO UPDATE SET
      url = excluded.url, section = excluded.section, type = excluded.type, category = excluded.category,
      title = excluded.title, summary = excluded.summary, published_at = excluded.published_at,
      forum_thread = excluded.forum_thread
    WHERE (url, section, type, category, title, summary, published_at, forum_thread)
      IS NOT (excluded.url, excluded.section, excluded.type, excluded.category, excluded.title,
              excluded.summary, excluded.published_at, excluded.forum_thread)`);
  return db.transaction(() => articles.reduce((n, a) => n + stmt.run(a).changes, 0))();
};

export type ArticleFilter = {
  readonly section: string | null;
  readonly type: string | null;
  readonly year: number | null;
  /** Words that must all appear in the headline. */
  readonly q: string;
};

const yearRange = (year: number): readonly [number, number] => [
  Date.UTC(year, 0, 1) / 1000,
  Date.UTC(year + 1, 0, 1) / 1000,
];

const where = (f: ArticleFilter): { readonly sql: string; readonly params: readonly (string | number)[] } => {
  const words = f.q
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .slice(0, 8);
  type Clause = readonly [string, readonly (string | number)[]];
  const parts: readonly Clause[] = [
    ...(f.section ? [['a.section = ?', [f.section]] as const] : []),
    ...(f.type ? [['a.type = ?', [f.type]] as const] : []),
    ...(f.year ? [['a.published_at >= ? AND a.published_at < ?', yearRange(f.year)] as const] : []),
    ...words.map((w) => [`a.title LIKE ? ESCAPE '\\'`, [`%${w.replace(/[\\%_]/g, '\\$&')}%`]] as const),
  ];
  return {
    sql: parts.length === 0 ? '' : `WHERE ${parts.map(([s]) => s).join(' AND ')}`,
    params: parts.flatMap(([, p]) => [...p]),
  };
};

export const listArticles = (db: Db, filter: ArticleFilter, requested: number): Page<Article> => {
  const w0 = where(filter);
  const total = (
    db.prepare(`SELECT COUNT(*) AS n FROM articles a ${w0.sql}`).get(...w0.params) as { n: number }
  ).n;
  const w = pageWindow(total, ARTICLES_PER_PAGE, requested);
  const items = db
    .prepare(
      `SELECT a.id, a.url, a.section, a.type, a.category, a.title, a.summary, a.published_at, t.id AS thread_id
       FROM articles a
       LEFT JOIN threads t ON t.legacy_id = a.forum_thread AND t.deleted_at IS NULL
       ${w0.sql}
       ORDER BY a.published_at DESC, a.id DESC LIMIT ? OFFSET ?`,
    )
    .all(...w0.params, w.limit, w.offset) as Article[];
  return { items, page: w.page, pages: w.pages, total };
};

/** The years that have articles, newest first, for the year filter. */
export const articleYears = (db: Db): readonly number[] =>
  (
    db
      .prepare(
        `SELECT DISTINCT CAST(strftime('%Y', published_at, 'unixepoch') AS INTEGER) AS y
         FROM articles ORDER BY y DESC`,
      )
      .all() as { y: number }[]
  ).map((r) => r.y);

/** The article a forum thread discussed, found by the thread's original Hexus id. */
export const articleForThread = (
  db: Db,
  legacyId: number | null,
): Pick<Article, 'id' | 'url' | 'title'> | undefined =>
  legacyId === null
    ? undefined
    : (db
        .prepare('SELECT id, url, title FROM articles WHERE forum_thread = ? ORDER BY id LIMIT 1')
        .get(legacyId) as Pick<Article, 'id' | 'url' | 'title'> | undefined);

/** The Wayback Machine's copy nearest to the site's last year. */
export const waybackUrl = (url: string): string => `https://web.archive.org/web/2021/${url}`;
