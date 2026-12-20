/** FNV-1a, enough to spread names across shapes and colours. */
const hash = (text: string): number =>
  [...text.toLowerCase()].reduce(
    (h, c) => Math.imul(h ^ (c.codePointAt(0) ?? 0), 16777619) >>> 0,
    2166136261,
  );

const SIZE = 5;
const CELL = 16;

/** Which cells of a left-right mirrored 5x5 grid are filled, from the name alone. */
export const avatarCells = (name: string): readonly (readonly [number, number])[] => {
  const h = hash(name);
  const half = Math.ceil(SIZE / 2);
  return Array.from({ length: SIZE * half }, (_, i) => [i % half, Math.floor(i / half)] as const)
    .filter((_, i) => (h >>> i) & 1)
    .flatMap(([x, y]) =>
      x === SIZE - 1 - x ? [[x, y] as const] : [[x, y] as const, [SIZE - 1 - x, y] as const],
    );
};

export const avatarHue = (name: string): number => (hash(`${name}#hue`) % 36) * 10;

/** A generated avatar for anyone without one of their own: same name, same picture. */
export const avatarSvg = (name: string): string => {
  const pad = CELL / 2;
  const side = SIZE * CELL + pad * 2;
  const cells = avatarCells(name)
    .map(([x, y]) => `<rect x="${pad + x * CELL}" y="${pad + y * CELL}" width="${CELL}" height="${CELL}"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" width="${side}" height="${side}"><rect width="${side}" height="${side}" fill="#eef2f6"/><g fill="hsl(${avatarHue(name)} 45% 40%)">${cells}</g></svg>`;
};

export const avatarHref = (name: string): string => `/avatar/${encodeURIComponent(name)}`;

/** A member's uploaded avatar, with its upload time so a new one is not hidden by caches. */
export const uploadedAvatarHref = (userId: number, at: number): string => `/avatar/u/${userId}?v=${at}`;

export const userAvatarHref = (user: {
  readonly id: number;
  readonly username: string;
  readonly avatar_at: number | null;
}): string =>
  user.avatar_at !== null ? uploadedAvatarHref(user.id, user.avatar_at) : avatarHref(user.username);
