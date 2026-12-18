import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  formatSecret,
  generateRecoveryCodes,
  generateSecret,
  hashRecoveryCode,
  hotp,
  normaliseRecoveryCode,
  otpauthUri,
  stepAt,
  totp,
  verifyTotp,
} from '../src/totp.ts';

// RFC 6238 appendix B uses the ASCII secret "12345678901234567890"; these are its SHA-1 vectors
// cut to 6 digits.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('base32', () => {
  it('encodes and decodes RFC 4648 values', () => {
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32Decode('MZXW6YTBOI').toString()).toBe('foobar');
    expect(base32Decode('mzxw 6ytb-oi==').toString()).toBe('foobar');
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  });

  it('rejects text outside the alphabet', () => {
    expect(() => base32Decode('ABC1')).toThrow('not base32');
  });

  it('makes 160-bit secrets that differ each time', () => {
    const a = generateSecret();
    expect(a).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(a)).toHaveLength(20);
    expect(generateSecret()).not.toBe(a);
  });
});

describe('one-time codes', () => {
  it('matches the RFC 4226 HOTP vectors', () => {
    expect(hotp(RFC_SECRET, 0)).toBe('755224');
    expect(hotp(RFC_SECRET, 1)).toBe('287082');
    expect(hotp(RFC_SECRET, 9)).toBe('520489');
  });

  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ])('matches the RFC 6238 vector at %i', (t, code) => {
    expect(totp(RFC_SECRET, t)).toBe(code);
  });

  it('accepts the current code and one step either side, and says which step matched', () => {
    const t = 1_700_000_000;
    expect(verifyTotp(RFC_SECRET, totp(RFC_SECRET, t), t)).toBe(stepAt(t));
    expect(verifyTotp(RFC_SECRET, totp(RFC_SECRET, t - 30), t)).toBe(stepAt(t) - 1);
    expect(verifyTotp(RFC_SECRET, totp(RFC_SECRET, t + 30), t)).toBe(stepAt(t) + 1);
    expect(verifyTotp(RFC_SECRET, totp(RFC_SECRET, t - 90), t)).toBeNull();
  });

  it('refuses a code already used and anything that is not six digits', () => {
    const t = 1_700_000_000;
    const code = totp(RFC_SECRET, t);
    expect(verifyTotp(RFC_SECRET, code, t, stepAt(t))).toBeNull();
    expect(verifyTotp(RFC_SECRET, ` ${code.slice(0, 3)} ${code.slice(3)} `, t, stepAt(t) - 1)).toBe(
      stepAt(t),
    );
    expect(verifyTotp(RFC_SECRET, '12345', t)).toBeNull();
    expect(verifyTotp(RFC_SECRET, 'abcdef', t)).toBeNull();
  });
});

describe('setup helpers', () => {
  it('builds an otpauth URI authenticator apps understand', () => {
    const uri = otpauthUri('Hexus Archive', 'Old Timer', 'ABCD');
    expect(uri).toBe(
      'otpauth://totp/Hexus%20Archive%3AOld%20Timer?secret=ABCD&issuer=Hexus+Archive&algorithm=SHA1&digits=6&period=30',
    );
  });

  it('groups secrets in fours', () => {
    expect(formatSecret('ABCDEFGHIJ')).toBe('ABCD EFGH IJ');
    expect(formatSecret('')).toBe('');
  });
});

describe('recovery codes', () => {
  it('makes ten distinct grouped codes', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/);
  });

  it('hashes codes the same however they are typed', () => {
    expect(normaliseRecoveryCode(' abcd efgh-jkmn ')).toBe('ABCDEFGHJKMN');
    expect(hashRecoveryCode('abcd-efgh-jkmn')).toBe(hashRecoveryCode('ABCDEFGHJKMN'));
    expect(hashRecoveryCode('ABCD-EFGH-JKMN')).toMatch(/^[0-9a-f]{64}$/);
  });
});
