import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createAdmin, resetTwoFactor } from '../src/accounts.ts';
import type { Db } from '../src/db.ts';
import {
  createLoginChallenge,
  enableTwoFactor,
  findTwoFactor,
  findUserById,
  recentModLog,
  recordTotpStep,
  setUserRole,
  unusedRecoveryCodes,
} from '../src/repo.ts';
import { createRateLimiter } from '../src/security.ts';
import { hashRecoveryCode, stepAt, totp } from '../src/totp.ts';
import { checkSecondFactor } from '../src/two-factor.ts';
import {
  type Agent,
  addUser,
  csrfFrom,
  currentCode,
  formFor,
  loginAs,
  makeApp,
  PASSWORD,
  post,
  TEST_RECOVERY_CODE,
  TEST_TOTP_SECRET,
  testLimits,
  userId,
} from './helpers.ts';

let db: Db;
let app: ReturnType<typeof makeApp>['app'];

beforeEach(() => {
  ({ db, app } = makeApp());
});

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

const withTwoFactor = async (username: string): Promise<number> => {
  const id = await addUser(db, username);
  enableTwoFactor(db, id, TEST_TOTP_SECRET, 0, [hashRecoveryCode(TEST_RECOVERY_CODE)]);
  return id;
};

const passwordStep = async (agent: Agent, username: string, password = PASSWORD, next = '/') => {
  const csrf = await formFor(agent);
  const res = await agent.post('/login').type('form').send({ _csrf: csrf, username, password, next });
  return { res, csrf };
};

const codeStep = (agent: Agent, csrf: string, code: string) =>
  agent.post('/login/2fa').type('form').send({ _csrf: csrf, code });

describe('logging in with two-factor authentication', () => {
  it('asks for a code after the password and only then signs in', async () => {
    await withTwoFactor('alice');
    const agent = request.agent(app);
    const { res, csrf } = await passwordStep(agent, 'alice', PASSWORD, '/members');
    expect(res.status).toBe(303);
    expect(res.headers.location).toBe('/login/2fa');
    expect(String(res.headers['set-cookie'])).not.toContain('hx_sid=');

    const page = await agent.get('/login/2fa');
    expect(page.status).toBe(200);
    expect(page.text).toContain('autocomplete="one-time-code"');
    expect((await agent.get('/account')).status).toBe(303);

    const done = await codeStep(agent, csrf, currentCode());
    expect(done.status).toBe(303);
    expect(done.headers.location).toBe('/members');
    expect((await agent.get('/account')).text).toContain('On since');
  });

  it('refuses a wrong code, and refuses the same code twice', async () => {
    await withTwoFactor('alice');
    const agent = request.agent(app);
    const { csrf } = await passwordStep(agent, 'alice');
    const wrong = await codeStep(agent, csrf, currentCode() === '000000' ? '111111' : '000000');
    expect(wrong.status).toBe(401);
    expect(wrong.text).toContain('did not match');
    const code = currentCode();
    expect((await codeStep(agent, csrf, code)).status).toBe(303);

    const again = request.agent(app);
    const second = await passwordStep(again, 'alice');
    const replay = await codeStep(again, second.csrf, code);
    expect(replay.status).toBe(401);
  });

  it('accepts a recovery code once and logs its use', async () => {
    await withTwoFactor('alice');
    const agent = request.agent(app);
    const { csrf } = await passwordStep(agent, 'alice');
    expect((await codeStep(agent, csrf, 'abcd efgh jkmn')).status).toBe(303);
    expect(recentModLog(db)[0]?.action).toBe('used-recovery-code');

    const again = request.agent(app);
    const second = await passwordStep(again, 'alice');
    expect((await codeStep(again, second.csrf, TEST_RECOVERY_CODE)).status).toBe(401);
  });

  it('sends people back to the start without a valid challenge', async () => {
    const agent = request.agent(app);
    const page = await agent.get('/login/2fa');
    expect(page.status).toBe(303);
    expect(page.headers.location).toBe('/login');
    const csrf = await formFor(agent);
    const posted = await codeStep(agent, csrf, '123456');
    expect(posted.headers.location).toBe('/login');
    expect((await agent.get('/login')).text).toContain('took too long');
  });

  it('expires challenges and gives up after five wrong codes', async () => {
    const id = await withTwoFactor('alice');
    createLoginChallenge(db, 'old-challenge', id, '/', -1);
    const stale = await request(app).get('/login/2fa').set('Cookie', 'hx_2fa=old-challenge');
    expect(stale.headers.location).toBe('/login');

    const agent = request.agent(app);
    const { csrf } = await passwordStep(agent, 'alice');
    for (let i = 0; i < 5; i += 1) expect((await codeStep(agent, csrf, '000000x')).status).toBe(401);
    expect((await codeStep(agent, csrf, currentCode())).headers.location).toBe('/login');
  });

  it('rate limits codes per member', async () => {
    const limited = makeApp({ ...testLimits, twoFactor: createRateLimiter(0, 60_000) });
    ({ db, app } = limited);
    await withTwoFactor('alice');
    const agent = request.agent(app);
    const { csrf } = await passwordStep(agent, 'alice');
    expect((await codeStep(agent, csrf, currentCode())).status).toBe(429);
  });

  it('does not let a banned member finish signing in', async () => {
    const id = await withTwoFactor('alice');
    const agent = request.agent(app);
    const { csrf } = await passwordStep(agent, 'alice');
    db.prepare('UPDATE users SET banned_at = 1 WHERE id = ?').run(id);
    expect((await codeStep(agent, csrf, currentCode())).headers.location).toBe('/login');
  });

  it('signed-in members skip the code page', async () => {
    await addUser(db, 'bob');
    const bob = await loginAs(app, 'bob');
    expect((await bob.get('/login/2fa')).headers.location).toBe('/');
  });
});

