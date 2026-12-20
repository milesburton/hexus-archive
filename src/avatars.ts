export const AVATAR_MAX_BYTES = 100 * 1024;
export const AVATAR_MAX_SIDE = 200;

export type ImageInfo = {
  readonly mime: 'image/png' | 'image/jpeg' | 'image/gif';
  readonly width: number;
  readonly height: number;
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const startsWith = (buf: Buffer, bytes: readonly number[]): boolean =>
  buf.length >= bytes.length && bytes.every((b, i) => buf[i] === b);

/** Size frame markers: SOF0-SOF15 except DHT (C4), JPG (C8) and DAC (CC). */
const isFrameMarker = (m: number): boolean =>
  m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

const jpegSize = (buf: Buffer): { width: number; height: number } | null => {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1] ?? 0;
    if (marker === 0xff) {
      i += 1;
    } else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2;
    } else if (isFrameMarker(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    } else {
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
};

/** The type and size of a PNG, JPEG or GIF, read from its header; null for anything else. */
export const imageInfo = (buf: Buffer): ImageInfo | null => {
  if (startsWith(buf, PNG_SIGNATURE) && buf.length >= 24 && buf.toString('latin1', 12, 16) === 'IHDR') {
    return { mime: 'image/png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (
    buf.length >= 10 &&
    (buf.toString('latin1', 0, 6) === 'GIF87a' || buf.toString('latin1', 0, 6) === 'GIF89a')
  ) {
    return { mime: 'image/gif', width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  }
  if (startsWith(buf, [0xff, 0xd8, 0xff])) {
    const size = jpegSize(buf);
    return size ? { mime: 'image/jpeg', ...size } : null;
  }
  return null;
};

export type AvatarCheck =
  { readonly ok: true; readonly info: ImageInfo } | { readonly ok: false; readonly error: string };

export const checkAvatar = (buf: Buffer): AvatarCheck => {
  if (buf.length === 0) return { ok: false, error: 'Choose a picture to upload.' };
  if (buf.length > AVATAR_MAX_BYTES)
    return { ok: false, error: 'That picture is too big. The limit is 100 KB.' };
  const info = imageInfo(buf);
  if (!info) return { ok: false, error: 'Avatars must be PNG, JPEG or GIF pictures.' };
  if (info.width < 1 || info.height < 1 || info.width > AVATAR_MAX_SIDE || info.height > AVATAR_MAX_SIDE) {
    return { ok: false, error: `Avatars can be at most ${AVATAR_MAX_SIDE} by ${AVATAR_MAX_SIDE} pixels.` };
  }
  return { ok: true, info };
};
