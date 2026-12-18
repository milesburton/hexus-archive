import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { htmlToString } from '../src/html.ts';
import { formatDate, pagination, plural, postBody, roleBadge, time } from '../src/views/components.ts';

describe('pagination', () => {
  const links = (markup: string): string[] => [...markup.matchAll(/href="([^"]+)"/g)].map((m) => m[1] ?? '');

  it('renders nothing for a single page', () => {
    expect(htmlToString(pagination('/forum/1', 1, 1, 'Pages'))).toBe('');
  });

  it('links neighbours, first and last, and marks the current page', () => {
    const markup = htmlToString(pagination('/forum/1', 5, 10, 'Thread pages'));
    expect(markup).toContain('aria-label="Thread pages"');
    expect(markup).toContain('Page 5 of 10');
    expect(links(markup)).toEqual([
      '/forum/1?page=4',
      '/forum/1',
      '/forum/1?page=3',
      '/forum/1?page=4',
      '/forum/1?page=6',
      '/forum/1?page=7',
      '/forum/1?page=10',
      '/forum/1?page=6',
    ]);
    expect(markup).toMatch(/aria-current="page"><span class="visually-hidden">Page <\/span>5/);
  });

  it('appends to existing query strings and omits previous on page one', () => {
    const markup = htmlToString(pagination('/search?q=gpu', 1, 2, 'Result pages'));
    expect(links(markup)).toEqual(['/search?q=gpu&amp;page=2', '/search?q=gpu&amp;page=2']);
    expect(markup).not.toContain('rel="prev"');
  });
});

describe('formatting', () => {
  it('formats dates in UK style and London time', () => {
    expect(formatDate(1_120_000_000)).toBe('29 Jun 2005, 00:06');
    expect(htmlToString(time(0))).toContain('datetime="1970-01-01T00:00:00.000Z"');
    expect(htmlToString(time(null))).toBe('never');
  });

  it('pluralises with grouping', () => {
    expect([plural(1, 'post'), plural(12345, 'post')]).toEqual(['1 post', '12,345 posts']);
  });

  it('labels roles and recovered members', () => {
    expect(htmlToString(roleBadge('admin', false))).toContain('Administrator');
    expect(htmlToString(roleBadge('moderator', false))).toContain('Moderator');
    expect(htmlToString(roleBadge('member', false))).toContain('Member');
    expect(htmlToString(roleBadge(null, true))).toContain('Original Hexus member');
  });
});

describe('loadConfig', () => {
  it('reads the environment with safe defaults', () => {
    expect(loadConfig({ PORT: '3005', DB_PATH: '/x.db', NODE_ENV: 'production' })).toMatchObject({
      port: 3005,
      dbPath: '/x.db',
      production: true,
    });
    expect(loadConfig({})).toMatchObject({
      port: 3000,
      production: false,
      trustProxy: 'loopback',
    });
  });
});

describe('postBody', () => {
  it('turns quoted lines into escaped blockquotes', () => {
    expect(htmlToString(postBody('Hi\n> Bob wrote:\n> <b>yes</b>\n>\nback'))).toBe(
      'Hi<blockquote>Bob wrote:\n&lt;b&gt;yes&lt;/b&gt;\n</blockquote>back',
    );
    expect(htmlToString(postBody('plain'))).toBe('plain');
  });
});
