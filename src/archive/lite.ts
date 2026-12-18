import * as cheerio from 'cheerio';
import {
  decodeEntities,
  messageToText,
  type ParsedForum,
  type ParsedPost,
  type ParseResult,
  parseVbDate,
} from './parse.ts';

/**
 * vBulletin's "lite" archive (/archive/index.php/t-123[-p-2].html): many posts per page with author
 * and date but no post numbers. Hexus served it from 2004 until vBulletin 4.
 */

export const isLitePage = (html: string, url: string): boolean =>
  /archive\/index\.php\/t-\d+/.test(url) || (/class="posttop"/.test(html) && /class="posttext"/.test(html));

const clean = (text: string): string => text.replace(/\s+/g, ' ').trim();

const parseForum = ($: cheerio.CheerioAPI): ParsedForum | null => {
  const crumbs = $('#navbar a[href^="f-"]')
    .toArray()
    .map((a) => ({
      id: Number(
        $(a)
          .attr('href')
          ?.match(/^f-(\d+)/)?.[1],
      ),
      name: clean($(a).text()),
    }))
    .filter((c) => c.id > 0 && c.name);
  const board = crumbs.at(-1);
  if (!board) return null;
  return {
    legacyId: board.id,
    name: board.name,
    category: crumbs.length > 1 ? (crumbs[0]?.name ?? null) : null,
  };
};

export const parseLitePage = (html: string, url: string, snapshot: string): ParseResult => {
  const $ = cheerio.load(html);
  const items = $('div.post').toArray();
  if (items.length === 0) return { kind: 'skip', reason: 'no-posts' };
  const link = $('p.largefont a').first();
  const threadId = Number(
    url.match(/\/t-(\d+)/)?.[1] ?? link.attr('href')?.match(/[?&]t=(\d+)/)?.[1] ?? Number.NaN,
  );
  if (!Number.isSafeInteger(threadId) || threadId <= 0) return { kind: 'skip', reason: 'no-thread-id' };
  const posts = items
    .map((el): ParsedPost | null => {
      const post = $(el);
      const text = post.find('.posttext').first();
      if (!text.length) return null;
      return {
        legacyId: null,
        author: clean(post.find('.posttop .username').first().text()) || 'Guest',
        authorLegacyId: null,
        postedAt: parseVbDate(clean(post.find('.posttop .date').first().text()), snapshot),
        body: messageToText(text.html() ?? ''),
      };
    })
    .filter((p): p is ParsedPost => p !== null);
  if (posts.length === 0) return { kind: 'skip', reason: 'no-posts' };
  const page = Number(url.match(/\/t-\d+-p-(\d+)\.html/)?.[1] ?? 1);
  const pageLinks = $('#pagenumbers a, .pagenumbers a')
    .toArray()
    .map((a) =>
      Number(
        $(a)
          .attr('href')
          ?.match(/-p-(\d+)\.html/)?.[1] ?? 1,
      ),
    );
  return {
    kind: 'thread',
    threadId,
    title: clean(decodeEntities(link.html() ?? '')) || `Thread ${threadId}`,
    forum: parseForum($),
    page,
    pages: Math.max(page, ...pageLinks),
    posts,
  };
};
