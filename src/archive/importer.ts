import { createHash } from 'node:crypto';
import type { Db } from '../db.ts';
import { createForum } from '../repo.ts';
import type { ParsedForum, ParsedPost, ParsedThread } from './parse.ts';
import { nameFromSlug } from './vb4.ts';

export { nameFromSlug };

export const ARCHIVE_CATEGORY = 'Hexus.net archive';
const UNSORTED: ParsedForum = { legacyId: 0, name: 'Unsorted threads', category: null };

const archiveCategory = (category: string | null): string =>
  category ? `${ARCHIVE_CATEGORY}: ${category}` : ARCHIVE_CATEGORY;

type ForumRow = { readonly id: number; readonly name: string; readonly legacy_slug: string | null };

const findForum = (db: Db, f: ParsedForum): ForumRow | undefined => {
  const by = (sql: string, value: unknown) =>
    db.prepare(`SELECT id, name, legacy_slug FROM forums WHERE is_archive = 1 AND ${sql}`).get(value) as
      | ForumRow
      | undefined;
  return (
    (f.legacyId !== null ? by('legacy_id = ?', f.legacyId) : undefined) ??
    (f.slug ? by('legacy_slug = ?', f.slug) : undefined) ??
    by('name = ? COLLATE NOCASE', f.name)
  );
};

/**
 * Finds or creates the archive board. Boards are matched by number (vBulletin 3 pages), URL slug
 * (vBulletin 4 pages) or name, so the same board seen in different eras becomes one board.
 */
const ensureForum = (db: Db, forum: ParsedForum | null): number => {
  const f = forum ?? UNSORTED;
  const existing = findForum(db, f);
  if (existing) {
    if (f.slug && existing.legacy_slug === null) {
      db.prepare('UPDATE forums SET legacy_slug = ? WHERE id = ?').run(f.slug, existing.id);
    }
    // A board first seen only by its slug gets its real name once a page shows it.
    if (f.slug && f.category !== null && existing.name === nameFromSlug(f.slug)) {
      db.prepare('UPDATE forums SET name = ?, category = ? WHERE id = ?').run(
        f.name,
        archiveCategory(f.category),
        existing.id,
      );
    }
    return existing.id;
  }
  const id = createForum(db, {
    category: archiveCategory(f.category),
    name: f.name,
    description: 'Recovered from the original Hexus.net forums.',
    sortOrder: f.legacyId ?? 1000,
    isArchive: true,
    ...(f.legacyId !== null ? { legacyId: f.legacyId } : {}),
  });
  if (f.slug) db.prepare('UPDATE forums SET legacy_slug = ? WHERE id = ?').run(f.slug, id);
  return id;
};

/**
 * A time for every post: its own date, else the dated post before it on the page, else the capture
 * time, else the next dated post. null only when the page has no date at all and no capture time.
 */
export const postTimes = (
  posts: readonly ParsedPost[],
  fallbackTime: number | null,
): readonly (number | null)[] => {
  const forward = posts.reduce<(number | null)[]>((acc, p, i) => {
    acc.push(p.postedAt ?? (i > 0 ? (acc[i - 1] ?? null) : null) ?? fallbackTime);
    return acc;
  }, []);
  const firstDated = posts.find((p) => p.postedAt !== null)?.postedAt ?? null;
  return forward.map((t) => t ?? firstDated);
};