describe('setting up two-factor authentication', () => {
  const enrol = async (agent: Agent) => {
    const page = await agent.get('/account/2fa');
    const secret = page.text.match(/<p class="secret"><code>([A-Z2-7 ]+)<\/code>/)?.[1]?.replace(/ /g, '');
    if (!secret) throw new Error('no secret on the setup page');
    return { page, secret, csrf: csrfFrom(page.text) };
  };

  it('shows a QR code and key, then turns on with a valid code and password', async () => {
    await addUser(db, 'alice');
    const agent = await loginAs(app, 'alice');
    const { page, secret, csrf } = await enrol(agent);
    expect(page.text).toContain('<svg role="img" aria-label="QR code for your authenticator app"');
    expect(page.text).toContain('otpauth://totp/Hexus%20Archive%3Aalice?secret=');
    expect((await agent.get('/account/2fa')).text).toContain(secret.slice(0, 4));

    const send = (body: Record<string, string>) =>
      agent
        .post('/account/2fa/enable')
        .type('form')
        .send({ _csrf: csrf, ...body });
    expect((await send({ code: totp(secret, nowSeconds()), password: 'wrong' })).status).toBe(401);
    expect((await send({ code: '000000x', password: PASSWORD })).status).toBe(400);
    const ok = await send({ code: totp(secret, nowSeconds()), password: PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.text.match(/<li><code>[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}<\/code><\/li>/g)).toHaveLength(10);

    const id = userId(db, 'alice');
    expect(findUserById(db, id)?.totp_enabled_at).not.toBeNull();
    expect(findTwoFactor(db, id)).toMatchObject({ secret, pendingSecret: null });
    expect(unusedRecoveryCodes(db, id)).toBe(10);
    expect((await send({ code: '123456', password: PASSWORD })).headers.location).toBe('/account/2fa');
  });

  it('starts again if the pending key has gone', async () => {
    await addUser(db, 'alice');
    const agent = await loginAs(app, 'alice');
    const { csrf } = await enrol(agent);
    db.prepare('UPDATE users SET totp_pending_secret = NULL').run();
    const res = await agent
      .post('/account/2fa/enable')
      .type('form')
      .send({ _csrf: csrf, code: '123456', password: PASSWORD });
    expect(res.status).toBe(400);
    expect(res.text).toContain('setup expired');
  });

  it('throttles setup attempts', async () => {
    const limited = makeApp({ ...testLimits, twoFactor: createRateLimiter(0, 60_000) });
    await addUser(limited.db, 'alice');
    const agent = await loginAs(limited.app, 'alice');
    const res = await post(agent, '/account/2fa/enable', { code: '123456', password: PASSWORD });
    expect(res.headers.location).toBe('/account/2fa');
  });
});

describe('managing two-factor authentication', () => {
  it('makes new recovery codes with a valid app code', async () => {
    const id = await withTwoFactor('alice');
    const agent = await loginAs(app, 'alice');
    recordTotpStep(db, id, 0);
    expect((await post(agent, '/account/2fa/recovery-codes', { code: '000000x' })).status).toBe(400);
    const res = await post(agent, '/account/2fa/recovery-codes', { code: currentCode() });
    expect(res.status).toBe(200);
    expect(unusedRecoveryCodes(db, id)).toBe(10);
    expect(checkSecondFactor(db, id, TEST_RECOVERY_CODE)).toBeNull();
  });

  it('lets members turn it off with their password and a code', async () => {
    const id = await withTwoFactor('alice');
    const agent = await loginAs(app, 'alice');
    recordTotpStep(db, id, 0);
    expect((await post(agent, '/account/2fa/disable', { code: currentCode(), password: 'x' })).status).toBe(
      401,
    );
    expect((await post(agent, '/account/2fa/disable', { code: '000000x', password: PASSWORD })).status).toBe(
      400,
    );
    const off = await post(agent, '/account/2fa/disable', { code: currentCode(), password: PASSWORD });
    expect(off.headers.location).toBe('/account');
    expect(findUserById(db, id)?.totp_enabled_at).toBeNull();
    expect(unusedRecoveryCodes(db, id)).toBe(0);
    expect((await agent.get('/account')).text).toContain('Two-factor authentication is now off.');
  });

  it('does not let staff turn it off', async () => {
    await addUser(db, 'mod', 'moderator');
    const mod = await loginAs(app, 'mod');
    const page = await mod.get('/account/2fa');
    expect(page.text).toContain('Staff accounts must keep');
    const res = await post(mod, '/account/2fa/disable', { code: currentCode(), password: PASSWORD });
    expect(res.status).toBe(403);
  });

  it('redirects requests that only make sense in the other state', async () => {
    await addUser(db, 'bob');
    const bob = await loginAs(app, 'bob');
    for (const path of ['/account/2fa/recovery-codes', '/account/2fa/disable']) {
      expect((await post(bob, path, { code: '123456' })).headers.location).toBe('/account/2fa');
    }
  });
});

describe('the account gate', () => {
  it('makes staff without two-factor set it up before anything else', async () => {
    const id = await addUser(db, 'newmod');
    setUserRole(db, id, 'moderator');
    const mod = await loginAs(app, 'newmod');
    const res = await mod.get('/mod');
    expect(res.status).toBe(303);
    expect(res.headers.location).toBe('/account/2fa');
    const setup = await mod.get('/account/2fa');
    expect(setup.text).toContain('Moderators and administrators must turn on two-factor');
    expect((await mod.get('/assets/site.css')).status).toBe(200);
    expect((await mod.get('/healthz')).status).toBe(200);
  });

  it('takes a new administrator through password change and two-factor setup', async () => {
    const created = await createAdmin(db, 'Boss', 'boss@example.com');
    if (!created.ok) throw new Error(created.error);
    const agent = request.agent(app);
    let csrf = await formFor(agent);
    await agent
      .post('/login')
      .type('form')
      .send({ _csrf: csrf, username: 'Boss', password: created.password });

    const blocked = await agent.get('/admin');
    expect(blocked.headers.location).toBe('/account/password');
    const form = await agent.get('/account/password');
    expect(form.text).toContain('set by an administrator');
    csrf = csrfFrom(form.text);
    const change = (body: Record<string, string>) =>
      agent
        .post('/account/password')
        .type('form')
        .send({ _csrf: csrf, ...body });
    const fresh = 'a much better passphrase';
    expect((await change({ current: 'nope', password: fresh, confirm: fresh })).status).toBe(401);
    expect((await change({ current: created.password, password: fresh, confirm: 'other' })).status).toBe(400);
    expect(
      (await change({ current: created.password, password: created.password, confirm: created.password }))
        .status,
    ).toBe(400);
    const changed = await change({ current: created.password, password: fresh, confirm: fresh });
    expect(changed.headers.location).toBe('/account');
    expect(recentModLog(db)[0]?.action).toBe('change-password');

    expect((await agent.get('/admin')).headers.location).toBe('/account/2fa');
    const setup = await agent.get('/account/2fa');
    const secret =
      setup.text.match(/<p class="secret"><code>([A-Z2-7 ]+)<\/code>/)?.[1]?.replace(/ /g, '') ?? '';
    const enabled = await agent
      .post('/account/2fa/enable')
      .type('form')
      .send({ _csrf: csrfFrom(setup.text), code: totp(secret, nowSeconds()), password: fresh });
    expect(enabled.status).toBe(200);
    expect((await agent.get('/admin')).status).toBe(200);
  });

  it('rate limits password changes', async () => {
    const limited = makeApp({ ...testLimits, login: createRateLimiter(1, 60_000) });
    await addUser(limited.db, 'alice');
    const agent = await loginAs(limited.app, 'alice');
    const attempt = () =>
      post(agent, '/account/password', { current: PASSWORD, password: 'x', confirm: 'x' });
    expect((await attempt()).status).toBe(400);
    expect((await attempt()).status).toBe(429);
  });
});

describe('administrators resetting two-factor', () => {
  it('turns it off for another member and signs them out', async () => {
    await addUser(db, 'admin', 'admin');
    const victim = await withTwoFactor('alice');
    const admin = await loginAs(app, 'admin');
    expect((await admin.get('/admin')).text).toContain('two-factor for alice');
    const res = await post(admin, `/admin/user/${victim}/reset-2fa`, {}, '/admin');
    expect(res.headers.location).toBe('/admin');
    expect(findUserById(db, victim)?.totp_enabled_at).toBeNull();
    expect(recentModLog(db)[0]?.action).toBe('reset-2fa');
  });

  it('refuses for their own account, unknown members and moderators', async () => {
    const adminId = await addUser(db, 'admin', 'admin');
    await addUser(db, 'mod', 'moderator');
    const admin = await loginAs(app, 'admin');
    expect((await post(admin, `/admin/user/${adminId}/reset-2fa`, {}, '/admin')).status).toBe(403);
    expect((await post(admin, '/admin/user/999/reset-2fa', {}, '/admin')).status).toBe(404);
    const mod = await loginAs(app, 'mod');
    expect((await post(mod, `/admin/user/${adminId}/reset-2fa`)).status).toBe(403);
  });
});

describe('account commands', () => {
  it('createAdmin makes an administrator who must change their password', async () => {
    const result = await createAdmin(db, 'Boss', 'boss@example.com');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.password).toMatch(/^[A-Za-z0-9_-]{24}$/);
    const user = findUserById(db, userId(db, 'Boss'));
    expect(user).toMatchObject({ role: 'admin', must_change_password: 1, totp_enabled_at: null });
    expect(recentModLog(db)[0]?.action).toBe('create-admin');
  });

  it('createAdmin refuses bad or taken names', async () => {
    await addUser(db, 'taken');
    expect(await createAdmin(db, 'taken', 'new@example.com')).toMatchObject({ ok: false });
    expect(await createAdmin(db, 'x', 'new@example.com')).toMatchObject({ ok: false });
    expect(await createAdmin(db, 'Fine Name', 'not-an-email')).toMatchObject({ ok: false });
  });

  it('resetTwoFactor clears it for a named member', async () => {
    const id = await withTwoFactor('alice');
    expect(resetTwoFactor(db, 'ALICE')).toBe(true);
    expect(findUserById(db, id)?.totp_enabled_at).toBeNull();
    expect(resetTwoFactor(db, 'nobody')).toBe(false);
  });

  it('checkSecondFactor needs two-factor to be on', async () => {
    const id = await addUser(db, 'plain');
    expect(checkSecondFactor(db, id, totp(TEST_TOTP_SECRET, nowSeconds()))).toBeNull();
    expect(stepAt(nowSeconds())).toBeGreaterThan(0);
  });
});
