import { type Request, type Response, Router } from 'express';
import { isReservedName } from '../members.ts';
import type { User } from '../model.ts';
import {
  countChallengeAttempt,
  createLoginChallenge,
  createSession,
  createUser,
  deleteLoginChallenge,
  deleteSession,
  findLoginChallenge,
  findPasswordHash,
  findUserById,
  findUserByName,
  logAction,
  usernameOrEmailTaken,
} from '../repo.ts';
import {
  hashPassword,
  parseCookies,
  randomToken,
  validateRegistration,
  verifyPassword,
} from '../security.ts';
import { checkSecondFactor } from '../two-factor.ts';
import { twoFactorLoginPage } from '../views/account-pages.ts';
import { loginPage, registerPage } from '../views/pages.ts';
import {
  clearSessionCookie,
  clientIp,
  context,
  currentUser,
  type Deps,
  field,
  render,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  safeNext,
  setFlash,
  setSessionCookie,
} from '../web.ts';

const DUMMY_HASH = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA';

export const CHALLENGE_COOKIE = 'hx_2fa';
const CHALLENGE_TTL_SECONDS = 5 * 60;
const CHALLENGE_ATTEMPTS = 5;

const startSession = (db: Deps['db'], req: Request, res: Response, user: User, next: string): void => {
  const sid = randomToken();
  createSession(db, sid, user.id, SESSION_TTL_SECONDS);
  setSessionCookie(req, res, sid);
  setFlash(req, res, 'logged-in');
  res.redirect(303, next);
};

const challengeCookieOptions = (req: Request) =>
  ({ httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/login' }) as const;

export const authRoutes = ({ db, limits }: Deps): Router => {
  const router = Router();

  router.get('/register', (_req, res) => {
    if (currentUser(res)) return res.redirect('/');
    render(res, registerPage(context(res)));
  });

  router.post('/register', async (req, res) => {
    const input = {
      username: field(req, 'username'),
      email: field(req, 'email').trim(),
      password: field(req, 'password'),
      confirm: field(req, 'confirm'),
    };
    const values = { username: input.username, email: input.email };
    if (field(req, 'website') !== '') {
      return render(res, registerPage(context(res), 'Registration failed. Please try again.', values), 400);
    }
    if (!limits.register(clientIp(req))) {
      return render(
        res,
        registerPage(context(res), 'Too many registrations from your network. Please try later.', values),
        429,
      );
    }
    const problem = validateRegistration(input);
    if (problem) return render(res, registerPage(context(res), problem, values), 400);
    if (isReservedName(db, input.username)) {
      return render(
        res,
        registerPage(
          context(res),
          'That name belongs to an original Hexus member. If it was yours, register under another name, then claim it from the member’s profile.',
          values,
        ),
        409,
      );
    }
    if (usernameOrEmailTaken(db, input.username, input.email)) {
      return render(
        res,
        registerPage(context(res), 'That username or email address is already registered.', values),
        409,
      );
    }
    const userId = createUser(db, {
      username: input.username,
      email: input.email,
      passwordHash: await hashPassword(input.password),
    });
    const sid = randomToken();
    createSession(db, sid, userId, SESSION_TTL_SECONDS);
    setSessionCookie(req, res, sid);
    setFlash(req, res, 'welcome');
    res.redirect(303, '/');
  });

  router.get('/login', (req, res) => {
    if (currentUser(res)) return res.redirect('/');
    render(res, loginPage(context(res), null, safeNext(String(req.query.next ?? '/'))));
  });

  router.post('/login', async (req, res) => {
    const username = field(req, 'username').trim();
    const next = safeNext(field(req, 'next'));
    if (!limits.login(`${clientIp(req)}:${username.toLowerCase()}`)) {
      return render(
        res,
        loginPage(context(res), 'Too many attempts. Please wait 15 minutes.', next, username),
        429,
      );
    }
    const user = findUserByName(db, username);
    const valid = await verifyPassword(
      field(req, 'password'),
      (user && findPasswordHash(db, user.id)) ?? DUMMY_HASH,
    );
    if (!user || !valid) {
      return render(
        res,
        loginPage(context(res), 'That username and password do not match.', next, username),
        401,
      );
    }
    if (user.banned_at !== null) {
      const reason = user.ban_reason ? ` Reason: ${user.ban_reason}` : '';
      return render(
        res,
        loginPage(context(res), `This account has been banned.${reason}`, next, username),
        403,
      );
    }
    if (user.totp_enabled_at !== null) {
      const challenge = randomToken();
      createLoginChallenge(db, challenge, user.id, next, CHALLENGE_TTL_SECONDS);
      res.cookie(CHALLENGE_COOKIE, challenge, {
        ...challengeCookieOptions(req),
        maxAge: CHALLENGE_TTL_SECONDS * 1000,
      });
      return res.redirect(303, '/login/2fa');
    }
    startSession(db, req, res, user, next);
  });

  const pendingChallenge = (req: Request) => {
    const id = parseCookies(req.headers.cookie)[CHALLENGE_COOKIE];
    const challenge = id ? findLoginChallenge(db, id) : undefined;
    const user = challenge ? findUserById(db, challenge.user_id) : undefined;
    return challenge && user && user.banned_at === null && challenge.attempts < CHALLENGE_ATTEMPTS
      ? { challenge, user }
      : null;
  };

  const restart = (req: Request, res: Response) => {
    res.clearCookie(CHALLENGE_COOKIE, challengeCookieOptions(req));
    setFlash(req, res, '2fa-expired');
    res.redirect(303, '/login');
  };

  router.get('/login/2fa', (req, res) => {
    if (currentUser(res)) return res.redirect('/');
    if (!pendingChallenge(req)) return restart(req, res);
    render(res, twoFactorLoginPage(context(res)));
  });

  router.post('/login/2fa', (req, res) => {
    const pending = pendingChallenge(req);
    if (!pending) return restart(req, res);
    const { challenge, user } = pending;
    if (!limits.twoFactor(`login:${user.id}`)) {
      return render(res, twoFactorLoginPage(context(res), 'Too many attempts. Please wait 15 minutes.'), 429);
    }
    countChallengeAttempt(db, challenge.id);
    const factor = checkSecondFactor(db, user.id, field(req, 'code'));
    if (factor === null) {
      return render(
        res,
        twoFactorLoginPage(context(res), 'That code did not match. Try the newest code.'),
        401,
      );
    }
    deleteLoginChallenge(db, challenge.id);
    res.clearCookie(CHALLENGE_COOKIE, challengeCookieOptions(req));
    if (factor === 'recovery') {
      logAction(db, {
        actorId: user.id,
        action: 'used-recovery-code',
        targetType: 'user',
        targetId: user.id,
      });
    }
    startSession(db, req, res, user, challenge.next);
  });

  router.post('/logout', (req, res) => {
    const sid = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (sid) deleteSession(db, sid);
    clearSessionCookie(req, res);
    setFlash(req, res, 'logged-out');
    res.redirect(303, '/');
  });

  return router;
};
