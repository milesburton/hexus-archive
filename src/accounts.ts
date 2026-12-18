import type { Db } from './db.ts';
import {
  createUser,
  deleteUserSessions,
  disableTwoFactor,
  findUserByName,
  logAction,
  setPasswordHash,
  usernameOrEmailTaken,
} from './repo.ts';
import { hashPassword, randomToken, validateRegistration } from './security.ts';

/** Sets a random one-time password; the member must choose a new one when they next log in. */
export const resetPassword = async (db: Db, username: string): Promise<string | null> => {
  const user = findUserByName(db, username);
  if (!user) return null;
  const password = randomToken(18);
  setPasswordHash(db, user.id, await hashPassword(password), true);
  logAction(db, { actorId: null, action: 'reset-password', targetType: 'user', targetId: user.id });
  return password;
};

/**
 * Creates an administrator with a one-time password. At first login they must choose their own
 * password and then turn on two-factor authentication before they can do anything else.
 */
export const createAdmin = async (
  db: Db,
  username: string,
  email: string,
): Promise<
  { readonly ok: true; readonly password: string } | { readonly ok: false; readonly error: string }
> => {
  const password = randomToken(18);
  const problem = validateRegistration({ username, email, password, confirm: password });
  if (problem) return { ok: false, error: problem };
  if (usernameOrEmailTaken(db, username, email)) {
    return { ok: false, error: 'That username or email address is already registered.' };
  }
  const id = createUser(db, {
    username,
    email,
    passwordHash: await hashPassword(password),
    role: 'admin',
    mustChangePassword: true,
  });
  logAction(db, { actorId: null, action: 'create-admin', targetType: 'user', targetId: id });
  return { ok: true, password };
};

/** Turns off two-factor authentication for a member who has lost their device, and signs them out. */
export const resetTwoFactor = (db: Db, username: string): boolean => {
  const user = findUserByName(db, username);
  if (!user) return false;
  disableTwoFactor(db, user.id);
  deleteUserSessions(db, user.id);
  logAction(db, { actorId: null, action: 'reset-2fa', targetType: 'user', targetId: user.id });
  return true;
};
