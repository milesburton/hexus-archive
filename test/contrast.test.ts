import { describe, expect, it } from 'vitest';

const luminance = (hex: string): number => {
  const [r = 0, g = 0, b = 0] = (hex.match(/[0-9a-f]{2}/gi) ?? []).map((h) => {
    const c = Number.parseInt(h, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const ratio = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

// Text colour, background colour, where it is used (from src/views/css.ts).
const PAIRS: readonly (readonly [string, string, string])[] = [
  ['#1b2b3c', '#eef2f6', 'body text on the page'],
  ['#1b2b3c', '#f5f7fa', 'text on rows and blocks'],
  ['#1b2b3c', '#e8eef5', 'text on alternate rows'],
  ['#1b4f8a', '#f5f7fa', 'links'],
  ['#1b4f8a', '#e8eef5', 'links on alternate rows'],
  ['#1b4f8a', '#c9d4e1', 'inactive member tabs'],
  ['#b34700', '#f5f7fa', 'link hover'],
  ['#4a5866', '#f5f7fa', 'meta text on rows'],
  ['#4a5866', '#e8eef5', 'meta text on alternate rows'],
  ['#4a5866', '#dfe6ee', 'meta text on column headings'],
  ['#1b2b3c', '#dfe6ee', 'column headings, gradient top'],
  ['#1b2b3c', '#c9d4e1', 'column headings, gradient end'],
  ['#ffffff', '#3a6598', 'block headings and nav tabs, gradient top'],
  ['#ffffff', '#264a75', 'block headings and nav tabs, gradient end'],
  ['#ffffff', '#1d3d5e', 'nav tab hover'],
  ['#1b2b3c', '#eef2f6', 'current nav tab'],
  ['#ffffff', '#b34700', 'buttons, gradient top'],
  ['#ffffff', '#8f3900', 'buttons, gradient end, admin badge'],
  ['#ffffff', '#16324f', 'logo, header top'],
  ['#c5d3e2', '#16324f', 'tagline, header top'],
  ['#c5d3e2', '#0f2238', 'tagline, header end'],
  ['#dfe8f2', '#16324f', 'header text and quick login labels'],
  ['#ffb347', '#16324f', 'header links'],
  ['#ffb347', '#0f2238', 'header links, header end'],
  ['#c5d3e2', '#264a75', 'footer text'],
  ['#c5d3e2', '#1d3d5e', 'footer text, gradient end'],
  ['#ffffff', '#5a6b7d', 'archived badge'],
  ['#ffffff', '#2e6b3a', 'moderator badge'],
  ['#ffffff', '#1b4f8a', 'current page number'],
  ['#8f3900', '#f5f7fa', 'administrators in who is online'],
  ['#2e6b3a', '#f5f7fa', 'moderators in who is online'],
  ['#a32900', '#fff0f0', 'form errors'],
  ['#333333', '#fffbe6', 'notices'],
  ['#143d14', '#eef8ee', 'success messages'],
  ['#0b0c0c', '#ffbf47', 'skip link and focus'],
  ['#000000', '#ffe08a', 'search highlights'],
];

describe('colour contrast (WCAG 2.2 AA, 4.5:1 for text)', () => {
  it.each(PAIRS)('%s on %s (%s)', (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('measures known ratios correctly', () => {
    expect(ratio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(ratio('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
  });
});
