import sharp from 'sharp';
import type { Db } from '../db.ts';
import { compose } from './image.ts';
import { gridFor, seededShuffle } from './select.ts';
import { mosaicVersion, visibleThumbs } from './tiles.ts';

/** Stored thumbnails are this many pixels square; the background draws them smaller. */
export const THUMB_PX = 120;
export const BACKGROUND_TILE_PX = 80;
/** At most this many tiles at once, so each stays big enough to see; the selection changes daily. */
export const MAX_BACKGROUND_TILES = 800;
const SEED = 2003;
const DAY_MS = 86_400_000;

/** Fills every cell of the grid, starting again from the first tile when there are too few. */
export const fillGrid = <T>(items: readonly T[], cells: number): T[] =>
  items.length === 0 ? [] : Array.from({ length: cells }, (_, i) => items[i % items.length] as T);

export type Background = { readonly body: Buffer; readonly etag: string };

/**
 * The composed background, rebuilt when tiles are added, hidden or shown and once a day (UTC),
 * when a new selection is drawn. Requests that arrive while it is being built wait for it.
 */
export const createBackground = (
  db: Db,
  { now = Date.now, maxTiles = MAX_BACKGROUND_TILES }: { now?: () => number; maxTiles?: number } = {},
) => {
  let cached: { version: string; result: Promise<Background | null> } | null = null;

  const build = async (version: string, day: number): Promise<Background | null> => {
    const thumbs = seededShuffle([...visibleThumbs(db).values()], SEED + day).slice(0, maxTiles);
    if (thumbs.length === 0) return null;
    const small = await Promise.all(
      thumbs.map((t) =>
        sharp(t).resize(BACKGROUND_TILE_PX, BACKGROUND_TILE_PX).jpeg({ quality: 85 }).toBuffer(),
      ),
    );
    const { cols, rows } = gridFor(small.length);
    const body = await compose(fillGrid(small, cols * rows), cols, rows, BACKGROUND_TILE_PX);
    return { body, etag: `"mosaic-${version}"` };
  };

  return (): Promise<Background | null> => {
    const day = Math.floor(now() / DAY_MS);
    const version = `${mosaicVersion(db)}-d${day}`;
    if (cached?.version !== version) {
      const result = build(version, day);
      cached = { version, result };
      result.catch(() => {
        if (cached?.result === result) cached = null;
      });
    }
    return cached.result;
  };
};
