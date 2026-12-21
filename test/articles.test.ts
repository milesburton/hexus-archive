import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { toNewArticle } from '../src/archive/hexusnet.ts';
import { importPage } from '../src/archive/importer.ts';
import {
  articleForThread,
  articleYears,
  categoryLabel,
  listArticles,
  type NewArticle,
  upsertArticles,
} from '../src/articles.ts';
import type { Db } from '../src/db.ts';
import { makeApp } from './helpers.ts';

const article = (id: number, over: Partial<NewArticle> = {}): NewArticle => ({
  id,
  url: `https://hexus.net/tech/news/graphics/${id}-story-${id}/`,
  section: 'tech',
  type: 'news',
  category: 'graphics',
  title: `Story ${id}`,
  summary: `Summary of story ${id}`,
  publishedAt: 1_600_000_000 + id,
  forumThread: null,
  ...over,
});

const all = { section: null, type: null, year: null, q: '' };

let db: Db;
let app: ReturnType<typeof makeApp>['app'];
let threadId: number;

beforeAll(() => {
  ({ db, app } = makeApp());
  importPage(
    db,
    {
      kind: 'thread',
      threadId: 425426,
      title: 'Cheer up comments',
      forum: { legacyId: 9, name: 'News comments', category: 'Hexus.net archive' },
      page: 1,
      pages: 1,
      posts: [{ legacyId: 1, author: 'Reader', authorLegacyId: null, postedAt: 1_635_771_600, body: 'Bye' }],
    },
    'http://source',
    null,
  );
  threadId = (db.prepare('SELECT id FROM threads WHERE legacy_id = 425426').get() as { id: number }).id;
  upsertArticles(db, [
    article(1, { title: 'Intel 100% faster_ever', publishedAt: Date.UTC(2005, 5, 1) / 1000 }),
    article(2, { section: 'gaming', type: 'reviews', category: 'pc' }),
    article(3, {
      title: 'Cheer up! It’s not the end of the world…',
      category: 'industry',
      publishedAt: Date.UTC(2021, 10, 1, 13) / 1000,
      forumThread: 425426,
    }),
  ]);
});

describe('articles', () => {
  it('labels categories readably', () => {
    expect(categoryLabel('graphics')).toBe('Graphics');
    expect(categoryLabel('general-business')).toBe('General business');
    expect(categoryLabel('cpu')).toBe('CPU');
  });

  it('turns a listed article into a row with its UK time', () => {
    const ref = {
      id: 148580,
      url: 'https://hexus.net/tech/news/industry/148580-cheer-up-its-end-world/',
      section: 'tech',
      type: 'news',
      category: 'industry',
      title: 'Cheer up!',
      snippet: 'The times they are a changing',
      date: '1 November 2021, 13:00',
      forumThread: 425426,
    };
    const row = toNewArticle(ref);
    expect(row).toMatchObject({
      summary: 'The times they are a changing',
      publishedAt: Date.UTC(2021, 10, 1, 13) / 1000,
    });
    expect(toNewArticle({ ...ref, date: '' })).toBeNull();
  });

  it('writes only new or changed rows', () => {
    expect(upsertArticles(db, [article(2, { section: 'gaming', type: 'reviews', category: 'pc' })])).toBe(0);
    expect(upsertArticles(db, [article(4)])).toBe(1);
    expect(upsertArticles(db, [article(4, { title: 'Renamed' })])).toBe(1);
    db.prepare('DELETE FROM articles WHERE id = 4').run();
  });

  it('filters by section, kind, year and headline words, newest first', () => {
    expect(listArticles(db, all, 1).items.map((a) => a.id)).toEqual([3, 2, 1]);
    expect(listArticles(db, { ...all, section: 'gaming' }, 1).items.map((a) => a.id)).toEqual([2]);
    expect(listArticles(db, { ...all, type: 'news' }, 1).items.map((a) => a.id)).toEqual([3, 1]);
    expect(listArticles(db, { ...all, year: 2005 }, 1).items.map((a) => a.id)).toEqual([1]);
    expect(listArticles(db, { ...all, q: 'intel 100%' }, 1).total).toBe(1);
    expect(listArticles(db, { ...all, q: '1%' }, 1).total).toBe(0);
    expect(listArticles(db, { ...all, q: 'faster_' }, 1).total).toBe(1);
    expect(articleYears(db)).toEqual([2021, 2020, 2005]);
  });

  it('links an article to our copy of its forum thread, and back', () => {
    const items = listArticles(db, all, 1).items;
    expect(items.find((a) => a.id === 3)?.thread_id).toBe(threadId);
    expect(items.find((a) => a.id === 1)?.thread_id).toBeNull();
    expect(articleForThread(db, 425426)?.id).toBe(3);
    expect(articleForThread(db, null)).toBeUndefined();
  });

  it('shows headlines, summaries and links on /news, and ignores unknown filters', async () => {
    const res = await request(app).get('/news?section=nope&type=nope&year=1066');
    expect(res.status).toBe(200);
    expect(res.text).toContain('hexus.net news and reviews (3)');
    expect(res.text).toContain('Summary of story 2');
    expect(res.text).toContain(
      'href="https://web.archive.org/web/2021/https://hexus.net/tech/news/graphics/1-story-1/"',
    );
    expect(res.text).toContain(`href="/thread/${threadId}"`);
    const gaming = await request(app).get('/news?section=gaming');
    expect(gaming.text).toContain('hexus.net gaming news and reviews (1)');
    expect(gaming.text).toContain('Gaming › Reviews › PC');
  });

  it('points a comment thread at its article', async () => {
    const res = await request(app).get(`/thread/${threadId}`);
    expect(res.text).toContain('comments on the hexus.net article');
    expect(res.text).toContain('href="https://hexus.net/tech/news/graphics/3-story-3/"');
  });
});
