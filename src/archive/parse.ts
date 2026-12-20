import * as cheerio from 'cheerio';
import type { AnyNode, Element } from 'domhandler';

export type ParsedPost = {
  /** The original post number, or null where the page does not show it (printable and lite pages). */
  readonly legacyId: number | null;
  readonly author: string;
  readonly authorLegacyId: number | null;
  readonly postedAt: number | null;
  readonly body: string;
};

export type ParsedForum = {
  /** Board number where the page shows it; vBSEO pages only show a slug. */
  readonly legacyId: number | null;
  readonly slug?: string;
  readonly name: string;
  readonly category: string | null;
};

export type ParsedThread = {
  readonly kind: 'thread';
  readonly threadId: number;
  readonly title: string;
  readonly forum: ParsedForum | null;
  readonly page: number;
  readonly pages: number;
  readonly posts: readonly ParsedPost[];
};

export type ParseResult =
  | ParsedThread
  | { readonly kind: 'skip'; readonly reason: 'login' | 'no-posts' | 'no-thread-id' | 'not-a-thread' };

// Dates

const offsetMinutes = (utcMs: number): number => {
  const name =
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', timeZoneName: 'shortOffset' })
      .formatToParts(new Date(utcMs))
      .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const m = name.match(/GMT([+-]\d+)(?::(\d+))?/);
  return m ? Number(m[1]) * 60 + Math.sign(Number(m[1])) * Number(m[2] ?? 0) : 0;
};

/** Converts a wall-clock time in London (the forum's time zone) to Unix seconds. */
export const londonToUnix = (y: number, mo: number, d: number, h: number, mi: number): number => {
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  return Math.floor((asUtc - offsetMinutes(asUtc) * 60_000) / 1000);
};

const to24 = (hour: number, meridiem: string | undefined): number => {
  const m = meridiem?.toUpperCase();
  if (m === 'PM' && hour < 12) return hour + 12;
  if (m === 'AM' && hour === 12) return 0;
  return hour;
};

