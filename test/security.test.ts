import { describe, expect, it } from 'vitest';
import {
  createRateLimiter,
  hashPassword,
  parseCookies,
  randomToken,
  safeEqual,
  validateRegistration,
  verifyPassword,
} from '../src/security.ts';

describe('passwords', () => {
  it('verifies the right password and rejects the wrong one', async () => {
    const hash = await hashPassword('a long passphrase');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('a long passphrase', hash)).toBe(true);
    expect(await verifyPassword('a long passphrasE', hash)).toBe(false);
  });

  it('salts every hash', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
  });

  it('rejects malformed stored hashes', async () => {
    expect(await verifyPassword('x', 'bcrypt$whatever')).toBe(false);
    expect(await verifyPassword('x', '')).toBe(false);
  });
});

describe('tokens', () => {
  it('produces unpredictable url-safe tokens', () => {
    const token = randomToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(token);
  });

  it('compares in constant time and never matches empty strings', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'ab')).toBe(false);
    expect(safeEqual('', '')).toBe(false);
  });
});

describe('parseCookies', () => {
  it('parses and decodes cookies', () => {
    expect(parseCookies('a=1; b=hello%20world; c')).toEqual({ a: '1', b: 'hello world' });
  });

  it('keeps values with = and survives bad encoding', () => {
    expect(parseCookies('t=ab=c; bad=%E0%A4%A')).toEqual({ t: 'ab=c', bad: '%E0%A4%A' });
    expect(parseCookies(undefined)).toEqual({});
  });
});

describe('createRateLimiter', () => {
  it('allows up to the limit within a window, then blocks', () => {
    const limit = createRateLimiter(2, 1000);
    expect([limit('k', 0), limit('k', 10), limit('k', 20)]).toEqual([true, true, false]);
  });

  it('resets after the window and tracks keys separately', () => {
    const limit = createRateLimiter(1, 1000);
    expect(limit('a', 0)).toBe(true);
    expect(limit('b', 0)).toBe(true);
    expect(limit('a', 500)).toBe(false);
    expect(limit('a', 1000)).toBe(true);
  });
});

describe('validateRegistration', () => {
  const ok = {
    username: 'Old Hexite',
    email: 'old@example.com',
    password: 'longenough1',
    confirm: 'longenough1',
  };

  it('accepts a valid registration', () => {
    expect(validateRegistration(ok)).toBeNull();
  });

  it.each([
    [{ username: '' }, 'every field'],
    [{ username: 'a' }, 'Usernames'],
    [{ username: 'bad<name>' }, 'Usernames'],
    [{ username: ' padded' }, 'Usernames'],
    [{ email: 'not-an-email' }, 'valid email'],
    [{ password: 'short', confirm: 'short' }, 'at least 10'],
    [{ password: 'x'.repeat(201), confirm: 'x'.repeat(201) }, '200 characters'],
    [{ confirm: 'different1' }, 'do not match'],
  ])('rejects %o', (change, message) => {
    expect(validateRegistration({ ...ok, ...change })).toContain(message);
  });
});
