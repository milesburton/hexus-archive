import { type Request, type Response, Router } from 'express';
import { parsePage } from '../paging.ts';
import { findThread, listSubscriptions, subscribe, unsubscribe } from '../repo.ts';
import { subscriptionsPage } from '../views/pages.ts';
import {
  context,
  currentUser,
  type Deps,
  field,
  parseId,
  render,
  renderError,
  requireUser,
  safeNext,
  setFlash,
} from '../web.ts';

export const subscriptionRoutes = ({ db }: Deps): Router => {
  const router = Router();
  router.use(['/subscriptions', '/thread/:id/subscribe', '/thread/:id/unsubscribe'], requireUser);

  router.get('/subscriptions', (req, res) => {
    const user = currentUser(res);
    if (!user) return;
    render(res, subscriptionsPage(context(res), listSubscriptions(db, user.id, parsePage(req.query.page))));
  });

  const toggle = (on: boolean) => (req: Request, res: Response) => {
    const user = currentUser(res);
    const id = parseId(req.params.id);
    const thread = id === null ? undefined : findThread(db, id);
    if (!user || !thread || thread.deleted_at !== null)
      return renderError(res, 404, 'That thread does not exist.');
    if (on) subscribe(db, user.id, thread.id);
    else unsubscribe(db, user.id, thread.id);
    setFlash(req, res, on ? 'subscribed' : 'unsubscribed');
    const next = field(req, 'next');
    res.redirect(303, next ? safeNext(next) : `/thread/${thread.id}`);
  };

  router.post('/thread/:id/subscribe', toggle(true));
  router.post('/thread/:id/unsubscribe', toggle(false));

  return router;
};
