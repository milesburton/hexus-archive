import * as cheerio from 'cheerio';
import type { Element } from 'domhandler';
import {
  decodeEntities,
  messageToText,
  type ParsedForum,
  type ParsedPost,
  type ParseResult,
  parseVbDate,
  stripSiteName,
} from './parse.ts';

/**
 * Parses the vBulletin 4 pages Hexus served from 2008 until it closed: normal thread pages, the
 * "printable" pages (16 posts each, no post numbers) and the frozen static copy left online in 2025.
 * URLs are vBSEO style: /<board-slug>/<thread>-<title>[-<page>][-print].html.
 */

const SEO_THREAD = /\/(\d+)-[^/?#]*?\.html/;

export const threadIdFromUrl = (url: string): number | null => {
  const m = url.match(SEO_THREAD) ?? url.match(/[?&]t=(\d+)/) ?? url.match(/showthread\.php\/(\d+)/);
  return m?.[1] ? Number(m[1]) : null;
};

/** The board's folder in a vBSEO URL, e.g. "hexus-news" in /hexus-news/123-title.html. */
export const boardSlugFromUrl = (url: string): string | null => {
  const path = url.replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0] ?? '';
  const parts = path.split('/').filter(Boolean);
  const slug = parts.length >= 2 ? parts.at(-2) : undefined;
  return slug && /^[a-z0-9-]+$/.test(slug) && slug !== 'archive' ? slug : null;
};

/** "antec-care-hexus" → "Antec Care Hexus", for boards only ever seen in a URL. */
export const nameFromSlug = (slug: string): string =>
  slug
    .split('-')
    .map((w) => (w ? w[0]?.toUpperCase() + w.slice(1) : w))
    .join(' ');

const clean = (text: string): string => text.replace(/\s+/g, ' ').trim();

const parseForum = ($: cheerio.CheerioAPI, url: string): ParsedForum | null => {
  const crumbs = $('#breadcrumb li.navbit a, .breadcrumb li.navbit a')
    .toArray()
    .map((a) => ({ name: clean($(a).text()), href: $(a).attr('href') ?? '' }))
    .filter((c) => c.name && c.name !== 'Forum')
    .filter((c, i, all) => all.findIndex((x) => x.name === c.name) === i);
  const board = crumbs.at(-1);
  if (!board) {
    // Printable pages have no breadcrumb: fall back to the board's folder in the URL.
    const slug = boardSlugFromUrl(url);
    return slug ? { legacyId: null, slug, name: nameFromSlug(slug), category: null } : null;
  }
  const id = board.href.match(/[?&]f=(\d+)/)?.[1];
  const slug = board.href.match(/\/([a-z0-9-]+)\/(?:index\.html)?$/)?.[1] ?? boardSlugFromUrl(url);
  return {
    legacyId: id ? Number(id) : null,
    ...(slug ? { slug } : {}),
    name: board.name,
    category: crumbs.length > 1 ? (crumbs[0]?.name ?? null) : null,
  };
};

const pageNumbers = ($: cheerio.CheerioAPI): { page: number; pages: number } => {
  const m = $('.pagination .popupctrl, .pagination a.popupctrl')
    .first()
    .text()
    .match(/Page (\d+) of (\d+)/);
  return m ? { page: Number(m[1]), pages: Number(m[2]) } : { page: 1, pages: 1 };
};

const title = ($: cheerio.CheerioAPI): string =>
  clean(
    $('#pagetitle .threadtitle a').first().text() ||
      $('#pagetitle h1 a').first().text() ||
      stripSiteName(decodeEntities($('title').first().html() ?? '')),
  );

const bodyWithHeading = (heading: string, text: string): string =>
  heading && !/^Re:/i.test(heading) && !text.startsWith(heading) ? `${heading}\n\n${text}` : text;

const normalPost = ($: cheerio.CheerioAPI, el: Element, snapshot: string): ParsedPost | null => {
  const li = $(el);
  const id = Number(li.attr('id')?.match(/^post_(\d+)$/)?.[1]);
  const content = li.find('blockquote.postcontent').first();
  if (!id || !content.length) return null;
  const author = clean(li.find('.username_container .username').first().text()) || 'Guest';
  const memberId = li
    .find('a.username')
    .attr('href')
    ?.match(/[?&]u=(\d+)/)?.[1];
  return {
    legacyId: id,
    author,
    authorLegacyId: memberId ? Number(memberId) : null,
    postedAt: parseVbDate(clean(li.find('.postdate .date').first().text()), snapshot),
    body: bodyWithHeading(clean(li.find('h2.title').first().text()), messageToText(content.html() ?? '')),
  };
};

const printPost = ($: cheerio.CheerioAPI, el: Element, snapshot: string): ParsedPost | null => {
  const li = $(el);
  const content = li.find('.content blockquote').first();
  if (!content.length) return null;
  return {
    legacyId: null,
    author: clean(li.find('.header .username').first().text()) || 'Guest',
    authorLegacyId: null,
    postedAt: parseVbDate(clean(li.find('.header .datetime').first().text()), snapshot),
    body: bodyWithHeading(clean(li.find('.title').first().text()), messageToText(content.html() ?? '')),
  };
};

export const isVb4Page = (html: string): boolean =>
  /vBulletin 4|vbulletin4_logo|class="postbitlegacy|id="postlist"|class="postbit blockbody/.test(html);

/** Parses one vBulletin 4 thread page or printable page. `url` is the page's original address. */
export const parseVb4Page = (html: string, url: string, snapshot: string): ParseResult => {
  const $ = cheerio.load(html);
  const printable =
    /-print\.html|printthread\.php/.test(url) || $('#pagetitle .description').text() === 'Printable View';
  const items = printable
    ? $('ul#postlist > li.postbit').toArray()
    : $('ol#posts > li[id^="post_"]').toArray();
  if (items.length === 0) {
    if (
      /vb_login_username|login\.php\?do=login/.test(html) &&
      /You are not logged in|no permission/i.test(html)
    ) {
      return { kind: 'skip', reason: 'login' };
    }
    return { kind: 'skip', reason: $('#postlist, #posts').length ? 'no-posts' : 'not-a-thread' };
  }
  const threadId =
    threadIdFromUrl(url) ??
    threadIdFromUrl($('link[rel="canonical"]').attr('href') ?? '') ??
    threadIdFromUrl($('#pagetitle h1 a').attr('href') ?? '') ??
    Number($('input[name="t"]').attr('value')) ??
    null;
  if (!threadId) return { kind: 'skip', reason: 'no-thread-id' };
  const posts = items
    .map((el) => (printable ? printPost($, el, snapshot) : normalPost($, el, snapshot)))
    .filter((p): p is ParsedPost => p !== null);
  if (posts.length === 0) return { kind: 'skip', reason: 'no-posts' };
  const { page, pages } = pageNumbers($);
  return {
    kind: 'thread',
    threadId,
    title: title($) || `Thread ${threadId}`,
    forum: parseForum($, url),
    page,
    pages,
    posts,
  };
};