/** Parses vBulletin dates such as "19-12-2004, 08:44 PM", "Today, 10:15 AM" or "Yesterday, 23:05". */
export const parseVbDate = (text: string, snapshot: string): number | null => {
  const full = text.match(/(\d{1,2})-(\d{1,2})-(\d{4}),?\s+(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (full) {
    const [, d, mo, y, h, mi, ampm] = full;
    return londonToUnix(Number(y), Number(mo), Number(d), to24(Number(h), ampm), Number(mi));
  }
  const relative = text.match(/(Today|Yesterday),?\s+(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!relative || !/^\d{14}$/.test(snapshot)) return null;
  const [, day, h, mi, ampm] = relative;
  const taken = Date.UTC(
    +snapshot.slice(0, 4),
    +snapshot.slice(4, 6) - 1,
    +snapshot.slice(6, 8),
    +snapshot.slice(8, 10),
  );
  const local = new Date(
    taken + offsetMinutes(taken) * 60_000 - (day?.toLowerCase() === 'yesterday' ? 86_400_000 : 0),
  );
  return londonToUnix(
    local.getUTCFullYear(),
    local.getUTCMonth() + 1,
    local.getUTCDate(),
    to24(Number(h), ampm),
    Number(mi),
  );
};

// Message HTML to text

const BLOCKS = new Set([
  'div',
  'p',
  'li',
  'tr',
  'table',
  'blockquote',
  'pre',
  'ul',
  'ol',
  'h1',
  'h2',
  'h3',
  'h4',
]);

/** Marks code lines whose leading spaces must survive whitespace clean-up. */
const KEEP = '\u0001';

const isTag = (node: AnyNode): node is Element => node.type === 'tag';

const quoteLines = (text: string): string =>
  text
    .split('\n')
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n');

const nodeText = ($: cheerio.CheerioAPI, node: AnyNode): string => {
  if (node.type === 'text') return (node as unknown as { data: string }).data.replace(/\s+/g, ' ');
  if (!isTag(node)) return '';
  const el = $(node);
  const name = node.name.toLowerCase();
  const inner = (): string =>
    el
      .contents()
      .toArray()
      .map((child) => nodeText($, child))
      .join('');

  if (name === 'br') return '\n';
  if (name === 'script' || name === 'style') return '';
  if (name === 'img') {
    const alt = el.attr('alt')?.trim();
    const src = el.attr('src') ?? '';
    if (/smilies|smiley/i.test(src)) return alt ? ` ${alt} ` : '';
    return alt ? `[image: ${alt}]` : '[image]';
  }
  if (name === 'a') {
    const text = inner().trim();
    const href = el.attr('href') ?? '';
    return /^https?:\/\//.test(href) && !text.includes(href) && href !== `http://${text}`
      ? `${text} (${href})`
      : text;
  }
  if (name === 'div' && el.hasClass('bbcode_container')) return vb4Box($, el);
  const label = el.children('div.smallfont').first().text().trim();
  if (
    name === 'div' &&
    (label === 'Quote:' || label === 'Code:' || label === 'PHP Code:' || label === 'HTML Code:')
  ) {
    const box = el.find('td').first();
    const by = box
      .find('div')
      .first()
      .text()
      .match(/Originally Posted by\s+(.+)/)?.[1]
      ?.trim();
    if (label === 'Quote:') {
      const content = box.find('div[style*="italic"]').first();
      const body = toText($, (content.length ? content : box).contents().toArray());
      return `\n\n${quoteLines(by ? `${by} wrote:\n${body}` : body)}\n\n`;
    }
    const code = el
      .find('pre, td')
      .first()
      .text()
      .replace(/\r/g, '')
      .replace(/^\n+|\s+$/g, '');
    return `\n\n${label}\n${code
      .split('\n')
      .map((line) => `${KEEP}${line}`)
      .join('\n')}\n\n`;
  }
  const text = inner();
  return BLOCKS.has(name) ? `\n${text}\n` : text;
};

/** vBulletin 4 quote and code boxes, on normal and printable pages. */
const vb4Box = ($: cheerio.CheerioAPI, el: cheerio.Cheerio<Element>): string => {
  const code = el.find('pre').first();
  if (code.length) {
    const label = el.find('.bbcode_description').first().text().trim() || 'Code:';
    const lines = code
      .text()
      .replace(/\r/g, '')
      .replace(/^\n+|\s+$/g, '');
    return `\n\n${label}\n${lines
      .split('\n')
      .map((line) => `${KEEP}${line}`)
      .join('\n')}\n\n`;
  }
  const by = el.find('.bbcode_postedby strong, strong').first().text().trim();
  const hasBy = /Originally Posted by/i.test(el.text()) && by.length > 0;
  const message = el.find('.message').first();
  const content = message.length ? message : el.find('.quote_container').first();
  const target = content.length ? content : el;
  const body = toText(
    $,
    target
      .contents()
      .toArray()
      .filter((n) => !(isTag(n) && $(n).is('.bbcode_quote_container, .bbcode_description'))),
  );
  return `\n\n${quoteLines(hasBy ? `${by} wrote:\n${body}` : body)}\n\n`;
};

const toText = ($: cheerio.CheerioAPI, nodes: readonly AnyNode[]): string =>
  nodes
    .map((n) => nodeText($, n))
    .join('')
    .split('\n')
    .map((line) => (line.startsWith(KEEP) ? line.slice(1).trimEnd() : line.replace(/[ \t]+/g, ' ').trim()))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export const messageToText = (fragment: string): string => {
  const $ = cheerio.load(`<div id="m">${fragment}</div>`);
  return toText($, $('#m').contents().toArray());
};

// Pages

export const decodeEntities = (text: string): string => cheerio.load(`<p>${text}</p>`)('p').text();

const SITE_PREFIX = /^\s*HEXUS\.community\s*-\s*/i;
const SITE_SUFFIX = /\s+-\s+HEXUS\.community discussion forums\s*$/i;

/** A thread title from a page's <title>, without the site's name before or after it. */
export const stripSiteName = (title: string): string =>
  title.replace(SITE_PREFIX, '').replace(SITE_SUFFIX, '').trim();

const findThreadId = (html: string): number | null => {
  const m =
    html.match(/(?:showthread|printthread)\.php\?[^"'>]*?\bt=(\d+)/) ??
    html.match(/newreply\.php\?[^"'>]*?\bdo=newreply[^"'>]*?\bt=(\d+)/) ??
    html.match(/archive\/index\.php\/t-(\d+)/);
  return m?.[1] ? Number(m[1]) : null;
};

const parseForum = ($: cheerio.CheerioAPI): ParsedForum | null => {
  const crumbs = $('span.navbar a[href*="forumdisplay.php"]')
    .toArray()
    .map((a) => ({
      id: $(a)
        .attr('href')
        ?.match(/[?&;]f=(\d+)/)?.[1],
      name: $(a).text().trim(),
    }))
    .filter((c): c is { id: string; name: string } => Boolean(c.id && c.name));
  const seen = crumbs.filter((c, i) => crumbs.findIndex((x) => x.id === c.id) === i);
  const last = seen.at(-1);
  if (!last) return null;
  return {
    legacyId: Number(last.id),
    name: last.name,
    category: seen.length > 1 ? (seen[0]?.name ?? null) : null,
  };
};

const between = (text: string, start: string, end: string): string | null => {
  const i = text.indexOf(start);
  if (i < 0) return null;
  const j = text.indexOf(end, i + start.length);
  return j < 0 ? null : text.slice(i + start.length, j);
};

const parsePostChunk = (id: number, chunk: string, snapshot: string): ParsedPost | null => {
  const message =
    between(chunk, '<!-- message -->', '<!-- / message -->') ??
    chunk.match(
      new RegExp(`<div id="post_message_${id}"[^>]*>([\\s\\S]*?)</div>\\s*<!-- / message -->`),
    )?.[1] ??
    null;
  if (message === null) return null;
  const menu = chunk.match(new RegExp(`id="postmenu_${id}"[^>]*>([\\s\\S]*?)</div>`))?.[1] ?? '';
  const $menu = cheerio.load(`<div>${menu}</div>`);
  const authorLink = $menu('a[href*="member.php"]').first();
  const author =
    (authorLink.length ? authorLink.text() : $menu.text()).replace(/\s+/g, ' ').trim() || 'Guest';
  const authorId = authorLink.attr('href')?.match(/[?&;]u=(\d+)/)?.[1];
  const dateText = cheerio.load(chunk.slice(0, chunk.indexOf('</td>') + 5)).text();
  const title = between(chunk, '<!-- icon and title -->', '<!-- / icon and title -->');
  const heading = title ? cheerio.load(title)('strong').first().text().trim() : '';
  const text = messageToText(message);
  return {
    legacyId: id,
    author,
    authorLegacyId: authorId ? Number(authorId) : null,
    postedAt: parseVbDate(dateText, snapshot),
    body: heading && !text.startsWith(heading) ? `${heading}\n\n${text}` : text,
  };
};

/** Parses one saved vBulletin 3 thread page from forums.hexus.net. */
export const parseThreadPage = (html: string, snapshot: string): ParseResult => {
  const anchors = [...html.matchAll(/<a name="post(\d+)">/g)];
  if (anchors.length === 0) {
    return {
      kind: 'skip',
      reason: /vb_login_username|not logged in|login\.php\?do=login/i.test(html) ? 'login' : 'no-posts',
    };
  }
  const threadId = findThreadId(html);
  if (threadId === null) return { kind: 'skip', reason: 'no-thread-id' };
  const $ = cheerio.load(html);
  const posts = anchors
    .map((m, i) => {
      const start = m.index ?? 0;
      const end = anchors[i + 1]?.index ?? html.length;
      return parsePostChunk(Number(m[1]), html.slice(start, end), snapshot);
    })
    .filter((p): p is ParsedPost => p !== null);
  if (posts.length === 0) return { kind: 'skip', reason: 'no-posts' };
  const pageText = $('td.vbmenu_control')
    .text()
    .match(/Page (\d+) of (\d+)/);
  const title = stripSiteName(decodeEntities($('title').first().html() ?? ''));
  return {
    kind: 'thread',
    threadId,
    title: title || `Thread ${threadId}`,
    forum: parseForum($),
    page: pageText ? Number(pageText[1]) : 1,
    pages: pageText ? Number(pageText[2]) : 1,
    posts,
  };
};

/** Old pages were usually windows-1252; honour a declared charset when there is one. */
export const decodePage = (bytes: Uint8Array): string => {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048));
  const charset = head.match(/charset=["']?([\w-]+)/i)?.[1]?.toLowerCase() ?? 'windows-1252';
  const label = charset === 'iso-8859-1' ? 'windows-1252' : charset;
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
};
