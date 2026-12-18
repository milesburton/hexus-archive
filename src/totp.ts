import { createHash, createHmac, randomBytes } from 'node:crypto';

/** RFC 6238 time-based one-time passwords (SHA-1, 6 digits, 30 second steps), as authenticator apps expect. */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const STEP_SECONDS = 30;
const DIGITS = 6;
/** Codes from one step either side are accepted, to allow for clock drift. */
const WINDOW = 1;

export const base32Encode = (bytes: Uint8Array): string => {
  const bits = [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('');
  const padded = bits.padEnd(Math.ceil(bits.length / 5) * 5, '0');
  return (padded.match(/.{5}/g) ?? []).map((chunk) => ALPHABET[Number.parseInt(chunk, 2)]).join('');
};

export const base32Decode = (text: string): Buffer => {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '');
  if (!/^[A-Z2-7]*$/.test(clean)) throw new Error('not base32');
  const bits = [...clean].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
};

export const generateSecret = (): string => base32Encode(randomBytes(20));

export const hotp = (secret: string, counter: number): string => {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', base32Decode(secret)).update(message).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const value = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 10 ** DIGITS).padStart(DIGITS, '0');
};

export const stepAt = (unixSeconds: number): number => Math.floor(unixSeconds / STEP_SECONDS);

export const totp = (secret: string, unixSeconds: number): string => hotp(secret, stepAt(unixSeconds));

/**
 * Returns the matched time step, or null. Codes at or before `lastStep` are refused, so a code that
 * has been used once cannot be replayed.
 */
export const verifyTotp = (
  secret: string,
  code: string,
  unixSeconds: number,
  lastStep: number | null = null,
): number | null => {
  const digits = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(digits)) return null;
  const current = stepAt(unixSeconds);
  const candidates = Array.from({ length: WINDOW * 2 + 1 }, (_, i) => current - WINDOW + i);
  return (
    candidates.find((step) => (lastStep === null || step > lastStep) && hotp(secret, step) === digits) ?? null
  );
};

export const otpauthUri = (issuer: string, account: string, secret: string): string => {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: '6', period: '30' });
  return `otpauth://totp/${label}?${params.toString()}`;
};

/** Groups a secret in fours so it is easier to type into an app by hand. */
export const formatSecret = (secret: string): string => secret.match(/.{1,4}/g)?.join(' ') ?? '';

// Recovery codes: single use, stored only as SHA-256 hashes (they carry 60 bits of randomness).

export const RECOVERY_CODE_COUNT = 10;

export const normaliseRecoveryCode = (code: string): string => code.toUpperCase().replace(/[^A-Z2-7]/g, '');

export const hashRecoveryCode = (code: string): string =>
  createHash('sha256').update(normaliseRecoveryCode(code)).digest('hex');

export const generateRecoveryCodes = (count = RECOVERY_CODE_COUNT): readonly string[] =>
  Array.from({ length: count }, () => {
    const raw = base32Encode(randomBytes(8)).slice(0, 12);
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  });
