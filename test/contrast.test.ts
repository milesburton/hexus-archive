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
  ['#222222', '#e8e8e8', 'body text'],
  ['#1f5a8f', '#ffffff', 'links'],
  ['#1f5a8f', '#efefef', 'links on alternate rows'],
  ['#a32900', '#ffffff', 'link hover'],
  ['#555555', '#efefef', 'meta text on alternate rows'],
  ['#555555', '#f7f7f7', 'meta text on rows'],
  ['#444444', '#f0f0f0', 'breadcrumb'],
  ['#ffffff', '#b32d00', 'block headings and buttons'],
  ['#ffffff', '#8a1c00', 'block heading gradient end'],
  ['#8a1c00', '#ffffff', 'new thread button'],
  ['#eeeeee', '#2a2a2a', 'navigation tabs'],
  ['#ffffff', '#3a3a3a', 'nav search input'],
  ['#bbbbbb', '#1a1a1a', 'header tagline'],
  ['#ff6633', '#1a1a1a', 'logo accent'],
  ['#cccccc', '#2a2a2a', 'footer'],
  ['#ffffff', '#555555', 'archived badge'],
  ['#ffffff', '#1f5a8f', 'moderator badge'],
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
