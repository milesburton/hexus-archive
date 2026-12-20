import request from 'supertest';
import { createApp } from '../src/app.ts';
import { type Db, openDb } from '../src/db.ts';
import type { Role } from '../src/model.ts';
import { createUser, enableTwoFactor, findUserByName, recordTotpStep, setUserRole } from '../src/repo.ts';
import { hashPassword } from '../src/security.ts';
import { hashRecoveryCode, totp } from '../src/totp.ts';
import type { Deps } from '../src/web.ts';

const allow = (_key: string): boolean => true;

export const testLimits: Deps['limits'] = {
  login: allow,
  twoFactor: allow,
  register: allow,
  post: allow,
  report: allow,
  message: allow,
};

/** Every staff account in the tests has two-factor on with this secret and recovery code. */
export const TEST_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
export const TEST_RECOVERY_CODE = 'ABCD-EFGH-JKMN';

const dbs = new WeakMap<object, Db>();

export const currentCode = (secret = TEST_TOTP_SECRET): string => totp(secret, Math.floor(Date.now() / 1000));

export const makeApp = (limits = testLimits) => {
  const db = openDb(':memory:');
  const app = createApp({ db, limits });
  dbs.set(app, db);
  return { db, app };
};

export const csrfFrom = (html: string): string => {
  const match = html.match(/name="_csrf" value="([^"]+)"/);
  if (!match?.[1]) throw new Error('no CSRF token in page');
  return match[1];
};

export type Agent = ReturnType<typeof request.agent>;

export const PASSWORD = 'correct horse battery';

export const addUser = async (db: Db, username: string, role: Role = 'member'): Promise<number> => {
  const id = createUser(db, {
    username,
    email: `${username}@example.com`,
    passwordHash: await hashPassword(PASSWORD),
  });
  if (role !== 'member') {
    setUserRole(db, id, role);
    enableTwoFactor(db, id, TEST_TOTP_SECRET, 0, [hashRecoveryCode(TEST_RECOVERY_CODE)]);
  }
  return id;
};

export const formFor = async (agent: Agent, path = '/login'): Promise<string> =>
  csrfFrom((await agent.get(path)).text);

export const loginAs = async (app: ReturnType<typeof makeApp>['app'], username: string): Promise<Agent> => {
  const agent = request.agent(app);
  const csrf = await formFor(agent);
  const res = await agent
    .post('/login')
    .type('form')
    .send({ _csrf: csrf, username, password: PASSWORD, next: '/' });
  if (res.status !== 303) throw new Error(`login failed for ${username}: ${res.status}`);
  if (res.headers.location === '/login/2fa') {
    // Tests log the same account in many times; forget the last code so it may be used again.
    const db = dbs.get(app);
    if (db) recordTotpStep(db, userId(db, username), 0);
    const second = await agent.post('/login/2fa').type('form').send({ _csrf: csrf, code: currentCode() });
    if (second.status !== 303) throw new Error(`two-factor failed for ${username}: ${second.status}`);
  }
  return agent;
};

export const post = async (agent: Agent, path: string, body: Record<string, string> = {}, from = '/') => {
  const csrf = await formFor(agent, from);
  return agent
    .post(path)
    .type('form')
    .send({ _csrf: csrf, ...body });
};

export const userId = (db: Db, username: string): number => {
  const user = findUserByName(db, username);
  if (!user) throw new Error(`no user ${username}`);
  return user.id;
};
