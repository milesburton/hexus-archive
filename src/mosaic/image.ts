import sharp from 'sharp';
import type { ImageInfo } from './select.ts';

/**
 * Pixel work for the background mosaic, all through sharp. Inputs are pictures from the open
 * web, so every read is limited in size and an unreadable file is reported, never thrown.
 */

const LIMIT_PIXELS = 40_000_000;

const open = (input: string | Buffer) =>
  sharp(input, { limitInputPixels: LIMIT_PIXELS, failOn: 'error', animated: false });

/** Size, format, difference hash and contrast of a picture, or null if it cannot be read. */
export const inspect = async (path: string, bytes: number): Promise<ImageInfo | null> => {
  try {
    const meta = await open(path).metadata();
    if (!meta.width || !meta.height || !meta.format) return null;
    // dHash: a 9x8 grey thumbnail, one bit per pixel brighter than its right-hand neighbour.
    const grey = await open(path).rotate().greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
    let hash = 0n;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        hash = (hash << 1n) | ((grey[y * 9 + x] ?? 0) > (grey[y * 9 + x + 1] ?? 0) ? 1n : 0n);
      }
    }
    const stats = await open(path).greyscale().stats();
    return {
      file: path.split('/').at(-1) ?? path,
      width: meta.width,
      height: meta.height,
      format: meta.format,
      bytes,
      dhash: hash.toString(16).padStart(16, '0'),
      contrast: stats.channels[0]?.stdev ?? 0,
    };
  } catch {
    return null;
  }
};

/** A square tile from the middle of a picture (EXIF rotation applied, metadata dropped). */
export const tile = (path: string, size: number): Promise<Buffer> =>
  open(path)
    .rotate()
    .resize(size, size, { fit: 'cover', position: 'attention' })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();

/**
 * The background: tiles in a grid, desaturated and darkened so the site's panels stay readable
 * over it. `tiles` are JPEG buffers `size` pixels square, laid out row by row.
 */
export const compose = async (
  tiles: readonly Buffer[],
  cols: number,
  rows: number,
  size: number,
): Promise<Buffer> => {
  const canvas = sharp({
    create: { width: cols * size, height: rows * size, channels: 3, background: '#0f2238' },
  });
  const grid = await canvas
    .composite(
      tiles.map((input, i) => ({ input, left: (i % cols) * size, top: Math.floor(i / cols) * size })),
    )
    .png()
    .toBuffer();
  return sharp(grid)
    .modulate({ saturation: 0.45, brightness: 0.55 })
    .tint('#3a6598')
    .jpeg({ quality: 70, mozjpeg: true, progressive: true })
    .toBuffer();
};

/** A numbered contact sheet for reviewing candidates by eye. */
export const contactSheet = async (
  entries: readonly { readonly path: string; readonly label: string }[],
  cols: number,
  size: number,
): Promise<Buffer> => {
  const label = 18;
  const rows = Math.ceil(entries.length / cols);
  const cells = await Promise.all(
    entries.map(async ({ path, label: text }, i) => {
      const left = (i % cols) * size;
      const top = Math.floor(i / cols) * (size + label);
      const picture = await open(path)
        .rotate()
        .resize(size, size, { fit: 'contain', background: '#222' })
        .png()
        .toBuffer()
        .catch(() => null);
      const caption = Buffer.from(
        `<svg width="${size}" height="${label}"><rect width="100%" height="100%" fill="#000"/>` +
          `<text x="4" y="14" font-family="sans-serif" font-size="13" fill="#ffbf47">${text}</text></svg>`,
      );
      return [...(picture ? [{ input: picture, left, top }] : []), { input: caption, left, top: top + size }];
    }),
  );
  return sharp({
    create: { width: cols * size, height: rows * (size + label), channels: 3, background: '#111' },
  })
    .composite(cells.flat())
    .jpeg({ quality: 80 })
    .toBuffer();
};
