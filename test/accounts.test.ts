import { describe, expect, it } from 'vitest';
import { resetPassword } from '../src/accounts.ts';
import { openDb } from '../src/db.ts';
import { createSession, findPasswordHash, findSessionUser, findUserById, recentModLog } from '../src/repo.ts';
import { verifyPassword } from '../src/security.ts';
import { addUser } from './helpers.ts';

describe('resetPassword', () => {
  it('sets a new random password, ends sessions and logs it', async () => {
    const db = openDb(':memory:');
    const id = await addUser(db, 'forgetful');
    createSession(db, 's', id, 60);
    const password = await resetPassword(db, 'FORGETFUL');
    expect(password).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(await verifyPassword(password ?? '', findPasswordHash(db, id) ?? '')).toBe(true);
    expect(findSessionUser(db, 's')).toBeUndefined();
    expect(recentModLog(db)[0]?.action).toBe('reset-password');
    expect(findUserById(db, id)?.must_change_password).toBe(1);
  });

  it('returns null for unknown members', async () => {
    expect(await resetPassword(openDb(':memory:'), 'nobody')).toBeNull();
  });
});
