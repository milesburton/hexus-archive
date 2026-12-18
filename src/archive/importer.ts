import type { Db } from '../db.ts';
import { createForum } from '../repo.ts';
import type { ParsedForum, ParsedThread } from './parse.ts';

export const ARCHIVE_CATEGORY = 'Hexus.net archive';
const UNSORTED: ParsedForum = { legacyId: 0, name: 'Unsorted threads', category: null };

const ensureForum = (db: Db, forum: ParsedForum | null): number => {
  const f = forum ?? UNSORTED;
  const existing = db.prepare('SELECT id FROM forums WHERE legacy_id = ?').get(f.legacyId) as
    | { id: number }
    | undefined;
  if (existing) return existing.id;
  return createForum(db, {
    category: f.category ? `${ARCHIVE_CATEGORY}: ${f.category}` : ARCHIVE_CATEGORY,
    name: f.name,
    description: 'Recovered from the original Hexus.net forums.',
    sortOrder: f.legacyId,
    isArchive: true,
    legacyId: f.legacyId,
  });
};

const ensureThread = (db: Db, page: ParsedThread, sourceUrl: string, fallbackTime: number): number => {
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
  const when = first?.postedAt ?? fallbackTime;
  return Number(
    db
      .prepare(
        `INSERT INTO threads (forum_id, title, author, created_at, last_post_at, is_archived, legacy_id, source_url)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        ensureForum(db, page.forum),
        page.title,
        first?.author ?? 'Unknown',
        when,
        when,
        page.threadId,
        sourceUrl,
      ).lastInsertRowid,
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

export type PageImport = { readonly threadId: number; readonly added: number };

/** Imports one parsed page. Safe to repeat: posts are keyed by their original Hexus post number. */
export const importPage = (db: Db, page: ParsedThread, sourceUrl: string, fallbackTime: number): PageImport =>
  db.transaction(() => {
    const threadId = ensureThread(db, page, sourceUrl, fallbackTime);
    const insert = db.prepare(
      `INSERT OR IGNORE INTO posts (thread_id, author, body, created_at, is_archived, legacy_id)
       VALUES (?, ?, ?, ?, 1, ?)`,
    );
    const added = page.posts
      .filter((p) => p.body.length > 0)
      .reduce(
        (n, p) => n + insert.run(threadId, p.author, p.body, p.postedAt ?? fallbackTime, p.legacyId).changes,
        0,
      );
    refreshThread(db, threadId);
    return { threadId, added };
  })();

export const snapshotTime = (timestamp: string): number =>
  Math.floor(
    Date.UTC(
      +timestamp.slice(0, 4),
      +timestamp.slice(4, 6) - 1,
      +timestamp.slice(6, 8),
      +timestamp.slice(8, 10),
      +timestamp.slice(10, 12),
      +timestamp.slice(12, 14),
    ) / 1000,
  );
