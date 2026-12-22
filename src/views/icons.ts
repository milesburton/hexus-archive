import { type Html, html, raw } from '../html.ts';

export type BoardState = 'active' | 'quiet' | 'archive';
export type ThreadState = 'active' | 'quiet' | 'hot' | 'locked' | 'sticky';

const DAY = 86_400;

/** Members: posts after their last visit are new. Guests: posts from the last day. */
export const newSince = (user: { readonly last_visit_at: number | null } | null, now: number): number =>
  user ? (user.last_visit_at ?? now) : now - DAY;

export const isUnread = (lastPostAt: number | null, since: number, readAt?: number): boolean =>
  lastPostAt !== null && lastPostAt > since && (readAt === undefined || readAt < lastPostAt);

export const boardState = (isArchive: boolean, hasNew: boolean): BoardState =>
  hasNew ? 'active' : isArchive ? 'archive' : 'quiet';

export const HOT_REPLIES = 20;

export const threadState = (
  t: { readonly is_locked: number; readonly is_sticky: number; readonly reply_count: number },
  unread: boolean,
): ThreadState =>
  t.is_locked
    ? 'locked'
    : t.is_sticky
      ? 'sticky'
      : unread
        ? 'active'
        : t.reply_count >= HOT_REPLIES
          ? 'hot'
          : 'quiet';

export const BOARD_LABELS: Readonly<Record<BoardState, string>> = {
  active: 'Contains new posts',
  quiet: 'No new posts',
  archive: 'Recovered archive board, no new posts',
};

export const THREAD_LABELS: Readonly<Record<ThreadState, string>> = {
  active: 'New posts',
  quiet: 'No new posts',
  hot: `Hot thread (${HOT_REPLIES} or more replies)`,
  locked: 'Locked thread',
  sticky: 'Pinned thread',
};

const FILLS: Readonly<Record<BoardState | ThreadState, readonly [string, string]>> = {
  active: ['#f0a030', '#a35a00'],
  quiet: ['#c9d4e1', '#5a6b7d'],
  archive: ['#d9c9a3', '#6e5a2e'],
  hot: ['#e0602a', '#8f2f00'],
  locked: ['#c9d4e1', '#5a6b7d'],
  sticky: ['#8fb3d9', '#264a75'],
};

const folder = (fill: string, stroke: string, extra = ''): string =>
  `<path d="M3 8h9l2 3h13v14H3z" fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round"/>${extra}`;

const BADGES: Partial<Record<BoardState | ThreadState, string>> = {
  archive: '<path d="M8 15h14M8 19h10" stroke="#6e5a2e" stroke-width="1.5"/>',
  hot: '<path d="M15 23c-3 0-4-2-4-4 0-3 3-4 3-7 2 2 5 4 5 7 0 2-1 4-4 4z" fill="#fff4d6"/>',
  locked:
    '<rect x="11" y="16" width="8" height="7" fill="#5a6b7d"/><path d="M12.5 16v-2a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="#5a6b7d" stroke-width="1.5"/>',
  sticky: '<path d="M15 13v6M12 19h6M15 19v4" stroke="#fff" stroke-width="2"/>',
};

/** A period-style status icon: a folder, lit when there is something new. */
export const statusIcon = (state: BoardState | ThreadState, label: string): Html => {
  const [fill, stroke] = FILLS[state];
  return html`<svg class="status-icon" viewBox="0 0 30 30" width="30" height="30" role="img" aria-label="${label}">${raw(folder(fill, stroke, BADGES[state] ?? ''))}</svg>`;
};

export const boardIcon = (state: BoardState): Html => statusIcon(state, BOARD_LABELS[state]);
export const threadIcon = (state: ThreadState): Html => statusIcon(state, THREAD_LABELS[state]);

/** Our own mark: an old CRT monitor with a speech bubble on the screen. */
const LOGO_SHAPES = `<rect x="2" y="2" width="44" height="32" rx="4" fill="#d9dfe6" stroke="#8a9bb0" stroke-width="2"/>
<rect x="7" y="6" width="34" height="24" rx="2" fill="#0f2238"/>
<path d="M13 11h22v10H22l-5 4v-4h-4z" fill="#ffb347"/>
<path d="M17 15h14M17 18h9" stroke="#0f2238" stroke-width="1.5"/>
<path d="M18 34h12l3 8H15z" fill="#b7c4d3" stroke="#8a9bb0" stroke-width="2" stroke-linejoin="round"/>`;

export const LOGO_MARK = raw(
  `<svg class="logo-mark" viewBox="0 0 48 44" width="48" height="44" aria-hidden="true" focusable="false">${LOGO_SHAPES}</svg>`,
);

/** The logo mark on its own, as the browser tab icon. */
export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 44">${LOGO_SHAPES}</svg>`;
