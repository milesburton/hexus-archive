import type { NextFunction, Request, Response } from 'express';
import type { Db } from './db.ts';
import type { User } from './model.ts';
import { isModerator } from './permissions.ts';
import type { Presence } from './presence.ts';
import { findSessionUser, touchActivity } from './repo.ts';
import { parseCookies, type RateLimiter, randomToken, safeEqual } from './security.ts';
import { type Context, type Flash, layout, type PageSpec } from './views/layout.ts';
import { errorPage } from './views/pages.ts';

export const SESSION_COOKIE = 'hx_sid';
export const CSRF_COOKIE = 'hx_csrf';
export const FLASH_COOKIE = 'hx_flash';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export const FLASH_MESSAGES: Readonly<Record<string, Flash>> = {
  welcome: { kind: 'ok', text: 'Welcome! Your account is ready.' },
  'logged-in': { kind: 'ok', text: 'You are logged in.' },
  'logged-out': { kind: 'ok', text: 'You have logged out.' },
  'password-changed': { kind: 'ok', text: 'Your password has been changed.' },
  'change-password': { kind: 'error', text: 'Please choose a new password before you continue.' },
  'enrol-2fa': {
    kind: 'error',
    text: 'Moderators and administrators must turn on two-factor authentication before they continue.',
  },
  '2fa-off': { kind: 'ok', text: 'Two-factor authentication is now off.' },
  '2fa-expired': { kind: 'error', text: 'That sign-in took too long. Please log in again.' },
  reported: { kind: 'ok', text: 'Thanks. A moderator will look at your report.' },
  saved: { kind: 'ok', text: 'Changes saved.' },
  'claim-sent': {
    kind: 'ok',
    text: 'Thanks. An administrator will look at your claim and link the name to your account if it was you.',
  },
  'claim-open': { kind: 'error', text: 'You already have a claim waiting. One claim at a time.' },
  'claim-taken': { kind: 'error', text: 'That name has already been claimed.' },
  'claim-linked': { kind: 'error', text: 'Your account is already linked to an original member.' },
  deleted: { kind: 'ok', text: 'Deleted.' },
  'marked-read': { kind: 'ok', text: 'All posts are marked as read.' },
  'profile-saved': { kind: 'ok', text: 'Your profile has been saved.' },
  'avatar-saved': { kind: 'ok', text: 'Your new avatar is up.' },
  'avatar-removed': { kind: 'ok', text: 'Your avatar is removed. You have the generated one again.' },
  'message-sent': { kind: 'ok', text: 'Your message has been sent.' },
  'message-deleted': { kind: 'ok', text: 'Message deleted.' },
  blocked: { kind: 'ok', text: 'Blocked. They can no longer send you private messages.' },
  unblocked: { kind: 'ok', text: 'Unblocked. They can send you private messages again.' },
  subscribed: {
    kind: 'ok',
    text: 'Subscribed. New replies will show under Subscriptions at the top of the page.',
  },
  unsubscribed: { kind: 'ok', text: 'You are no longer subscribed to that thread.' },
  'slow-down': {
    kind: 'error',
    text: 'You are doing that too often. Please wait a few minutes and try again.',
  },
};

export type Deps = {
  readonly db: Db;
  readonly presence: Presence;
  readonly limits: {
    readonly login: RateLimiter;
    readonly twoFactor: RateLimiter;
    readonly register: RateLimiter;
    readonly post: RateLimiter;
    readonly report: RateLimiter;
    readonly message: RateLimiter;
  };
};

export const currentUser = (res: Response): User | null =>
  (res.locals.user as User | null | undefined) ?? null;

export const context = (res: Response): Context => ({
  user: currentUser(res),
  csrf: String(res.locals.csrf ?? ''),
  flash: res.locals.flash as Flash | undefined,
});

export const render = (res: Response, spec: PageSpec, status = 200): void => {
  res
    .status(status)
    .type('html')
    .send(layout(context(res), spec));
};

export const renderError = (res: Response, status: number, message: string): void =>
  render(res, errorPage(status, message), status);

export const parseId = (value: unknown): number | null => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

