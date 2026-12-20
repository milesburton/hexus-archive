import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  type ArticleRef,
  articleFileName,
  articlePageUrls,
  fetchOrder,
  nextCursorUrl,
  parseListing,
  SECTIONS,
  sectionUrl,
} from './hexusnet.ts';
import { createPacer, curlGet, type Fetched, politeGet } from './http.ts';
import { appendJsonl, archiveDir, readJsonl } from './store.ts';

/**
 * Copies the hexus.net news and reviews site, which stopped publishing in November 2021 but is still
 * online: lists each section back to its first article, then saves every article and every page of
 * long reviews. One request at a time, at least ARCHIVE_HEXUSNET_INTERVAL_MS apart (default 2 s).
 * Resumable at every step. Nothing here touches the Wayback Machine.
 */

const INTERVAL_MS = Number(process.env.ARCHIVE_HEXUSNET_INTERVAL_MS ?? 2_000);
const root = path.join(archiveDir(), 'hexusnet');
const raw = path.join(root, 'raw');
const listingFile = path.join(root, 'listing.json');
const articlesFile = path.join(root, 'articles.jsonl');
const manifest = path.join(root, 'fetched.jsonl');
mkdirSync(raw, { recursive: true });

const log = (line: string): void => console.log(`${new Date().toISOString()} hexusnet ${line}`);
const pacer = createPacer(INTERVAL_MS);

const get = async (url: string): Promise<Fetched> => {
  await pacer.next();
  return politeGet(url, {
    get: (u) => curlGet(u, { timeoutSeconds: 60 }),
    log,
    onRetry: (status, ms) => {
      if (status === 429) pacer.holdFor(ms);
    },
  });
};

type ListingState = { next: string | null; done: boolean; pages: number };
const listing: Record<string, ListingState> = existsSync(listingFile)
  ? (JSON.parse(readFileSync(listingFile, 'utf8')) as Record<string, ListingState>)
  : {};
const saveListing = (): void => writeFileSync(listingFile, JSON.stringify(listing, null, 1));

const articles = new Map(readJsonl<ArticleRef>(articlesFile).map((a) => [a.id, a]));

type Saved = { readonly url: string; readonly file: string | null; readonly status: number };
const saved = new Map(readJsonl<Saved>(manifest).map((e) => [e.url, e]));
/** 200 and 404 are final; anything else (outages) is tried again on the next run. */
const settled = (url: string): boolean => [200, 404].includes(saved.get(url)?.status ?? 0);

const save = async (url: string, res: Fetched): Promise<void> => {
  const file = res.status === 200 ? articleFileName(url) : null;
  if (file) await writeFile(path.join(raw, file), gzipSync(res.body));
  const entry = { url, file, status: res.status, at: new Date().toISOString() };
  saved.set(url, entry);
  await appendJsonl(manifest, entry);
};

/** Walks one section's listing back to its oldest page, recording every article on the way. */
const listSection = async (section: string): Promise<void> => {
  const state = listing[section] ?? { next: sectionUrl(section), done: false, pages: 0 };
  listing[section] = state;
  while (!state.done && state.next) {
    const res = await get(state.next);
    if (res.status !== 200) {
      if (res.status === 404) {
        log(`${section}: ${state.next} is 404; listing ends after ${state.pages} pages`);
        state.done = true;
        saveListing();
      } else log(`${section}: HTTP ${res.status} for ${state.next}; will retry next run`);
      return;
    }
    const page = parseListing(res.body.toString('utf8'), section);
    let added = 0;
    for (const a of page.articles) {
      if (articles.has(a.id)) continue;
      articles.set(a.id, a);
      await appendJsonl(articlesFile, a);
      added += 1;
    }
    state.pages += 1;
    // A missing "older" link is worked out from the last article's time, so one odd page cannot end
    // the walk early; a page with no articles at all is the end.
    const next = page.articles.length === 0 ? null : (page.next ?? nextCursorUrl(section, page.articles));
    state.next = next !== state.next ? next : null;
    state.done = state.next === null;
    saveListing();
    if (state.pages % 50 === 0 || added === 0) {
      log(`${section}: ${state.pages} listing pages, ${added} new, ${articles.size} articles known`);
    }
  }
  log(`${section}: listing complete, ${state.pages} pages, ${articles.size} articles known`);
};

const fetchArticle = async (a: ArticleRef): Promise<void> => {
  if (!settled(a.url)) {
    await save(a.url, await get(a.url));
  }
  const first = saved.get(a.url);
  if (first?.status !== 200 || !first.file) return;
  const html = gunzipSync(readFileSync(path.join(raw, first.file))).toString('utf8');
  for (const url of articlePageUrls(html, a.url)) if (!settled(url)) await save(url, await get(url));
};

for (const section of SECTIONS) {
  await listSection(section);
  const pending = [...articles.values()].filter((a) => a.section === section).sort(fetchOrder);
  log(`${section}: fetching ${pending.filter((a) => !settled(a.url)).length} of ${pending.length} articles`);
  let n = 0;
  for (const a of pending) {
    await fetchArticle(a);
    n += 1;
    if (n % 250 === 0) log(`${section}: ${n}/${pending.length} articles checked, ${saved.size} pages saved`);
  }
}
// Articles of sections not in SECTIONS (seen in mixed listings) come last.
const rest = [...articles.values()]
  .filter((a) => !(SECTIONS as readonly string[]).includes(a.section))
  .sort(fetchOrder);
for (const a of rest) await fetchArticle(a);
log(`complete: ${articles.size} articles, ${saved.size} pages`);
