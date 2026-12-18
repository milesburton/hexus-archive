import QRCode from 'qrcode';
import { type Db, now } from './db.ts';
import { findTwoFactor, recordTotpStep, useRecoveryCode } from './repo.ts';
import { formatSecret, hashRecoveryCode, normaliseRecoveryCode, otpauthUri, verifyTotp } from './totp.ts';

export const ISSUER = 'Hexus Archive';

export type SecondFactor = 'app' | 'recovery';

/**
 * Accepts a current authenticator code (never the same one twice) or, when allowed, an unused
 * recovery code, which is then spent.
 */
export const checkSecondFactor = (
  db: Db,
  userId: number,
  code: string,
  allowRecovery = true,
): SecondFactor | null => {
  const { secret, lastStep } = findTwoFactor(db, userId);
  if (secret === null) return null;
  const step = verifyTotp(secret, code, now(), lastStep);
  if (step !== null) {
    recordTotpStep(db, userId, step);
    return 'app';
  }
  if (allowRecovery && normaliseRecoveryCode(code).length === 12) {
    return useRecoveryCode(db, userId, hashRecoveryCode(code)) ? 'recovery' : null;
  }
  return null;
};

export const setupDetails = async (
  username: string,
  secret: string,
): Promise<{ readonly qrSvg: string; readonly secret: string; readonly uri: string }> => {
  const uri = otpauthUri(ISSUER, username, secret);
  const qrSvg = await QRCode.toString(uri, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
  return { qrSvg, secret: formatSecret(secret), uri };
};
