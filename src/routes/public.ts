import { Router } from 'express';
import { cachedBy } from '../cache.ts';
import { claimedMemberOf } from '../members.ts';
import { parsePage } from '../paging.ts';
import { canReply, canStartThread, isModerator } from '../permissions.ts';
import {
  findForum,
  findPost,
  findThread,
  findUserById,
  indexVersion,
  listForumSummaries,
  listForums,
  listMembers,
  listPosts,
  listThreads,
  POSTS_PER_PAGE,
  postPosition,
  searchPosts,
  siteTotals,
} from '../repo.ts';
import { avatarSvg } from '../views/avatar.ts';
import { CSS } from '../views/css.ts';
import {
  aboutPage,
  forumPage,
  indexPage,
  memberPage,
  membersPage,
  searchPage,
  threadPage,
} from '../views/pages.ts';
import { context, currentUser, type Deps, parseId, render, renderError } from '../web.ts';

export const publicRoutes = ({ db }: Deps): Router => {
  const router = Router();
  const index = cachedBy(
    () => indexVersion(db),
    () => ({ forums: listForumSummaries(db), totals: siteTotals(db) }),
  );

  router.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });

  router.get('/assets/site.css', (_req, res) => {
    res.type('css').set('Cache-Control', 'public, max-age=3600').send(CSS);
  });

  router.get('/', (_req, res) => {
    const { forums, totals } = index();
    render(res, indexPage(forums, totals, context(res)));
  });

  router.get('/avatar/:name', (req, res) => {
    const name = req.params.name.slice(0, 60);
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=86400').send(avatarSvg(name));
  });

  router.get('/forum/:id', (req, res) => {
    const id = parseId(req.params.id);
    const forum = id === null ? undefined : findForum(db, id);
    if (!forum) return renderError(res, 404, 'That board does not exist.');
    const threads = listThreads(db, forum.id, parsePage(req.query.page));
    render(res, forumPage(forum, threads, canStartThread(currentUser(res), forum)));
  });

  router.get('/thread/:id', (req, res) => {
    const id = parseId(req.params.id);
    const thread = id === null ? undefined : findThread(db, id);
    const user = currentUser(res);
    if (!thread || (thread.deleted_at !== null && !isModerator(user))) {
      return renderError(res, 404, 'That thread does not exist or has been removed.');
    }
    const posts = listPosts(db, thread.id, parsePage(req.query.page));
    const first = listPosts(db, thread.id, 1).items[0]?.id ?? null;
    render(res, threadPage(context(res), thread, posts, first, canReply(user, thread), listForums(db)));
  });

  router.get('/post/:id', (req, res) => {
    const id = parseId(req.params.id);
    const post = id === null ? undefined : findPost(db, id);
    if (!post || post.deleted_at !== null)
      return renderError(res, 404, 'That post does not exist or has been removed.');
    const page = Math.ceil(postPosition(db, post) / POSTS_PER_PAGE);
    res.redirect(`/thread/${post.thread_id}${page > 1 ? `?page=${page}` : ''}#post-${post.id}`);
  });

  router.get('/members', (req, res) => {
    render(res, membersPage(listMembers(db, parsePage(req.query.page))));
  });

  router.get('/member/:id', (req, res) => {
    const id = parseId(req.params.id);
    const member = id === null ? undefined : findUserById(db, id);
    if (!member) return renderError(res, 404, 'That member does not exist.');
    render(res, memberPage(context(res), member, claimedMemberOf(db, member.id)));
  });

  router.get('/search', (req, res) => {
    const q = (typeof req.query.q === 'string' ? req.query.q : '').trim().slice(0, 200);
    render(res, searchPage(q, searchPosts(db, q, parsePage(req.query.page))));
  });

  router.get('/about', (_req, res) => {
    render(res, aboutPage());
  });

  return router;
};
