import busboy from 'busboy';
import { type Request, type Response, Router } from 'express';
import { AVATAR_MAX_BYTES, checkAvatar } from '../avatars.ts';
import type { User } from '../model.ts';
import { deleteAvatar, findAvatar, PROFILE_LIMITS, setAvatar, updateProfile } from '../repo.ts';
import { profilePage } from '../views/account-pages.ts';
import {
  context,
  currentUser,
  type Deps,
  field,
  parseId,
  render,
  renderError,
  requireUser,
  setFlash,
} from '../web.ts';

const signedIn = (res: Response): User => {
  const user = currentUser(res);
  if (!user) throw new Error('requireUser must run first');
  return user;
};

/** One line of plain text: no control characters, collapsed spaces. */
const oneLine = (value: string): string =>
  value
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Several lines of plain text: Unix line ends, no other control characters, no trailing blank lines. */
const lines = (value: string): string =>
  value
    .replace(/\r\n?/g, '\n')
    .replace(/[^\P{Cc}\n]|\p{Cf}/gu, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export type ProfileInput = { readonly location: string; readonly about: string; readonly signature: string };

export const validateProfile = (input: ProfileInput): string | null => {
  if (input.location.length > PROFILE_LIMITS.location)
    return `Keep your location to ${PROFILE_LIMITS.location} characters.`;
  if (input.about.length > PROFILE_LIMITS.about)
    return `Keep "about you" to ${PROFILE_LIMITS.about} characters.`;
  if (input.signature.length > PROFILE_LIMITS.signature)
    return `Keep your signature to ${PROFILE_LIMITS.signature} characters.`;
  if (input.signature.split('\n').length > PROFILE_LIMITS.signatureLines)
    return `Keep your signature to ${PROFILE_LIMITS.signatureLines} lines.`;
  return null;
};

type Upload = { readonly data: Buffer; readonly tooBig: boolean };

/** Reads the single "avatar" file from a multipart form, stopping just past the size limit. */
const readUpload = (req: Request): Promise<Upload> =>
  new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let tooBig = false;
    const bb = busboy({ headers: req.headers, limits: { files: 1, fileSize: AVATAR_MAX_BYTES, fields: 5 } });
    bb.on('file', (name, stream) => {
      if (name !== 'avatar') {
        stream.resume();
        return;
      }
      stream.on('data', (chunk: Buffer) => parts.push(chunk));
      stream.on('limit', () => {
        tooBig = true;
      });
    });
    bb.on('close', () => resolve({ data: Buffer.concat(parts), tooBig }));
    bb.on('error', reject);
    req.pipe(bb);
  });

export const profileRoutes = ({ db, limits }: Deps): Router => {
  const router = Router();

  router.get('/avatar/u/:id', (req, res) => {
    const id = parseId(req.params.id);
    const avatar = id === null ? undefined : findAvatar(db, id);
    if (!avatar) return renderError(res, 404, 'No such avatar.');
    res
      .type(avatar.mime)
      .set('Cache-Control', 'public, max-age=86400')
      .set('Content-Disposition', 'inline')
      .send(avatar.data);
  });

  router.use('/account/profile', requireUser);

  router.get('/account/profile', (_req, res) => {
    render(res, profilePage(context(res), signedIn(res)));
  });

  router.post('/account/profile', (req, res) => {
    const user = signedIn(res);
    const input: ProfileInput = {
      location: oneLine(field(req, 'location')),
      about: lines(field(req, 'about')),
      signature: lines(field(req, 'signature')),
    };
    const error = validateProfile(input);
    if (error) return render(res, profilePage(context(res), { ...user, ...input }, error), 400);
    updateProfile(db, user.id, input);
    setFlash(req, res, 'profile-saved');
    res.redirect(303, '/account/profile');
  });

  router.post('/account/profile/avatar', async (req, res) => {
    const user = signedIn(res);
    if (!limits.report(`avatar:${user.id}`)) {
      setFlash(req, res, 'slow-down');
      return res.redirect(303, '/account/profile');
    }
    if (!req.is('multipart/form-data')) {
      return render(res, profilePage(context(res), user, 'Choose a picture to upload.'), 400);
    }
    const upload = await readUpload(req);
    const check = upload.tooBig
      ? ({ ok: false, error: 'That picture is too big. The limit is 100 KB.' } as const)
      : checkAvatar(upload.data);
    if (!check.ok) return render(res, profilePage(context(res), user, check.error), 400);
    setAvatar(db, user.id, check.info.mime, upload.data);
    setFlash(req, res, 'avatar-saved');
    res.redirect(303, '/account/profile');
  });

  router.post('/account/profile/avatar/delete', (req, res) => {
    deleteAvatar(db, signedIn(res).id);
    setFlash(req, res, 'avatar-removed');
    res.redirect(303, '/account/profile');
  });

  return router;
};
