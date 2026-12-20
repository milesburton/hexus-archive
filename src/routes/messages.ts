import { type Response, Router } from 'express';
import type { User } from '../model.ts';
import { parsePage } from '../paging.ts';
import {
  blockUser,
  deleteMessageFor,
  findMessageFor,
  findUserById,
  findUserByName,
  hasBlocked,
  listBlocked,
  listMessages,
  MESSAGE_LIMITS,
  markMessageRead,
  sendMessage,
  unblockUser,
} from '../repo.ts';
import { blockedPage, composePage, type Draft, messagePage, messagesPage } from '../views/message-pages.ts';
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

const signedIn = (res: Response): User => {
  const user = currentUser(res);
  if (!user) throw new Error('requireUser must run first');
  return user;
};

/** One line: no control characters, collapsed spaces. */
const oneLine = (value: string): string =>
  value
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Unix line ends and no other control characters. */
const text = (value: string): string =>
  value
    .replace(/\r\n?/g, '\n')
    .replace(/[^\P{Cc}\n]|\p{Cf}/gu, '')
    .trim();

export const validateMessage = (draft: Draft): string | null => {
  if (draft.to.length === 0) return 'Who is the message for?';
  if (draft.subject.length === 0) return 'Please give your message a subject.';
  if (draft.subject.length > MESSAGE_LIMITS.subject)
    return `Keep the subject to ${MESSAGE_LIMITS.subject} characters.`;
  if (draft.body.length === 0) return 'Your message is empty.';
  if (draft.body.length > MESSAGE_LIMITS.body)
    return `Messages can be at most ${MESSAGE_LIMITS.body.toLocaleString('en-GB')} characters.`;
  return null;
};

const replySubject = (subject: string): string =>
  (/^re:/i.test(subject) ? subject : `Re: ${subject}`).slice(0, MESSAGE_LIMITS.subject);

const quoted = (body: string): string =>
  `${body
    .split('\n')
    .filter((line) => !line.startsWith('> '))
    .map((line) => `> ${line}`)
    .join('\n')}\n\n`;

export const messageRoutes = ({ db, limits }: Deps): Router => {
  const router = Router();
  router.use('/messages', requireUser);

  router.get('/messages', (req, res) => {
    render(
      res,
      messagesPage('inbox', listMessages(db, signedIn(res).id, 'inbox', parsePage(req.query.page))),
    );
  });

  router.get('/messages/sent', (req, res) => {
    render(res, messagesPage('sent', listMessages(db, signedIn(res).id, 'sent', parsePage(req.query.page))));
  });

  router.get('/messages/new', (req, res) => {
    const user = signedIn(res);
    const replyId = parseId(req.query.reply);
    const original = replyId === null ? undefined : findMessageFor(db, replyId, user.id);
    const draft: Draft =
      original && original.recipient_id === user.id
        ? { to: original.sender, subject: replySubject(original.subject), body: quoted(original.body) }
        : {
            to: typeof req.query.to === 'string' ? oneLine(req.query.to).slice(0, 50) : '',
            subject: '',
            body: '',
          };
    render(res, composePage(context(res), draft));
  });

  router.post('/messages/new', (req, res) => {
    const user = signedIn(res);
    const draft: Draft = {
      to: oneLine(field(req, 'to')),
      subject: oneLine(field(req, 'subject')),
      body: text(field(req, 'body')),
    };
    const problem = validateMessage(draft);
    if (problem) return render(res, composePage(context(res), draft, problem), 400);
    const recipient = findUserByName(db, draft.to);
    if (!recipient || recipient.banned_at !== null)
      return render(
        res,
        composePage(context(res), draft, `There is no member here called "${draft.to}".`),
        400,
      );
    if (recipient.id === user.id)
      return render(res, composePage(context(res), draft, 'You cannot send a message to yourself.'), 400);
    // Staff are never held back by a block, so moderation notices always arrive.
    if (user.role === 'member' && hasBlocked(db, recipient.id, user.id))
      return render(
        res,
        composePage(context(res), draft, `${recipient.username} is not accepting private messages from you.`),
        403,
      );
    if (!limits.message(`user:${user.id}`))
      return render(
        res,
        composePage(context(res), draft, 'You are sending messages too quickly. Please wait a few minutes.'),
        429,
      );
    sendMessage(db, {
      senderId: user.id,
      recipientId: recipient.id,
      subject: draft.subject,
      body: draft.body,
    });
    setFlash(req, res, 'message-sent');
    res.redirect(303, '/messages/sent');
  });

  router.get('/messages/blocked', (_req, res) => {
    render(res, blockedPage(context(res), listBlocked(db, signedIn(res).id)));
  });

  router.post('/messages/blocked', (req, res) => {
    const user = signedIn(res);
    const name = oneLine(field(req, 'username')).slice(0, 50);
    const other = name ? findUserByName(db, name) : undefined;
    const refuse = (error: string) =>
      render(res, blockedPage(context(res), listBlocked(db, user.id), error, name), 400);
    if (!other) return refuse(`There is no member here called "${name}".`);
    if (other.id === user.id) return refuse('You cannot block yourself.');
    if (other.role !== 'member')
      return refuse(
        'Moderators and administrators cannot be blocked. If one is bothering you, report it to an administrator.',
      );
    blockUser(db, user.id, other.id);
    setFlash(req, res, 'blocked');
    const next = field(req, 'next');
    res.redirect(303, next ? safeNext(next) : '/messages/blocked');
  });

  router.post('/messages/blocked/:id/delete', (req, res) => {
    const user = signedIn(res);
    const id = parseId(req.params.id);
    const other = id === null ? undefined : findUserById(db, id);
    if (!other) return renderError(res, 404, 'That member does not exist.');
    unblockUser(db, user.id, other.id);
    setFlash(req, res, 'unblocked');
    const next = field(req, 'next');
    res.redirect(303, next ? safeNext(next) : '/messages/blocked');
  });

  router.get('/messages/:id', (req, res) => {
    const user = signedIn(res);
    const id = parseId(req.params.id);
    const message = id === null ? undefined : findMessageFor(db, id, user.id);
    if (!message) return renderError(res, 404, 'That message does not exist.');
    if (message.recipient_id === user.id && message.read_at === null) {
      markMessageRead(db, message.id, user.id);
      res.locals.user = { ...user, unread_messages: Math.max(0, (user.unread_messages ?? 1) - 1) };
    }
    render(res, messagePage(context(res), message, user.id));
  });

  router.post('/messages/:id/delete', (req, res) => {
    const user = signedIn(res);
    const id = parseId(req.params.id);
    const message = id === null ? undefined : findMessageFor(db, id, user.id);
    if (!message) return renderError(res, 404, 'That message does not exist.');
    deleteMessageFor(db, message.id, user.id);
    setFlash(req, res, 'message-deleted');
    res.redirect(303, message.recipient_id === user.id ? '/messages' : '/messages/sent');
  });

  return router;
};
