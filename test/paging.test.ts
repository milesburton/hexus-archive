import { describe, expect, it } from 'vitest';
import { pageWindow, parsePage } from '../src/paging.ts';

describe('parsePage', () => {
  it.each([
    ['3', 3],
    [undefined, 1],
    ['0', 1],
    ['-4', 1],
    ['abc', 1],
    [['2'], 2],
  ])('parses %o as %i', (input, expected) => {
    expect(parsePage(input)).toBe(expected);
  });
});

describe('pageWindow', () => {
  it('computes offsets', () => {
    expect(pageWindow(95, 20, 3)).toEqual({ page: 3, pages: 5, offset: 40, limit: 20 });
  });

  it('clamps to the last page and always has at least one page', () => {
    expect(pageWindow(95, 20, 99).page).toBe(5);
    expect(pageWindow(0, 20, 4)).toEqual({ page: 1, pages: 1, offset: 0, limit: 20 });
  });
});
