import sharp from 'sharp';
import type { Db } from '../db.ts';
import { compose } from './image.ts';
import { gridFor, seededShuffle } from './select.ts';
import { mosaicVersion, visibleThumbs } from './tiles.ts';

/** Stored thumbnails are this many pixels square; the background draws them smaller. */
export const THUMB_PX = 120;
export const BACKGROUND_TILE_PX = 80;
const SEED = 2003;

/** Fills every cell of the grid, starting again from the first tile when there are too few. */
export const fillGrid = <T>(items: readonly T[], cells: number): T[] =>
  items.length === 0 ? [] : Array.from({ length: cells }, (_, i) => items[i % items.length] as T);

export type Background = { readonly body: Buffer; readonly etag: string };

/**
 * The composed background, rebuilt only when tiles are added, hidden or shown. Requests that
 * arrive while it is being built wait for the same build.
 */
export const createBackground = (db: Db) => {
  let cached: { version: string; result: Promise<Background | null> } | null = null;

  const build = async (version: string): Promise<Background | null> => {
    const thumbs = [...visibleThumbs(db).values()];
    if (thumbs.length === 0) return null;
    const small = await Promise.all(
      thumbs.map((t) =>
        sharp(t).resize(BACKGROUND_TILE_PX, BACKGROUND_TILE_PX).jpeg({ quality: 85 }).toBuffer(),
      ),
    );
    const { cols, rows } = gridFor(small.length);
    const body = await compose(
      fillGrid(seededShuffle(small, SEED), cols * rows),
      cols,
      rows,
      BACKGROUND_TILE_PX,
    );
    return { body, etag: `"mosaic-${version}"` };
  };

  return (): Promise<Background | null> => {
    const version = mosaicVersion(db);
    if (cached?.version !== version) {
      const result = build(version);
      cached = { version, result };
      result.catch(() => {
        if (cached?.result === result) cached = null;
      });
    }
    return cached.result;
  };
};
