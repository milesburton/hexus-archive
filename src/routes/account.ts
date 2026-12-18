import { type Request, type Response, Router } from 'express';
import { now } from '../db.ts';
import type { User } from '../model.ts';
import { isModerator } from '../permissions.ts';
import {
  createSession,
  disableTwoFactor,
  enableTwoFactor,
  findPasswordHash,
  findTwoFactor,
  logAction,
  replaceRecoveryCodes,
  setPasswordHash,
  setPendingTotpSecret,
  unusedRecoveryCodes,
} from '../repo.ts';
import { hashPassword, randomToken, validateRegistration, verifyPassword } from '../security.ts';
import { generateRecoveryCodes, generateSecret, hashRecoveryCode, stepAt, verifyTotp } from '../totp.ts';
import { checkSecondFactor, setupDetails } from '../two-factor.ts';
import {
  accountPage,
  changePasswordPage,
  recoveryCodesPage,
  twoFactorManagePage,
  twoFactorSetupPage,
} from '../views/account-pages.ts';
import {
  context,
  currentUser,
  type Deps,
  field,
  render,
  requireUser,
  SESSION_TTL_SECONDS,
  setFlash,
  setSessionCookie,
} from '../web.ts';

const signedIn = (res: Response): User => {
  const user = currentUser(res);
  if (!user) throw new Error('requireUser must run first');
  return user;
};

export const accountRoutes = ({ db, limits }: Deps): Router => {
  const router = Router();
  router.use('/account', requireUser);

  const passwordMatches = async (userId: number, password: string): Promise<boolean> =>
    verifyPassword(password, findPasswordHash(db, userId) ?? '');

  const showSetup = async (res: Response, user: User, error: string | null = null, status = 200) => {
    const existing = findTwoFactor(db, user.id).pendingSecret;
    const secret = existing ?? generateSecret();
    if (existing === null) setPendingTotpSecret(db, user.id, secret);
    render(res, twoFactorSetupPage(context(res), await setupDetails(user.username, secret), error), status);
  };

  const showManage = (res: Response, user: User, error: string | null = null, status = 200) =>
    render(res, twoFactorManagePage(context(res), user, unusedRecoveryCodes(db, user.id), error), status);

  const issueRecoveryCodes = (): {
    readonly codes: readonly string[];
    readonly hashes: readonly string[];
  } => {
    const codes = generateRecoveryCodes();
    return { codes, hashes: codes.map(hashRecoveryCode) };
  };

  const throttled = (req: Request, res: Response, user: User): boolean => {
    if (limits.twoFactor(`account:${user.id}`)) return false;
    setFlash(req, res, 'slow-down');
    res.redirect(303, '/account/2fa');
    return true;
  };

  router.get('/account', (_req, res) => {
    const user = signedIn(res);
    render(res, accountPage(user, unusedRecoveryCodes(db, user.id)));
  });

  router.get('/account/password', (_req, res) => {
    render(res, changePasswordPage(context(res), signedIn(res)));
  });

  router.post('/account/password', async (req, res) => {
    const user = signedIn(res);
    const fail = (message: string, status: number) =>
      render(res, changePasswordPage(context(res), user, message), status);
    if (!limits.login(`password:${user.id}`)) return fail('Too many attempts. Please wait 15 minutes.', 429);
    if (!(await passwordMatches(user.id, field(req, 'current')))) {
      return fail('Your current password is not right.', 401);
    }
    const password = field(req, 'password');
    const problem = validateRegistration({
      username: user.username,
      email: user.email,
      password,
      confirm: field(req, 'confirm'),
    });
    if (problem) return fail(problem, 400);
    if (password === field(req, 'current'))
      return fail('Choose a password you have not used here before.', 400);
    setPasswordHash(db, user.id, await hashPassword(password));
    logAction(db, { actorId: user.id, action: 'change-password', targetType: 'user', targetId: user.id });
    const sid = randomToken();
    createSession(db, sid, user.id, SESSION_TTL_SECONDS);
    setSessionCookie(req, res, sid);
    setFlash(req, res, 'password-changed');
    res.redirect(303, '/account');
  });

  router.get('/account/2fa', async (_req, res) => {
    const user = signedIn(res);
    if (user.totp_enabled_at === null) await showSetup(res, user);
    else showManage(res, user);
  });

  router.post('/account/2fa/enable', async (req, res) => {
    const user = signedIn(res);
    if (user.totp_enabled_at !== null) return res.redirect(303, '/account/2fa');
    if (throttled(req, res, user)) return;
    const pending = findTwoFactor(db, user.id).pendingSecret;
    if (pending === null) return showSetup(res, user, 'Your setup expired. Please scan the new code.', 400);
    if (!(await passwordMatches(user.id, field(req, 'password')))) {
      return showSetup(res, user, 'Your password is not right.', 401);
    }
    const step = verifyTotp(pending, field(req, 'code'), now());
    if (step === null) {
      return showSetup(
        res,
        user,
        'That code did not match. Check the time on your phone is set automatically, then try the newest code.',
        400,
      );
    }
    const { codes, hashes } = issueRecoveryCodes();
    enableTwoFactor(db, user.id, pending, Math.max(step, stepAt(now())), hashes);
    logAction(db, { actorId: user.id, action: 'enable-2fa', targetType: 'user', targetId: user.id });
    render(res, recoveryCodesPage(codes));
  });

  router.post('/account/2fa/recovery-codes', (req, res) => {
    const user = signedIn(res);
    if (user.totp_enabled_at === null) return res.redirect(303, '/account/2fa');
    if (throttled(req, res, user)) return;
    if (checkSecondFactor(db, user.id, field(req, 'code'), false) === null) {
      return showManage(res, user, 'That code did not match.', 400);
    }
    const { codes, hashes } = issueRecoveryCodes();
    replaceRecoveryCodes(db, user.id, hashes);
    logAction(db, { actorId: user.id, action: 'new-recovery-codes', targetType: 'user', targetId: user.id });
    render(res, recoveryCodesPage(codes));
  });

  router.post('/account/2fa/disable', async (req, res) => {
    const user = signedIn(res);
    if (user.totp_enabled_at === null) return res.redirect(303, '/account/2fa');
    if (isModerator(user)) {
      return showManage(res, user, 'Staff accounts must keep two-factor authentication on.', 403);
    }
    if (throttled(req, res, user)) return;
    if (!(await passwordMatches(user.id, field(req, 'password')))) {
      return showManage(res, user, 'Your password is not right.', 401);
    }
    if (checkSecondFactor(db, user.id, field(req, 'code')) === null) {
      return showManage(res, user, 'That code did not match.', 400);
    }
    disableTwoFactor(db, user.id);
    logAction(db, { actorId: user.id, action: 'disable-2fa', targetType: 'user', targetId: user.id });
    setFlash(req, res, '2fa-off');
    res.redirect(303, '/account');
  });

  return router;
};
