import { type Html, html, raw } from '../html.ts';
import type { User } from '../model.ts';
import { isAdmin, isModerator } from '../permissions.ts';

export const SITE_NAME = 'Hexus Archive @ MilesBurton.com';

export type Nav = 'forums' | 'search' | 'members' | 'register' | 'login' | 'moderation' | 'admin' | '';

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

const userBar = (ctx: Context): Html =>
  ctx.user
    ? html`Logged in as <a href="/member/${ctx.user.id}"><strong>${ctx.user.username}</strong></a>
        <form class="inline-form" method="post" action="/logout">${csrfField(ctx)}
          <button class="btn-small" type="submit">Log out</button></form>`
    : html`<a href="/login">Log in</a> · <a href="/register">Register</a>`;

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

export const layout = (ctx: Context, spec: PageSpec): string => {
  const nav = spec.nav ?? '';
  return html`<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${spec.title} — ${SITE_NAME}</title>
<link rel="stylesheet" href="/assets/site.css">
</head>
<body>
<a class="skip-link" href="#main">Skip to main content</a>
<header id="header">
  <div id="header-inner">
    <div>
      <a class="logo" href="/"><span>Hexus</span> Archive <small>@ MilesBurton.com</small></a>
      <div class="header-tagline">Community Discussion Forums</div>
    </div>
    <div class="header-user">${userBar(ctx)}</div>
  </div>
</header>
<nav id="navbar" aria-label="Main">
  <div id="navbar-inner">
    <ul>
      ${tab(nav, 'forums', '/', 'Forums')}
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
  </div>
</nav>
${breadcrumbs(spec.crumbs ?? [])}
<main id="main" tabindex="-1">
${flashBox(ctx.flash)}
${spec.body}
</main>
<footer id="footer">
  <div id="footer-inner">
    ${SITE_NAME} · A community home for former Hexus.net forum members ·
    Not affiliated with Hexus or its former owners ·
    <a href="/about">About and removal requests</a>
  </div>
</footer>
</body>
</html>`.__html;
};
