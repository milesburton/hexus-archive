/**
 * Choosing pictures for the background mosaic from images members posted.
 * Everything here is pure; reading files and pixels is in image.ts.
 * See docs/guides/background-mosaic.md.
 */

/** One line of the fetcher's log: where an image came from and what happened. */
export type FetchedRecord = {
  readonly src: string;
  readonly postId: string;
  readonly status: string;
  readonly file?: string;
  readonly finalUrl?: string;
};

/** What the image itself looks like, read from its pixels. */
export type ImageInfo = {
  readonly file: string;
  readonly width: number;
  readonly height: number;
  readonly format: string;
  readonly bytes: number;
  /** 64-bit difference hash as 16 hex digits: near-identical pictures have close hashes. */
  readonly dhash: string;
  /** Standard deviation of grey levels: near 0 for blank or flat placeholder images. */
  readonly contrast: number;
};

export type Candidate = ImageInfo & {
  /** Legacy Hexus post ids the picture was posted in, smallest first. */
  readonly postIds: readonly number[];
  readonly src: string;
};

export type Rejection = 'not-fetched' | 'placeholder-host' | 'format' | 'too-small' | 'shape' | 'flat';

/** Hosts that now answer every old link with a watermark or "image removed" placeholder. */
const PLACEHOLDER_HOSTS = [/(^|\.)photobucket\.com$/i, /(^|\.)tinypic\.com$/i];

const FORMATS = new Set(['jpeg', 'png', 'webp', 'gif']);

export const MIN_SIDE = 200;
const MIN_ASPECT = 0.4;
const MAX_ASPECT = 2.5;
const MIN_CONTRAST = 14;

export const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
};

export const isPlaceholderHost = (url: string): boolean => {
  const host = hostOf(url);
  return PLACEHOLDER_HOSTS.some((pattern) => pattern.test(host));
};

/** Why a fetched image is no use as a tile, or null if it may be one. */
export const rejectionOf = (record: FetchedRecord, info: ImageInfo | null): Rejection | null => {
  if (record.status !== 'ok' || !record.file || !info) return 'not-fetched';
  if (isPlaceholderHost(record.finalUrl ?? record.src) || isPlaceholderHost(record.src)) {
    return 'placeholder-host';
  }
  if (!FORMATS.has(info.format)) return 'format';
  if (Math.min(info.width, info.height) < MIN_SIDE) return 'too-small';
  const aspect = info.width / info.height;
  if (aspect < MIN_ASPECT || aspect > MAX_ASPECT) return 'shape';
  if (info.contrast < MIN_CONTRAST) return 'flat';
  return null;
};

const popcount = (x: bigint): number => {
  let n = 0;
  let v = x;
  while (v > 0n) {
    v &= v - 1n;
    n++;
  }
  return n;
};

/** Number of differing bits between two 16-hex-digit hashes. */
export const hamming = (a: string, b: string): number => popcount(BigInt(`0x${a}`) ^ BigInt(`0x${b}`));

const NEAR = 6;

/**
 * Groups near-identical pictures (resized or recompressed copies). A picture that turns up in
 * posts of several different members' threads is usually a banner, a sig image or a host's
 * placeholder, so groups seen in more than `maxPosts` posts are dropped. From each remaining
 * group the largest copy is kept, remembering every post it came from.
 */
export const dedupe = (
  items: readonly (ImageInfo & { readonly postId: number; readonly src: string })[],
  maxPosts = 3,
): readonly Candidate[] => {
  type Item = (typeof items)[number];
  const groups: { key: bigint; members: Item[] }[] = [];
  for (const item of items) {
    const key = BigInt(`0x${item.dhash}`);
    const group = groups.find((g) => popcount(g.key ^ key) <= NEAR);
    if (group) group.members.push(item);
    else groups.push({ key, members: [item] });
  }
  return groups.flatMap(({ members: group }) => {
    const postIds = [...new Set(group.map((g) => g.postId))].sort((a, b) => a - b);
    if (postIds.length > maxPosts) return [];
    const best = group.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
    const { postId: _postId, ...info } = best;
    return [{ ...info, postIds }];
  });
};

/** A deterministic shuffle, so the same tiles always lay out the same way. */
export const seededShuffle = <T>(items: readonly T[], seed: number): T[] => {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    const a = out[i] as T;
    out[i] = out[j] as T;
    out[j] = a;
  }
  return out;
};

/** Columns and rows for `count` tiles in a grid about `ratio` times wider than tall. */
export const gridFor = (count: number, ratio = 16 / 9): { cols: number; rows: number } => {
  if (count <= 0) return { cols: 0, rows: 0 };
  const cols = Math.max(1, Math.round(Math.sqrt(count * ratio)));
  return { cols, rows: Math.ceil(count / cols) };
};
