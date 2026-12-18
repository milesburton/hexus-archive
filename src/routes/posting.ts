import { Router } from 'express';
import {
  canDeletePost,
  canEditPost,
  canReply,
  canReport,
  canStartThread,
  isModerator,
} from '../permissions.ts';
import {
  addReply,
  createReport,
  createThread,
  editPost,
  findForum,
  findPost,
  findThread,
  isFirstPost,
  logAction,
  softDeletePost,
} from '../repo.ts';
import { editPostPage, newThreadPage } from '../views/pages.ts';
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

const MAX_BODY = 20_000;
const MAX_TITLE = 200;

export const validatePost = (body: string): string | null => {
  if (body.trim().length === 0) return 'Your post is empty.';
  if (body.length > MAX_BODY) return `Posts can be at most ${MAX_BODY.toLocaleString('en-GB')} characters.`;
  return null;
};

export const postingRoutes = ({ db, limits }: Deps): Router => {
  const router = Router();
  router.use(
    ['/forum/:id/new-thread', '/thread/:id/reply', '/post/:id/edit', '/post/:id/delete', '/post/:id/report'],
    requireUser,
  );

  router.get('/forum/:id/new-thread', (req, res) => {
    const id = parseId(req.params.id);
    const forum = id === null ? undefined : findForum(db, id);
    if (!forum) return renderError(res, 404, 'That board does not exist.');
    if (!canStartThread(currentUser(res), forum))
      return renderError(res, 403, 'You cannot start threads on this board.');
    render(res, newThreadPage(context(res), forum));
  });

  router.post('/forum/:id/new-thread', (req, res) => {
    const id = parseId(req.params.id);
    const forum = id === null ? undefined : findForum(db, id);
    const user = currentUser(res);
    if (!forum) return renderError(res, 404, 'That board does not exist.');
    if (!user || !canStartThread(user, forum))
      return renderError(res, 403, 'You cannot start threads on this board.');
    const title = field(req, 'title').trim();
    const body = field(req, 'body');
    const values = { title, body };
    const problem =
      title.length === 0
        ? 'Please give your thread a title.'
        : title.length > MAX_TITLE
          ? `Titles can be at most ${MAX_TITLE} characters.`
          : validatePost(body);
    if (problem) return render(res, newThreadPage(context(res), forum, problem, values), 400);
    if (!limits.post(`user:${user.id}`)) {
      return render(
        res,
        newThreadPage(context(res), forum, 'You are posting too quickly. Please wait a few minutes.', values),
        429,
      );
    }
    const threadId = createThread(db, { forumId: forum.id, title, body: body.trim(), user });
    res.redirect(303, `/thread/${threadId}`);
  });

  router.post('/thread/:id/reply', (req, res) => {
    const id = parseId(req.params.id);
    const thread = id === null ? undefined : findThread(db, id);
    const user = currentUser(res);
    if (!thread || thread.deleted_at !== null) return renderError(res, 404, 'That thread does not exist.');
    if (!user || !canReply(user, thread)) return renderError(res, 403, 'You cannot reply to this thread.');
    const body = field(req, 'body');
    const problem = validatePost(body);
    if (problem) return renderError(res, 400, problem);
    if (!limits.post(`user:${user.id}`)) {
      setFlash(req, res, 'slow-down');
      return res.redirect(303, `/thread/${thread.id}`);
    }
    const postId = addReply(db, { threadId: thread.id, body: body.trim(), user });
    res.redirect(303, `/post/${postId}`);
  });

  const loadEditable = (rawId: unknown) => {
    const id = parseId(rawId);
    const post = id === null ? undefined : findPost(db, id);
    const thread = post ? findThread(db, post.thread_id) : undefined;
    return post && thread ? { post, thread } : null;
  };

  router.get('/post/:id/edit', (req, res) => {
    const found = loadEditable(req.params.id);
    if (!found) return renderError(res, 404, 'That post does not exist.');
    if (!canEditPost(currentUser(res), found.post, found.thread))
      return renderError(res, 403, 'You cannot edit this post.');
    render(res, editPostPage(context(res), found.post, found.thread));
  });

  router.post('/post/:id/edit', (req, res) => {
    const found = loadEditable(req.params.id);
    const user = currentUser(res);
    if (!found) return renderError(res, 404, 'That post does not exist.');
    if (!user || !canEditPost(user, found.post, found.thread))
      return renderError(res, 403, 'You cannot edit this post.');
    const body = field(req, 'body');
    const problem = validatePost(body);
    if (problem)
      return render(res, editPostPage(context(res), { ...found.post, body }, found.thread, problem), 400);
    editPost(db, found.post.id, body.trim(), user.id);
    if (found.post.user_id !== user.id) {
      logAction(db, { actorId: user.id, action: 'edit', targetType: 'post', targetId: found.post.id });
    }
    setFlash(req, res, 'saved');
    res.redirect(303, `/post/${found.post.id}`);
  });

  router.post('/post/:id/delete', (req, res) => {
    const found = loadEditable(req.params.id);
    const user = currentUser(res);
    if (!found) return renderError(res, 404, 'That post does not exist.');
    if (!user || !canDeletePost(user, found.post, found.thread))
      return renderError(res, 403, 'You cannot delete this post.');
    if (isFirstPost(db, found.post)) {
      return renderError(
        res,
        400,
        'The first post starts the thread. Ask a moderator to remove the whole thread.',
      );
    }
    softDeletePost(db, found.post);
    if (isModerator(user) && found.post.user_id !== user.id) {
      logAction(db, { actorId: user.id, action: 'delete', targetType: 'post', targetId: found.post.id });
    }
    setFlash(req, res, 'deleted');
    res.redirect(303, `/thread/${found.thread.id}`);
  });

  router.post('/post/:id/report', (req, res) => {
    const found = loadEditable(req.params.id);
    const user = currentUser(res);
    if (!found) return renderError(res, 404, 'That post does not exist.');
    if (!user || !canReport(user, found.post)) return renderError(res, 403, 'You cannot report this post.');
    const reason = field(req, 'reason').trim().slice(0, 500);
    if (!reason) return renderError(res, 400, 'Please say why you are reporting the post.');
    if (!limits.report(`user:${user.id}`)) {
      setFlash(req, res, 'slow-down');
      return res.redirect(303, `/post/${found.post.id}`);
    }
    createReport(db, found.post.id, user.id, reason);
    setFlash(req, res, 'reported');
    res.redirect(303, `/post/${found.post.id}`);
  });

  return router;
};