const ensureThread = (db: Db, page: ParsedThread, sourceUrl: string, when: number): number => {
  // Always resolved, so a board first seen only by its slug is renamed when a fuller page arrives.
  const forumId = ensureForum(db, page.forum);
  const existing = db.prepare('SELECT id FROM threads WHERE legacy_id = ?').get(page.threadId) as
    | { id: number }
    | undefined;
  if (existing) {
    if (page.page === 1) {
      db.prepare('UPDATE threads SET title = ?, source_url = ? WHERE id = ?').run(
        page.title,
        sourceUrl,
        existing.id,
      );
    }
    return existing.id;
  }
  const first = page.posts[0];
  return Number(
    db
      .prepare(
        `INSERT INTO threads (forum_id, title, author, created_at, last_post_at, is_archived, legacy_id, source_url)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(forumId, page.title, first?.author ?? 'Unknown', when, when, page.threadId, sourceUrl)
      .lastInsertRowid,
  );
};

const refreshThread = (db: Db, threadId: number): void => {
  db.prepare(
    `UPDATE threads SET
       created_at   = COALESCE((SELECT MIN(created_at) FROM posts WHERE thread_id = :id), created_at),
       last_post_at = COALESCE((SELECT MAX(created_at) FROM posts WHERE thread_id = :id), last_post_at),
       reply_count  = MAX((SELECT COUNT(*) FROM posts WHERE thread_id = :id AND deleted_at IS NULL) - 1, 0),
       author       = COALESCE(
         (SELECT author FROM posts WHERE thread_id = :id ORDER BY created_at, legacy_id LIMIT 1), author)
     WHERE id = :id`,
  ).run({ id: threadId });
};

/**
 * Identifies a post across sources that render it differently: printable and lite pages have no
 * post numbers, older pages put the post's title first, lite pages show quotes as plain text, and the
 * 2025 static copy shows authors as "deleted". So it uses the thread, the time and the *end* of the
 * post's own words (ignoring "> " quote lines, case and punctuation).
 */
export const postFingerprint = (threadLegacyId: number, postedAt: number | null, body: string): string => {
  const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const own = words(
    body
      .split('\n')
      .filter((line) => !line.startsWith('>'))
      .join(' '),
  );
  const text = (own || words(body)).slice(-80);
  return createHash('sha1')
    .update(`${threadLegacyId}|${postedAt ?? '-'}|${text}`)
    .digest('hex');
};

/** Gives archived posts imported before fingerprints existed a fingerprint. Returns how many. */
export const backfillFingerprints = (db: Db): number => {
  const rows = db
    .prepare(
      `SELECT p.id, p.body, p.created_at, t.legacy_id AS thread_legacy
       FROM posts p JOIN threads t ON t.id = p.thread_id
       WHERE p.is_archived = 1 AND p.fingerprint IS NULL AND t.legacy_id IS NOT NULL`,
    )
    .all() as { id: number; body: string; created_at: number; thread_legacy: number }[];
  const update = db.prepare('UPDATE OR IGNORE posts SET fingerprint = ? WHERE id = ?');
  return db.transaction(
    () =>
      rows.filter(
        (r) => update.run(postFingerprint(r.thread_legacy, r.created_at, r.body), r.id).changes === 1,
      ).length,
  )();
};

export type PageImport = { readonly threadId: number; readonly added: number };

/**
 * Imports one parsed page. Safe to repeat and to mix sources: a post already held (by its original
 * number or its fingerprint) is skipped, and a post number learnt later is filled in.
 */
export const importPage = (
  db: Db,
  page: ParsedThread,
  sourceUrl: string,
  fallbackTime: number | null,
): PageImport =>
  db.transaction(() => {
    const times = postTimes(page.posts, fallbackTime);
    const threadTime = times[0] ?? null;
    // Nothing on the page says when a new thread was written: better left out than misdated.
    const held = db.prepare('SELECT 1 FROM threads WHERE legacy_id = ?').get(page.threadId) !== undefined;
    if (threadTime === null && !held) return { threadId: 0, added: 0 };
    const threadId = ensureThread(db, page, sourceUrl, threadTime ?? 0);
    const known = db.prepare('SELECT 1 FROM posts WHERE legacy_id = ?');
    // Pages from different sources render a post differently; a named author posting in the same
    // minute of the same thread is the same post. ("deleted" and "Guest" are not names.)
    const sameAuthorSameMinute = db.prepare(
      `SELECT 1 FROM posts WHERE thread_id = ? AND created_at = ? AND author = ? COLLATE NOCASE
       AND author NOT IN ('deleted', 'Guest', 'Unknown')`,
    );
    const insert = db.prepare(
      `INSERT OR IGNORE INTO posts (thread_id, author, body, created_at, is_archived, legacy_id, fingerprint)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
    );
    const learnNumberByAuthor = db.prepare(
      `UPDATE posts SET legacy_id = ? WHERE thread_id = ? AND created_at = ? AND author = ? COLLATE NOCASE
       AND legacy_id IS NULL`,
    );
    const learnNumber = db.prepare(
      'UPDATE posts SET legacy_id = ? WHERE fingerprint = ? AND legacy_id IS NULL',
    );
    const added = page.posts
      .map((p, i) => ({ p, at: times[i] ?? null }))
      .filter((x): x is { p: ParsedPost; at: number } => x.at !== null && x.p.body.length > 0)
      .filter(({ p }) => p.legacyId === null || known.get(p.legacyId) === undefined)
      .reduce((n, { p, at }) => {
        if (p.postedAt !== null && sameAuthorSameMinute.get(threadId, at, p.author) !== undefined) {
          if (p.legacyId !== null) learnNumberByAuthor.run(p.legacyId, threadId, at, p.author);
          return n;
        }
        const fingerprint = postFingerprint(page.threadId, at, p.body);
        const changes = insert.run(threadId, p.author, p.body, at, p.legacyId, fingerprint).changes;
        if (changes === 0 && p.legacyId !== null) learnNumber.run(p.legacyId, fingerprint);
        return n + changes;
      }, 0);
    refreshThread(db, threadId);
    return { threadId, added };
  })();

/** Unix time of a 14-digit capture timestamp, or null when there is none. */
export const snapshotTime = (timestamp: string): number | null =>
  !/^\d{14}$/.test(timestamp) || timestamp.startsWith('0000')
    ? null
    : Math.floor(
        Date.UTC(
          +timestamp.slice(0, 4),
          +timestamp.slice(4, 6) - 1,
          +timestamp.slice(6, 8),
          +timestamp.slice(8, 10),
          +timestamp.slice(10, 12),
          +timestamp.slice(12, 14),
        ) / 1000,
      );
