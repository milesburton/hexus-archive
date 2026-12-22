import { Router } from 'express';
import { articleForThread, articleYears, listArticles, SECTION_LABELS, TYPE_LABELS } from '../articles.ts';
import { cachedBy } from '../cache.ts';
import { claimedMemberOf } from '../members.ts';
import { parsePage } from '../paging.ts';
import { canReply, canStartThread, isModerator } from '../permissions.ts';
import {
  findForum,
  findPost,
  findThread,
  findUserById,
  hasBlocked,
  indexVersion,
  isSubscribed,
  listForumSummaries,
  listForums,
  listMembers,
  listNewThreads,
  listOnlineMembers,
  listPosts,
  listThreads,
  markAllRead,
  markThreadRead,
  POSTS_PER_PAGE,
  postPosition,
  readTimes,
  type SearchInput,
  search,
  siteTotals,
  VISIT_GAP_SECONDS,
} from '../repo.ts';
import { avatarSvg } from '../views/avatar.ts';
import { CSS } from '../views/css.ts';
import { FAVICON_SVG, newSince } from '../views/icons.ts';
import { newsPage } from '../views/news-pages.ts';
import {
  aboutPage,
  forumPage,
  indexPage,
  memberPage,
  membersPage,
  newPostsPage,
  searchPage,
  threadPage,
} from '../views/pages.ts';
import {
  context,
  currentUser,
  type Deps,
  parseId,
  render,
  renderError,
  requireUser,
  setFlash,
} from '../web.ts';

export const publicRoutes = ({ db, presence }: Deps): Router => {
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

  router.get('/favicon.svg', (_req, res) => {
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=86400').send(FAVICON_SVG);
  });

  router.get('/favicon.ico', (_req, res) => {
    res.redirect(301, '/favicon.svg');
  });

  router.get('/', (_req, res) => {
    const { forums, totals } = index();
    const t = Math.floor(Date.now() / 1000);
    const online = { members: listOnlineMembers(db, t), guests: presence.guests(t, VISIT_GAP_SECONDS) };
    render(res, indexPage(forums, totals, context(res), online, t));
  });

  router.get('/new', (req, res) => {
    const user = currentUser(res);
    const since = newSince(user, Math.floor(Date.now() / 1000));
    render(
      res,
      newPostsPage(context(res), listNewThreads(db, user?.id ?? 0, since, parsePage(req.query.page)), since),
    );
  });

  router.post('/new/mark-read', requireUser, (req, res) => {
    const user = currentUser(res);
    if (user) markAllRead(db, user.id);
    setFlash(req, res, 'marked-read');
    res.redirect(303, '/new');
  });

  router.get('/avatar/:name', (req, res) => {
    const name = req.params.name.slice(0, 60);
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=86400').send(avatarSvg(name));
  });

  router.get('/forum/:id', (req, res) => {
    const id = parseId(req.params.id);
    const forum = id === null ? undefined : findForum(db, id);
    if (!forum) return renderError(res, 404, 'That board does not exist.');
    const user = currentUser(res);
    const threads = listThreads(db, forum.id, parsePage(req.query.page));
    const reads = user
      ? readTimes(
          db,
          user.id,
          threads.items.map((t) => t.id),
        )
      : new Map<number, number>();
    render(res, forumPage(context(res), forum, threads, canStartThread(user, forum), reads));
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
    if (user) markThreadRead(db, user.id, thread.id);
    const subscribed = user ? isSubscribed(db, user.id, thread.id) : null;
    const article = articleForThread(db, thread.legacy_id);
    render(
      res,
      threadPage(
        context(res),
        thread,
        posts,
        first,
        canReply(user, thread),
        listForums(db),
        subscribed,
        article,
      ),
    );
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
    const viewer = currentUser(res);
    const blocked = viewer && viewer.id !== member.id ? hasBlocked(db, viewer.id, member.id) : null;
    render(res, memberPage(context(res), member, claimedMemberOf(db, member.id), blocked));
  });

  router.get('/search', (req, res) => {
    const text = (name: string, max: number): string =>
      (typeof req.query[name] === 'string' ? String(req.query[name]) : '').trim().slice(0, max);
    const forumId = parseId(req.query.forum);
    const input: SearchInput = {
      q: text('q', 200),
      author: text('author', 50),
      forumId: forumId !== null && findForum(db, forumId) ? forumId : null,
      titlesOnly: req.query.titles === '1',
    };
    render(res, searchPage(input, search(db, input, parsePage(req.query.page)), listForums(db)));
  });

  router.get('/news', (req, res) => {
    const text = (name: string, max: number): string =>
      (typeof req.query[name] === 'string' ? String(req.query[name]) : '').trim().slice(0, max);
    const known = (value: string, labels: Readonly<Record<string, string>>): string | null =>
      Object.hasOwn(labels, value) ? value : null;
    const years = articleYears(db);
    const year = Number.parseInt(text('year', 4), 10);
    const filter = {
      section: known(text('section', 20), SECTION_LABELS),
      type: known(text('type', 20), TYPE_LABELS),
      year: years.includes(year) ? year : null,
      q: text('q', 100),
    };
    render(res, newsPage(listArticles(db, filter, parsePage(req.query.page)), filter, years));
  });

  router.get('/about', (_req, res) => {
    render(res, aboutPage());
  });

  return router;
};
