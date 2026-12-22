import express, { type NextFunction, type Request, type Response } from 'express';
import type { Db } from './db.ts';
import { createPresence } from './presence.ts';
import { accountRoutes } from './routes/account.ts';
import { authRoutes } from './routes/auth.ts';
import { memberRoutes } from './routes/members.ts';
import { messageRoutes } from './routes/messages.ts';
import { pictureRoutes } from './routes/pictures.ts';
import { postingRoutes } from './routes/posting.ts';
import { profileRoutes } from './routes/profile.ts';
import { publicRoutes } from './routes/public.ts';
import { staffRoutes } from './routes/staff.ts';
import { subscriptionRoutes } from './routes/subscriptions.ts';
import { createRateLimiter } from './security.ts';
import { accountGate, type Deps, renderError, securityHeaders, sessionAndCsrf, trackVisits } from './web.ts';

const MINUTE = 60_000;

export const defaultLimits = (): Deps['limits'] => ({
  login: createRateLimiter(10, 15 * MINUTE),
  twoFactor: createRateLimiter(5, 15 * MINUTE),
  register: createRateLimiter(5, 60 * MINUTE),
  post: createRateLimiter(20, 10 * MINUTE),
  report: createRateLimiter(10, 60 * MINUTE),
  message: createRateLimiter(10, 10 * MINUTE),
});

export type AppOptions = {
  readonly db: Db;
  readonly trustProxy?: string;
  readonly limits?: Deps['limits'];
};

export const createApp = ({
  db,
  trustProxy = 'loopback',
  limits = defaultLimits(),
}: AppOptions): express.Express => {
  const deps: Deps = { db, limits, presence: createPresence() };
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.use(securityHeaders);
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(sessionAndCsrf(db));
  app.use(trackVisits(db, deps.presence));
  app.use(accountGate);
  app.use(publicRoutes(deps));
  app.use(pictureRoutes(deps));
  app.use(memberRoutes(deps));
  app.use(authRoutes(deps));
  app.use(profileRoutes(deps));
  app.use(messageRoutes(deps));
  app.use(subscriptionRoutes(deps));
  app.use(accountRoutes(deps));
  app.use(postingRoutes(deps));
  app.use(staffRoutes(deps));
  app.use((_req: Request, res: Response) => renderError(res, 404, 'There is nothing at this address.'));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    renderError(res, 500, 'The server hit a problem. Please try again.');
  });
  return app;
};
