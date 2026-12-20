import { describe, expect, it } from 'vitest';
import {
  type ArticleRef,
  articleFileName,
  articlePageUrls,
  articleUrl,
  fetchOrder,
  listingEnd,
  nextCursorUrl,
  parseListing,
  ukDateToUnix,
} from '../src/archive/hexusnet.ts';

const item = (path: string, title: string, date: string, thread?: number): string => `
  <li class="article"><div class="articlebox">
    <h2> <a href="${path}">${title}</a></h2>
    <a class="articleicon" href="${path}"><img src="x.png" alt="${title}" /></a>
    <p class="date">${date}</p>
    <p class="snippet">  About ${title}.  </p>
    <div class="bottom">${thread ? `<a href="https://forums.hexus.net/showthread.php?t=${thread}" class="comments">4</a>` : ''}</div>
  </div></li>`;

const LISTING = `<html><body><ul class="grid">
  ${item('/tech/news/graphics/200-new-card/', 'New card', '6 October 2021, 13:11', 425000)}
  ${item('/business/news/legal/199-court-case/', 'Court case', '5 October 2021, 09:00')}
  </ul>
  <div class="related"><div class="article"><a href="/tech/reviews/cpu/150-fast-cpu/" class="title">Fast CPU</a>
  <p class="snippet">Quick.</p></div></div>
  <a href="/tech/cat/graphics/">GRAPHICS</a>
  <a href="/tech/?end=1633424401">Older</a></body></html>`;

const ref = (id: number, section: string, type: string): ArticleRef => ({
  id,
  url: `https://hexus.net/${section}/${type}/x/${id}-y/`,
  section,
  type,
  category: 'x',
  title: '',
  snippet: '',
  date: '',
  forumThread: null,
});

describe('hexus.net articles', () => {
  it('reads every article on a listing page, with its forum thread, and the older-page link', () => {
    const page = parseListing(LISTING, 'tech');
    expect(page.next).toBe('https://hexus.net/tech/?end=1633424401');
    expect(page.articles.map((a) => [a.id, a.section, a.type, a.category])).toEqual([
      [200, 'tech', 'news', 'graphics'],
      [199, 'business', 'news', 'legal'],
      [150, 'tech', 'reviews', 'cpu'],
    ]);
    expect(page.articles[0]).toMatchObject({
      url: 'https://hexus.net/tech/news/graphics/200-new-card/',
      title: 'New card',
      snippet: 'About New card.',
      date: '6 October 2021, 13:11',
      forumThread: 425000,
    });
    expect(page.articles[1]?.forumThread).toBeNull();
    expect(listingEnd(page.next ?? '')).toBe(1633424401);
  });

  it('works out the older page from the last article when the link is missing', () => {
    const page = parseListing(LISTING.replace(/<a href="\/tech\/\?end=[^>]+>Older<\/a>/, ''), 'tech');
    expect(page.next).toBeNull();
    expect(nextCursorUrl('tech', page.articles)).toBe('https://hexus.net/tech/?end=1633420801');
    expect(nextCursorUrl('tech', [])).toBeNull();
  });

  it('turns listing dates (UK time) into unix seconds, summer and winter', () => {
    expect(ukDateToUnix('6 October 2021, 13:11')).toBe(1633522260); // BST
    expect(ukDateToUnix('5 January 2005, 09:30')).toBe(1104917400); // GMT
    expect(ukDateToUnix('yesterday')).toBeNull();
  });

  it('recognises article URLs only', () => {
    expect(articleUrl('https://HEXUS.net/tech/Reviews/graphics/148529-Sapphire/')).toBe(
      'https://hexus.net/tech/reviews/graphics/148529-sapphire/',
    );
    expect(articleUrl('/tech/cat/graphics/')).toBeNull();
    expect(articleUrl('/tech/?end=1')).toBeNull();
  });

  it('finds the later pages of a long review from its page menu', () => {
    const url = 'https://hexus.net/tech/reviews/graphics/148529-pulse/';
    const html = `<select><option value="">Page Jump:</option>
      <option value="/tech/reviews/graphics/148529-pulse/">1 - Introduction</option>
      <option value="/tech/reviews/graphics/148529-pulse/?page=3">3</option>
      <option value="/tech/reviews/graphics/148529-pulse/?page=2">2</option>
      <option value="/tech/reviews/graphics/999-other/?page=2">other</option></select>`;
    expect(articlePageUrls(html, url)).toEqual([`${url}?page=2`, `${url}?page=3`]);
    expect(articleFileName(`${url}?page=3`)).toBe('148529-p3.html.gz');
    expect(articleFileName(url)).toBe('148529-p1.html.gz');
  });

  it('fetches tech first, news before reviews, newest first', () => {
    const order = [
      ref(5, 'gaming', 'news'),
      ref(1, 'tech', 'reviews'),
      ref(2, 'tech', 'news'),
      ref(9, 'tech', 'news'),
      ref(3, 'tech', 'items'),
    ]
      .sort(fetchOrder)
      .map((a) => a.id);
    expect(order).toEqual([9, 2, 1, 3, 5]);
  });
});
