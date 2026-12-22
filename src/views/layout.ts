import { type Html, html, raw } from '../html.ts';
import type { User } from '../model.ts';
import { isAdmin, isModerator } from '../permissions.ts';
import { userAvatarHref } from './avatar.ts';
import { clock, time } from './components.ts';
import { LOGO_MARK } from './icons.ts';

export const SITE_NAME = 'Hexus Archive @ MilesBurton.com';

export type Nav =
  'forums' | 'news' | 'new' | 'search' | 'members' | 'register' | 'login' | 'moderation' | 'admin' | '';

export type Crumb = { readonly label: string; readonly href?: string };

export type Context = {
  readonly user: User | null;
  readonly csrf: string;
  readonly flash?: Flash | undefined;
};

export type Flash = { readonly kind: 'ok' | 'error'; readonly text: string };

export type PageSpec = {
  readonly title: string;
  readonly body: Html;
  readonly nav?: Nav;
  readonly crumbs?: readonly Crumb[];
  readonly search?: string;
};

export const csrfField = (ctx: Context): Html => html`<input type="hidden" name="_csrf" value="${ctx.csrf}">`;

const tab = (current: Nav, key: Nav, href: string, label: string): Html =>
  html`<li><a class="navtab" href="${href}"${current === key ? raw(' aria-current="page"') : ''}>${label}</a></li>`;

const messagesLabel = (unread: number): Html =>
  unread > 0 ? html`<strong>Private messages: ${unread} unread</strong>` : html`Private messages`;

const subscriptionsLabel = (updated: number): Html =>
  updated > 0 ? html`<strong>Subscriptions: ${updated} updated</strong>` : html`Subscriptions`;

const userPanel = (ctx: Context, nav: Nav): Html =>
  ctx.user
    ? html`<div class="welcome">
        <img class="welcome-avatar" src="${userAvatarHref(ctx.user)}" alt="" width="40" height="40">
        <div>Welcome back, <a href="/member/${ctx.user.id}"><strong>${ctx.user.username}</strong></a>.
          ${ctx.user.last_visit_at !== null ? html`<div class="welcome-links">Last visit: ${time(ctx.user.last_visit_at)}</div>` : ''}
          <div class="welcome-links"><a href="/messages">${messagesLabel(ctx.user.unread_messages ?? 0)}</a> · <a href="/subscriptions">${subscriptionsLabel(ctx.user.subscription_updates ?? 0)}</a> · <a href="/account">Your account</a>
            <form class="inline-form" method="post" action="/logout">${csrfField(ctx)}
              <button class="link-button" type="submit">Log out</button></form></div></div>
      </div>`
    : nav === 'login'
      ? html`<div class="welcome">Welcome, guest. <a href="/register">Register</a> to join in.</div>`
      : html`<form class="quick-login" method="post" action="/login" aria-label="Log in">${csrfField(ctx)}
        <label for="ql-user">User name</label><input id="ql-user" type="text" name="username" autocomplete="username" required>
        <label for="ql-pass">Password</label><input id="ql-pass" type="password" name="password" autocomplete="current-password" required>
        <button class="btn-small" type="submit">Log in</button>
        <a class="ql-register" href="/register">Register</a>
      </form>
      <div class="ql-links"><a href="/login">Log in</a> · <a href="/register">Register</a></div>`;

const breadcrumbs = (crumbs: readonly Crumb[]): Html => {
  const all: readonly Crumb[] = [{ label: 'Forums', href: '/' }, ...crumbs];
  return html`<nav id="breadcrumb" aria-label="Breadcrumb"><ol>${all.map((c, i) =>
    i < all.length - 1 && c.href
      ? html`<li><a href="${c.href}">${c.label}</a></li>`
      : html`<li><span aria-current="page">${c.label}</span></li>`,
  )}</ol></nav>`;
};

const flashBox = (flash: Flash | undefined): Html =>
  flash
    ? html`<div class="flash${flash.kind === 'error' ? ' flash-error' : ''}" role="${flash.kind === 'error' ? 'alert' : 'status'}">${flash.text}</div>`
    : html``;

export const layout = (ctx: Context, spec: PageSpec, nowUnix = Math.floor(Date.now() / 1000)): string => {
  const nav = spec.nav ?? '';
  return html`<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${spec.title} — ${SITE_NAME}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/site.css">
</head>
<body>
<a class="skip-link" href="#main">Skip to main content</a>
<div id="page">
<header id="header">
  <a class="logo" href="/">${LOGO_MARK}<span class="logo-text"><span class="logo-name">Hexus Archive</span>
    <span class="logo-tagline">Enthusiast forums, rescued and reopened</span></span></a>
  <div class="header-user">${userPanel(ctx, nav)}</div>
</header>
<nav id="navbar" aria-label="Main">
  <ul>
    ${tab(nav, 'forums', '/', 'Forums')}
    ${tab(nav, 'news', '/news', 'News and reviews')}
    ${tab(nav, 'new', '/new', 'New posts')}
    ${tab(nav, 'search', '/search', 'Search')}
    ${tab(nav, 'members', '/members', 'Members')}
    ${isModerator(ctx.user) ? tab(nav, 'moderation', '/mod', 'Moderation') : ''}
    ${isAdmin(ctx.user) ? tab(nav, 'admin', '/admin', 'Admin') : ''}
    ${ctx.user ? '' : tab(nav, 'register', '/register', 'Register')}
  </ul>
  <form class="nav-search" method="get" action="/search" role="search" aria-label="Quick search">
    <label for="nav-q" class="visually-hidden">Search the forums</label>
    <input id="nav-q" type="search" name="q" placeholder="Search…" value="${spec.search ?? ''}">
    <button type="submit">Go</button>
  </form>
</nav>
${breadcrumbs(spec.crumbs ?? [])}
<main id="main" tabindex="-1">
${flashBox(ctx.flash)}
${spec.body}
</main>
<footer id="footer">
  <div class="footer-links"><a href="/">Forums</a> · <a href="/news">News and reviews</a> · <a href="/new">New posts</a> · <a href="/members">Members</a> · <a href="/search">Search</a> · <a href="/pictures">Background pictures</a> · <a href="/about">About and removal requests</a> · <a href="#main">Top</a></div>
  <div class="footer-small">All times are UK time. The time now is ${clock(nowUnix)}.<br>
    ${SITE_NAME} · A home for former Hexus.net forum members · Not affiliated with Hexus or its former owners</div>
</footer>
</div>
</body>
</html>`.__html;
};
