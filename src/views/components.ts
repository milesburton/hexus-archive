import { type Html, html } from '../html.ts';
import type { Role } from '../model.ts';

const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/London',
});

export const formatDate = (unix: number): string => DATE_FORMAT.format(new Date(unix * 1000));

const CLOCK = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/London',
});

/** "14:32", UK time, for the footer's "the time now is". */
export const clock = (unix: number): string => CLOCK.format(new Date(unix * 1000));

export const time = (unix: number | null): Html =>
  unix === null
    ? html`never`
    : html`<time datetime="${new Date(unix * 1000).toISOString()}">${formatDate(unix)}</time>`;

const MONTH_YEAR = new Intl.DateTimeFormat('en-GB', {
  month: 'short',
  year: 'numeric',
  timeZone: 'Europe/London',
});

/** "Aug 2006", for "posting since" and member lists. */
export const monthYear = (unix: number | null): string =>
  unix === null ? 'unknown' : MONTH_YEAR.format(new Date(unix * 1000));

export const plural = (n: number, word: string): string =>
  `${n.toLocaleString('en-GB')} ${word}${n === 1 ? '' : 's'}`;

export const pagination = (baseHref: string, page: number, pages: number, label: string): Html => {
  if (pages <= 1) return html``;
  const sep = baseHref.includes('?') ? '&' : '?';
  const href = (p: number): string => (p === 1 ? baseHref : `${baseHref}${sep}page=${p}`);
  const numbers = [...new Set([1, page - 2, page - 1, page, page + 1, page + 2, pages])]
    .filter((p) => p >= 1 && p <= pages)
    .sort((a, b) => a - b);
  return html`<nav class="pagination" aria-label="${label}">
    <span>Page ${page} of ${pages}</span>
    <ul>
      ${page > 1 ? html`<li><a href="${href(page - 1)}" rel="prev">Previous<span class="visually-hidden"> page</span></a></li>` : ''}
      ${numbers.map((p) =>
        p === page
          ? html`<li><span aria-current="page"><span class="visually-hidden">Page </span>${p}</span></li>`
          : html`<li><a href="${href(p)}"><span class="visually-hidden">Page </span>${p}</a></li>`,
      )}
      ${page < pages ? html`<li><a href="${href(page + 1)}" rel="next">Next<span class="visually-hidden"> page</span></a></li>` : ''}
    </ul>
  </nav>`;
};

export const roleBadge = (role: Role | null, archived: boolean): Html => {
  if (archived) return html`<span class="role role-legacy">Original Hexus member</span>`;
  if (role === 'admin') return html`<span class="role role-admin">Administrator</span>`;
  if (role === 'moderator') return html`<span class="role role-moderator">Moderator</span>`;
  return html`<span class="userrole">Member</span>`;
};

export type Rank = { readonly title: string; readonly pips: number };

const RANKS: readonly (readonly [number, string])[] = [
  [5000, 'Part of the Furniture'],
  [2000, 'Forum Veteran'],
  [500, 'Senior Member'],
  [100, 'Member'],
  [25, 'Regular'],
  [0, 'Newcomer'],
];

/** The title and pips under a name, earned by post count. */
export const rankFor = (posts: number): Rank => {
  const i = RANKS.findIndex(([min]) => posts >= min);
  const [, title] = RANKS[i] ?? [0, 'Newcomer'];
  return { title, pips: RANKS.length - i };
};

export const rankBadge = (posts: number): Html => {
  const rank = rankFor(posts);
  return html`<div class="rank">${rank.title}</div>
    <div class="pips" aria-hidden="true">${Array.from({ length: rank.pips }, () => html`<span class="pip"></span>`)}</div>`;
};

export const formError = (message: string | null | undefined): Html =>
  message ? html`<div class="error" role="alert" id="form-error">${message}</div>` : html``;

type Block = { readonly quote: boolean; readonly lines: readonly string[] };

const toBlocks = (lines: readonly string[]): readonly Block[] => {
  const start = lines.findIndex((l, i) => i > 0 && isQuote(l) !== isQuote(lines[0] ?? ''));
  const end = start === -1 ? lines.length : start;
  const head: Block = { quote: isQuote(lines[0] ?? ''), lines: lines.slice(0, end) };
  return end >= lines.length ? [head] : [head, ...toBlocks(lines.slice(end))];
};

const isQuote = (line: string): boolean => line === '>' || line.startsWith('> ');

/** Renders post text, turning runs of "> " lines into blockquotes. */
export const postBody = (body: string): Html =>
  html`${toBlocks(body.split('\n')).map((b) =>
    b.quote
      ? html`<blockquote>${b.lines.map((l) => l.slice(2)).join('\n')}</blockquote>`
      : b.lines.join('\n'),
  )}`;
