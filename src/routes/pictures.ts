import { Router } from 'express';
import { createBackground } from '../mosaic/background.ts';
import { findTile, listTiles, setTileHidden, tileThumb } from '../mosaic/tiles.ts';
import { isModerator } from '../permissions.ts';
import { logAction } from '../repo.ts';
import { picturesPage } from '../views/picture-pages.ts';
import { context, currentUser, type Deps, parseId, render, renderError, setFlash } from '../web.ts';

const HOUR = 3600;

export const pictureRoutes = ({ db }: Deps): Router => {
  const router = Router();
  const background = createBackground(db);
  // Build now rather than on the first visitor's request: it takes several seconds with hundreds of tiles.
  const warm = (): void => void background().catch((err: unknown) => console.error(err));
  warm();
  // The selection changes daily; checking hourly builds the new one before a visitor asks.
  setInterval(warm, 3_600_000).unref();

  router.get('/mosaic.jpg', async (req, res) => {
    const image = await background();
    if (!image) {
      res.status(404).end();
    } else if (req.get('if-none-match') === image.etag) {
      res.set({ 'Cache-Control': 'public, max-age=300', ETag: image.etag }).status(304).end();
    } else {
      res
        .set({ 'Cache-Control': 'public, max-age=300', ETag: image.etag })
        .type('image/jpeg')
        .send(image.body);
    }
  });

  router.get('/pictures', (_req, res) => {
    const staff = isModerator(currentUser(res));
    render(res, picturesPage(context(res), listTiles(db, staff), staff));
  });

  router.get('/pictures/tile/:file', (req, res) => {
    const match = /^(\d+)\.jpg$/.exec(req.params.file);
    const id = parseId(match?.[1]);
    const tile = id === null ? undefined : findTile(db, id);
    const thumb = tile ? tileThumb(db, tile.id) : undefined;
    if (!tile || !thumb || (tile.hidden_at !== null && !isModerator(currentUser(res)))) {
      res.status(404).end();
      return;
    }
    res
      .type('image/jpeg')
      .set('Cache-Control', tile.hidden_at === null ? `public, max-age=${24 * HOUR}` : 'private, no-store')
      .send(thumb);
  });

  for (const action of ['hide', 'show'] as const) {
    router.post(`/pictures/:id/${action}`, (req, res) => {
      const user = currentUser(res);
      if (!user || !isModerator(user)) return renderError(res, 403, 'You do not have permission to do that.');
      const id = parseId(req.params.id);
      if (id === null || !setTileHidden(db, id, action === 'hide', user.id))
        return renderError(res, 404, `That picture is not there to ${action}.`);
      logAction(db, { actorId: user.id, action: `${action}-picture`, targetType: 'picture', targetId: id });
      warm();
      setFlash(req, res, 'saved');
      res.redirect(303, `/pictures#tile-${id}`);
    });
  }

  return router;
};
