import sharp from 'sharp';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { BACKGROUND_TILE_PX, createBackground, fillGrid, THUMB_PX } from '../src/mosaic/background.ts';
import {
  dedupe,
  gridFor,
  hamming,
  type ImageInfo,
  rejectionOf,
  seededShuffle,
} from '../src/mosaic/select.ts';
import { addTile, listTiles, mosaicVersion, parseApproved, setTileHidden } from '../src/mosaic/tiles.ts';
import { createThread, findUserByName } from '../src/repo.ts';
import { addUser, loginAs, makeApp, post } from './helpers.ts';

const square = (r: number, g: number, b: number): Promise<Buffer> =>
  sharp({ create: { width: THUMB_PX, height: THUMB_PX, channels: 3, background: { r, g, b } } })
    .jpeg()
    .toBuffer();

const addSquares = async (db: Db, count: number, legacyPostId = 999_999) => {
  for (let i = 0; i < count; i++) {
    addTile(db, {
      sha: `sha-${i}`,
      legacyPostId,
      src: `http://example.com/${i}.jpg`,
      thumb: await square(40 * i, 200, 255 - 40 * i),
    });
  }
};

const info = (over: Partial<ImageInfo> = {}): ImageInfo => ({
  file: 'a.jpg',
  width: 640,
  height: 480,
  format: 'jpeg',
  bytes: 50_000,
  dhash: '0f0f0f0f0f0f0f0f',
  contrast: 50,
  ...over,
});

describe('choosing pictures', () => {
  const ok = { src: 'http://example.com/car.jpg', postId: '1', status: 'ok', file: 'a.jpg' };

  it('keeps fetched photos of a sensible size and shape', () => {
    expect(rejectionOf(ok, info())).toBeNull();
  });

  it('drops what was not fetched, placeholder hosts, and small, odd or flat pictures', () => {
    expect(rejectionOf({ ...ok, status: 'dead' }, info())).toBe('not-fetched');
    expect(rejectionOf(ok, null)).toBe('not-fetched');
    expect(rejectionOf({ ...ok, src: 'http://i12.photobucket.com/x.jpg' }, info())).toBe('placeholder-host');
    expect(rejectionOf({ ...ok, finalUrl: 'https://tinypic.com/removed' }, info())).toBe('placeholder-host');
    expect(rejectionOf(ok, info({ format: 'svg' }))).toBe('format');
    expect(rejectionOf(ok, info({ width: 150 }))).toBe('too-small');
    expect(rejectionOf(ok, info({ width: 2000, height: 300 }))).toBe('shape');
    expect(rejectionOf(ok, info({ contrast: 3 }))).toBe('flat');
  });

  it('counts differing bits between hashes', () => {
    expect(hamming('0000000000000000', '0000000000000007')).toBe(3);
  });

  it('merges near-copies, keeping the largest, and drops pictures posted too often', () => {
    const near = { ...info({ dhash: '0f0f0f0f0f0f0f0e' }), postId: 2, src: 'b', width: 1024, height: 768 };
    const kept = dedupe([
      { ...info(), postId: 1, src: 'a' },
      near,
      { ...info({ dhash: 'f0f0f0f0f0f0f0f0' }), postId: 3, src: 'c' },
    ]);
    expect(kept.map((c) => [c.src, c.postIds])).toEqual([
      ['b', [1, 2]],
      ['c', [3]],
    ]);
    const banner = [1, 2, 3, 4].map((postId) => ({ ...info(), postId, src: 'banner' }));
    expect(dedupe(banner)).toEqual([]);
  });
});

describe('the approved list', () => {
  it('reads "sheet: numbers" lines, ignoring the sheet number, comments and repeats', () => {
    expect(parseApproved('1: 3 4 5\n2: 5 6 # 7 was a person\n\n8, 9')).toEqual([3, 4, 5, 6, 8, 9]);
  });
});

describe('the mosaic grid', () => {
  it('fills every cell, starting again when there are too few tiles', () => {
    expect(fillGrid(['a', 'b', 'c'], 7)).toEqual(['a', 'b', 'c', 'a', 'b', 'c', 'a']);
    expect(fillGrid([], 4)).toEqual([]);
  });

  it('is wider than it is tall and has room for every tile', () => {
    const { cols, rows } = gridFor(809);
    expect(cols * rows).toBeGreaterThanOrEqual(809);
    expect(cols).toBeGreaterThan(rows);
  });

  it('shuffles the same way every time for the same seed', () => {
    const items = Array.from({ length: 20 }, (_, i) => i);
    expect(seededShuffle(items, 7)).toEqual(seededShuffle(items, 7));
    expect(seededShuffle(items, 7)).not.toEqual(items);
    expect([...seededShuffle(items, 7)].sort((a, b) => a - b)).toEqual(items);
  });
});