export const field = (req: Request, name: string): string => {
  const value = (req.body as Record<string, unknown> | undefined)?.[name];
  return typeof value === 'string' ? value : '';
};

export const clientIp = (req: Request): string => req.get('cf-connecting-ip') ?? req.ip ?? 'unknown';

export const safeNext = (value: string): string =>
  value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') ? value : '/';

const cookieOptions = (req: Request, httpOnly = true) =>
  ({ httpOnly, sameSite: 'lax', secure: req.secure, path: '/' }) as const;

export const setFlash = (req: Request, res: Response, key: keyof typeof FLASH_MESSAGES): void => {
  res.cookie(FLASH_COOKIE, String(key), { ...cookieOptions(req), maxAge: 60_000 });
};

export const setSessionCookie = (req: Request, res: Response, id: string): void => {
  res.cookie(SESSION_COOKIE, id, { ...cookieOptions(req), maxAge: SESSION_TTL_SECONDS * 1000 });
};

export const clearSessionCookie = (req: Request, res: Response): void => {
  res.clearCookie(SESSION_COOKIE, cookieOptions(req));
};

export const securityHeaders = (_req: Request, res: Response, next: NextFunction): void => {
  res.set({
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  next();
};

export const sessionAndCsrf =
  (db: Db) =>
  (req: Request, res: Response, next: NextFunction): void => {
    const cookies = parseCookies(req.headers.cookie);
    const sid = cookies[SESSION_COOKIE];
    res.locals.user = sid ? (findSessionUser(db, sid) ?? null) : null;

    const existing = cookies[CSRF_COOKIE];
    const csrf = existing && existing.length >= 20 ? existing : randomToken();
    if (csrf !== existing) res.cookie(CSRF_COOKIE, csrf, cookieOptions(req));
    res.locals.csrf = csrf;

    const flashKey = cookies[FLASH_COOKIE];
    if (flashKey) {
      res.locals.flash = FLASH_MESSAGES[flashKey];
      res.clearCookie(FLASH_COOKIE, cookieOptions(req));
    }

    // Multipart bodies (avatar uploads) are parsed later, so their forms carry the token in the address.
    const token = req.is('multipart/form-data') ? String(req.query._csrf ?? '') : field(req, '_csrf');
    if (req.method === 'POST' && !safeEqual(token, existing ?? '')) {
      renderError(
        res,
        403,
        'Your form expired or came from another site. Please go back, reload the page and try again.',
      );
      return;
    }
    next();
  };

const NOT_A_VISIT = /^\/(assets\/|avatar\/|pictures\/tile\/|mosaic\.jpg$|favicon\.(svg|ico)$|healthz$)/;

/** Keeps members' last-visit times and counts guests for "who's online". */
export const trackVisits =
  (db: Db, presence: Presence) =>
  (req: Request, res: Response, next: NextFunction): void => {
    if (!NOT_A_VISIT.test(req.path)) {
      const user = currentUser(res);
      if (user) res.locals.user = touchActivity(db, user);
      else presence.seen(clientIp(req), Math.floor(Date.now() / 1000));
    }
    next();
  };

const GATE_EXEMPT =
  /^\/(account(\/|$)|logout$|assets\/|avatar\/|pictures\/tile\/|mosaic\.jpg$|favicon\.(svg|ico)$|healthz$)/;

/**
 * Holds a signed-in member on their account pages until they have chosen their own password and,
 * for moderators and administrators, turned on two-factor authentication.
 */
export const accountGate = (req: Request, res: Response, next: NextFunction): void => {
  const user = currentUser(res);
  if (!user || GATE_EXEMPT.test(req.path)) {
    next();
  } else if (user.must_change_password) {
    setFlash(req, res, 'change-password');
    res.redirect(303, '/account/password');
  } else if (isModerator(user) && user.totp_enabled_at === null) {
    setFlash(req, res, 'enrol-2fa');
    res.redirect(303, '/account/2fa');
  } else {
    next();
  }
};

export const requireUser = (req: Request, res: Response, next: NextFunction): void => {
  if (currentUser(res)) next();
  else res.redirect(303, `/login?next=${encodeURIComponent(req.originalUrl)}`);
};
