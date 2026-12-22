import type { Db } from '../db.ts';
import { now } from '../db.ts';

/** A picture in the background mosaic, without its image bytes. */
export type Tile = {
  readonly id: number;
  readonly sha: string;
  readonly legacy_post_id: number;
  readonly post_id: number | null;
  readonly src: string;
  readonly hidden_at: number | null;
};

export type NewTile = {
  readonly sha: string;
  readonly legacyPostId: number;
  readonly src: string;
  readonly thumb: Buffer;
};

const COLUMNS = 'id, sha, legacy_post_id, post_id, src, hidden_at';

/** Adds a tile, linked to the recovered post it came from when that post is here. False if it was already added. */
export const addTile = (db: Db, tile: NewTile): boolean =>
  db
    .prepare(
      `INSERT INTO mosaic_tiles (sha, legacy_post_id, post_id, src, thumb, added_at)
       VALUES (?, ?, (SELECT id FROM posts WHERE legacy_id = ? AND deleted_at IS NULL LIMIT 1), ?, ?, ?)
       ON CONFLICT (sha) DO NOTHING`,
    )
    .run(tile.sha, tile.legacyPostId, tile.legacyPostId, tile.src, tile.thumb, now()).changes === 1;

/** Tiles in the order they were added; hidden ones only when asked for (staff see them to undo). */
export const listTiles = (db: Db, includeHidden = false): Tile[] =>
  db
    .prepare(
      `SELECT ${COLUMNS} FROM mosaic_tiles ${includeHidden ? '' : 'WHERE hidden_at IS NULL'} ORDER BY id`,
    )
    .all() as Tile[];

export const findTile = (db: Db, id: number): Tile | undefined =>
  db.prepare(`SELECT ${COLUMNS} FROM mosaic_tiles WHERE id = ?`).get(id) as Tile | undefined;

export const tileThumb = (db: Db, id: number): Buffer | undefined =>
  (db.prepare('SELECT thumb FROM mosaic_tiles WHERE id = ?').get(id) as { thumb: Buffer } | undefined)?.thumb;

/** The thumbnails of the tiles that are showing, keyed by id. */
export const visibleThumbs = (db: Db): Map<number, Buffer> =>
  new Map(
    (
      db.prepare('SELECT id, thumb FROM mosaic_tiles WHERE hidden_at IS NULL ORDER BY id').all() as {
        id: number;
        thumb: Buffer;
      }[]
    ).map((r) => [r.id, r.thumb]),
  );

/** Hides or shows a tile. False if there is no such tile or it is already that way. */
export const setTileHidden = (db: Db, id: number, hidden: boolean, staffId: number): boolean =>
  (hidden
    ? db
        .prepare('UPDATE mosaic_tiles SET hidden_at = ?, hidden_by = ? WHERE id = ? AND hidden_at IS NULL')
        .run(now(), staffId, id)
    : db
        .prepare(
          'UPDATE mosaic_tiles SET hidden_at = NULL, hidden_by = NULL WHERE id = ? AND hidden_at IS NOT NULL',
        )
        .run(id)
  ).changes === 1;

/** Changes whenever a tile is added, hidden or shown, so the composed background can be cached against it. */
export const mosaicVersion = (db: Db): string => {
  const r = db
    .prepare(
      `SELECT count(*) AS n, coalesce(max(id), 0) AS top,
              (SELECT coalesce(group_concat(id), '') FROM (SELECT id FROM mosaic_tiles WHERE hidden_at IS NOT NULL ORDER BY id)) AS hidden
       FROM mosaic_tiles`,
    )
    .get() as { n: number; top: number; hidden: string };
  return `${r.n}-${r.top}-${r.hidden}`;
};

/**
 * Reads the review file: one line per contact sheet, "sheet: n n n", where each n is a candidate's
 * number from candidates.jsonl. Returns the numbers in order, once each.
 */
export const parseApproved = (text: string): number[] => [
  ...new Set(
    text
      .split('\n')
      .map((line) => line.replace(/#.*/, ''))
      .flatMap((line) => (line.includes(':') ? line.slice(line.indexOf(':') + 1) : line).split(/[\s,]+/))
      .filter((word) => /^\d+$/.test(word))
      .map(Number),
  ),
];