describe('mosaic tiles', () => {
  let db: Db;
  beforeEach(() => {
    db = makeApp().db;
  });

  it('link to the recovered post they came from, and are added once', async () => {
    await addUser(db, 'alice');
    const user = findUserByName(db, 'alice');
    if (!user) throw new Error('no alice');
    const threadId = createThread(db, { forumId: 1, title: 'Camshafts', body: 'Look at these valves', user });
    db.prepare('UPDATE posts SET legacy_id = 16760 WHERE thread_id = ?').run(threadId);
    const postId = (db.prepare('SELECT id FROM posts WHERE thread_id = ?').get(threadId) as { id: number })
      .id;

    const thumb = await square(1, 2, 3);
    expect(addTile(db, { sha: 'abc', legacyPostId: 16760, src: 'http://x/v.jpg', thumb })).toBe(true);
    expect(addTile(db, { sha: 'abc', legacyPostId: 16760, src: 'http://x/v.jpg', thumb })).toBe(false);
    expect(addTile(db, { sha: 'def', legacyPostId: 1, src: 'http://x/w.jpg', thumb })).toBe(true);
    expect(listTiles(db).map((t) => t.post_id)).toEqual([postId, null]);
  });

  it('change the version when one is hidden or shown again', async () => {
    await addUser(db, 'mod', 'moderator');
    const staff = findUserByName(db, 'mod');
    if (!staff) throw new Error('no mod');
    await addSquares(db, 3);
    const [first] = listTiles(db);
    if (!first) throw new Error('no tiles');
    const before = mosaicVersion(db);
    expect(setTileHidden(db, first.id, true, staff.id)).toBe(true);
    expect(setTileHidden(db, first.id, true, staff.id)).toBe(false);
    const hidden = mosaicVersion(db);
    expect(hidden).not.toBe(before);
    expect(listTiles(db)).toHaveLength(2);
    expect(listTiles(db, true)).toHaveLength(3);
    expect(setTileHidden(db, first.id, false, staff.id)).toBe(true);
    expect(mosaicVersion(db)).toBe(before);
  });

  it('compose into one darkened picture, built once per version', async () => {
    const background = createBackground(db);
    expect(await background()).toBeNull();
    await addSquares(db, 5);
    const first = await background();
    expect(first).not.toBeNull();
    expect(await background()).toBe(first);
    const meta = await sharp(first?.body).metadata();
    const { cols, rows } = gridFor(5);
    expect(meta.format).toBe('jpeg');
    expect([meta.width, meta.height]).toEqual([cols * BACKGROUND_TILE_PX, rows * BACKGROUND_TILE_PX]);
    const { channels } = await sharp(first?.body).stats();
    expect(Math.max(...channels.map((c) => c.mean))).toBeLessThan(160);
  });

  it('show at most maxTiles, with a new selection each day', async () => {
    let clock = Date.UTC(2026, 11, 22, 12);
    const background = createBackground(db, { now: () => clock, maxTiles: 4 });
    await addSquares(db, 9);
    const today = await background();
    const meta = await sharp(today?.body).metadata();
    const { cols, rows } = gridFor(4);
    expect([meta.width, meta.height]).toEqual([cols * BACKGROUND_TILE_PX, rows * BACKGROUND_TILE_PX]);
    clock += 3_600_000;
    expect(await background()).toBe(today);
    clock += 86_400_000;
    const tomorrow = await background();
    expect(tomorrow?.etag).not.toBe(today?.etag);
    expect(tomorrow?.body.equals(today?.body ?? Buffer.alloc(0))).toBe(false);
  });
});

describe('the pictures pages', () => {
  it('serve the background, with a 404 until there are tiles and a 304 when unchanged', async () => {
    const { db, app } = makeApp();
    expect((await request(app).get('/mosaic.jpg')).status).toBe(404);
    await addSquares(db, 4);
    const res = await request(app).get('/mosaic.jpg');
    expect(res.status).toBe(200);
    expect(res.type).toBe('image/jpeg');
    expect(res.headers.etag).toBeTruthy();
    expect(
      (await request(app).get('/mosaic.jpg').set('If-None-Match', String(res.headers.etag))).status,
    ).toBe(304);
  });

  it('credit every picture, and let moderators hide one', async () => {
    const { db, app } = makeApp();
    await addUser(db, 'mod', 'moderator');
    await addSquares(db, 2);
    const [first] = listTiles(db);
    if (!first) throw new Error('no tiles');

    const page = await request(app).get('/pictures');
    expect(page.text).toContain("Pictures from members' posts");
    expect(page.text).toContain(`/pictures/tile/${first.id}.jpg`);
    expect(page.text).not.toContain('/hide');
    expect((await request(app).get(`/pictures/tile/${first.id}.jpg`)).type).toBe('image/jpeg');

    const guest = request.agent(app);
    expect((await post(guest, `/pictures/${first.id}/hide`)).status).toBe(403);

    const mod = await loginAs(app, 'mod');
    const res = await post(mod, `/pictures/${first.id}/hide`, {}, '/pictures');
    expect(res.status).toBe(303);
    expect(listTiles(db)).toHaveLength(1);
    expect((await request(app).get(`/pictures/tile/${first.id}.jpg`)).status).toBe(404);
    expect((await mod.get(`/pictures/tile/${first.id}.jpg`)).status).toBe(200);
    expect((await mod.get('/pictures')).text).toContain(`/pictures/${first.id}/show`);
    expect((await request(app).get('/pictures')).text).not.toContain(`tile-${first.id}"`);
  });

  it('are linked from the footer of every page', async () => {
    const { app } = makeApp();
    expect((await request(app).get('/')).text).toContain('<a href="/pictures">Background pictures</a>');
  });
});
