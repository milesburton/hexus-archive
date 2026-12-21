import {
  type Article,
  type ArticleFilter,
  categoryLabel,
  SECTION_LABELS,
  TYPE_LABELS,
  waybackUrl,
} from '../articles.ts';
import { type Html, html } from '../html.ts';
import type { Page } from '../model.ts';
import { pagination, time } from './components.ts';
import type { PageSpec } from './layout.ts';

/** The /news address for a filter, leaving out whatever is unset. */
export const newsHref = (f: ArticleFilter): string => {
  const params = new URLSearchParams();
  if (f.section) params.set('section', f.section);
  if (f.type) params.set('type', f.type);
  if (f.year) params.set('year', String(f.year));
  if (f.q) params.set('q', f.q);
  const query = params.toString();
  return query ? `/news?${query}` : '/news';
};

const sectionTabs = (f: ArticleFilter): Html => {
  const tab = (section: string | null, label: string): Html =>
    f.section === section
      ? html`<li><span aria-current="page">${label}</span></li>`
      : html`<li><a href="${newsHref({ ...f, section })}">${label}</a></li>`;
  return html`<nav class="tabs" aria-label="News sections">
  <ul>${tab(null, 'All')}${Object.entries(SECTION_LABELS).map(([key, label]) => tab(key, label))}</ul>
</nav>`;
};

const filterForm = (f: ArticleFilter, years: readonly number[]): Html => html`
  <form class="search-form" method="get" action="/news" role="search" aria-label="Find articles">
    ${f.section ? html`<input type="hidden" name="section" value="${f.section}">` : ''}
    <div class="search-fields">
      <div>
        <label for="news-q">Headline words</label>
        <input id="news-q" type="search" name="q" value="${f.q}" maxlength="100">
      </div>
      <div>
        <label for="news-type">Kind</label>
        <select id="news-type" name="type">
          <option value="">Everything</option>
          ${Object.entries(TYPE_LABELS).map(([key, label]) => html`<option value="${key}"${key === f.type ? html` selected` : ''}>${label}</option>`)}
        </select>
      </div>
      <div>
        <label for="news-year">Year</label>
        <select id="news-year" name="year">
          <option value="">Any year</option>
          ${years.map((y) => html`<option value="${y}"${y === f.year ? html` selected` : ''}>${y}</option>`)}
        </select>
      </div>
    </div>
    <div><button class="btn" type="submit">Show</button></div>
  </form>`;

const kind = (a: Article): string =>
  [SECTION_LABELS[a.section] ?? a.section, TYPE_LABELS[a.type] ?? a.type, categoryLabel(a.category)].join(
    ' › ',
  );

const articleItem = (
  a: Article,
  i: number,
): Html => html`<li class="news-item ${i % 2 === 0 ? 'alt1' : 'alt2'}">
  <h2 class="news-title"><a href="${a.url}">${a.title}</a></h2>
  <p class="news-meta">${time(a.published_at)} · ${kind(a)}</p>
  ${a.summary ? html`<p class="news-summary">${a.summary}</p>` : ''}
  <ul class="inline-list news-links">
    <li><a href="${a.url}">Read<span class="visually-hidden"> “${a.title}”</span> on hexus.net</a></li>
    <li><a href="${waybackUrl(a.url)}">Wayback Machine copy<span class="visually-hidden"> of “${a.title}”</span></a></li>
    ${a.thread_id === null ? '' : html`<li><a href="/thread/${a.thread_id}">Forum discussion<span class="visually-hidden"> of “${a.title}”</span></a></li>`}
  </ul>
</li>`;

export const newsPage = (
  articles: Page<Article>,
  filter: ArticleFilter,
  years: readonly number[],
): PageSpec => {
  const section = filter.section ? SECTION_LABELS[filter.section] : null;
  const heading = section
    ? `hexus.net ${section.toLowerCase()} news and reviews`
    : 'hexus.net news and reviews';
  return {
    title: articles.page > 1 ? `News and reviews (page ${articles.page})` : 'News and reviews',
    nav: 'news',
    crumbs: [{ label: 'News and reviews' }],
    body: html`
${sectionTabs(filter)}
<section class="block" aria-labelledby="news-title">
  <h1 class="blockhead" id="news-title">${heading} (${articles.total.toLocaleString('en-GB')})</h1>
  <p class="notice">Headlines and summaries from hexus.net, which published news and reviews from 2000 to 2021.
    The articles themselves are on hexus.net: each one links there, to the Wayback Machine's copy, and to the
    forum thread where readers discussed it when this site has that thread.</p>
  ${filterForm(filter, years)}
  ${
    articles.items.length === 0
      ? html`<p class="empty">No articles match.</p>`
      : html`<ol class="news-list">${articles.items.map(articleItem)}</ol>`
  }
</section>
${pagination(newsHref(filter), articles.page, articles.pages, 'News pages')}`,
  };
};
