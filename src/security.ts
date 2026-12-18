import { randomBytes, type ScryptOptions, scrypt, timingSafeEqual } from 'node:crypto';

const SCRYPT: Required<Pick<ScryptOptions, 'N' | 'r' | 'p'>> = { N: 16384, r: 8, p: 1 };
const KEY_LENGTH = 64;

const scryptAsync = (password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> =>
  new Promise((resolve, reject) =>
    scrypt(password, salt, KEY_LENGTH, { ...options, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );

export const hashPassword = async (password: string): Promise<string> => {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
};

export const verifyPassword = async (password: string, stored: string): Promise<boolean> => {
  const [scheme, n, r, p, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !n || !r || !p || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), { N: +n, r: +r, p: +p });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
};

export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

export const safeEqual = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};

export const parseCookies = (header: string | undefined): Readonly<Record<string, string>> =>
  Object.fromEntries(
    (header ?? '')
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.includes('='))
      .map((part) => {
        const i = part.indexOf('=');
        const value = part.slice(i + 1);
        try {
          return [part.slice(0, i), decodeURIComponent(value)];
        } catch {
          return [part.slice(0, i), value];
        }
      }),
  );

export type RateLimiter = (key: string, at?: number) => boolean;

/** Fixed-window limiter; returns true while the key is under its limit. */
export const createRateLimiter = (max: number, windowMs: number): RateLimiter => {
  const hits = new Map<string, { readonly start: number; readonly count: number }>();
  return (key, at = Date.now()) => {
    const current = hits.get(key);
    const next =
      current === undefined || at - current.start >= windowMs
        ? { start: at, count: 1 }
        : { start: current.start, count: current.count + 1 };
    hits.set(key, next);
    if (hits.size > 10_000) {
      for (const [k, v] of hits) if (at - v.start >= windowMs) hits.delete(k);
    }
    return next.count <= max;
  };
};

const USERNAME = /^[A-Za-z0-9_ -]{2,30}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type Registration = {
  readonly username: string;
  readonly email: string;
  readonly password: string;
  readonly confirm: string;
};

export const validateRegistration = (input: Registration): string | null => {
  if (!input.username || !input.email || !input.password) return 'Please fill in every field.';
  if (!USERNAME.test(input.username) || input.username.trim() !== input.username)
    return 'Usernames are 2 to 30 letters, numbers, spaces, hyphens or underscores.';
  if (!EMAIL.test(input.email) || input.email.length > 254) return 'Please enter a valid email address.';
  if (input.password.length < 10) return 'Passwords must be at least 10 characters.';
  if (input.password.length > 200) return 'Passwords must be 200 characters or fewer.';
  if (input.password !== input.confirm) return 'The two passwords do not match.';
  return null;
};
