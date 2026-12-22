import Database from 'better-sqlite3';

export type Db = Database.Database;

const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT    NOT NULL,
    role          TEXT    NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'moderator', 'admin')),
    joined_at     INTEGER NOT NULL,
    post_count    INTEGER NOT NULL DEFAULT 0,
    banned_at     INTEGER,
    ban_reason    TEXT
  );

  CREATE TABLE forums (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    category    TEXT    NOT NULL DEFAULT 'Community',
    name        TEXT    NOT NULL,
    description TEXT    NOT NULL DEFAULT '',
    sort_order  INTEGER NOT NULL DEFAULT 0,
    is_archive  INTEGER NOT NULL DEFAULT 0,
    legacy_id   INTEGER UNIQUE
  );

  CREATE TABLE threads (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    forum_id     INTEGER NOT NULL REFERENCES forums(id),
    title        TEXT    NOT NULL,
    user_id      INTEGER REFERENCES users(id),
    author       TEXT    NOT NULL,
    created_at   INTEGER NOT NULL,
    last_post_at INTEGER NOT NULL,
    reply_count  INTEGER NOT NULL DEFAULT 0,
    is_archived  INTEGER NOT NULL DEFAULT 0,
    is_sticky    INTEGER NOT NULL DEFAULT 0,
    is_locked    INTEGER NOT NULL DEFAULT 0,
    deleted_at   INTEGER,
    legacy_id    INTEGER UNIQUE,
    source_url   TEXT
  );

  CREATE TABLE posts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id   INTEGER NOT NULL REFERENCES threads(id),
    user_id     INTEGER REFERENCES users(id),
    author      TEXT    NOT NULL,
    body        TEXT    NOT NULL,
    created_at  INTEGER NOT NULL,
    edited_at   INTEGER,
    edited_by   INTEGER REFERENCES users(id),
    is_archived INTEGER NOT NULL DEFAULT 0,
    deleted_at  INTEGER,
    legacy_id   INTEGER UNIQUE
  );

  CREATE TABLE sessions (
    id         TEXT    PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE reports (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id     INTEGER NOT NULL REFERENCES posts(id),
    reporter_id INTEGER NOT NULL REFERENCES users(id),
    reason      TEXT    NOT NULL,
    created_at  INTEGER NOT NULL,
    resolved_at INTEGER,
    resolved_by INTEGER REFERENCES users(id)
  );

  CREATE TABLE mod_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id    INTEGER REFERENCES users(id),
    action      TEXT    NOT NULL,
    target_type TEXT    NOT NULL,
    target_id   INTEGER NOT NULL,
    detail      TEXT    NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL
  );

  CREATE INDEX idx_threads_forum ON threads(forum_id, is_sticky DESC, last_post_at DESC);
  CREATE INDEX idx_posts_thread  ON posts(thread_id, created_at, id);
  CREATE INDEX idx_reports_open  ON reports(resolved_at, created_at);

  CREATE VIRTUAL TABLE posts_fts USING fts5(body, content='posts', content_rowid='id');
  CREATE TRIGGER posts_ai AFTER INSERT ON posts BEGIN
    INSERT INTO posts_fts(rowid, body) VALUES (new.id, new.body);
  END;
  CREATE TRIGGER posts_ad AFTER DELETE ON posts BEGIN
    INSERT INTO posts_fts(posts_fts, rowid, body) VALUES ('delete', old.id, old.body);
  END;
  CREATE TRIGGER posts_au AFTER UPDATE OF body ON posts BEGIN
    INSERT INTO posts_fts(posts_fts, rowid, body) VALUES ('delete', old.id, old.body);
    INSERT INTO posts_fts(rowid, body) VALUES (new.id, new.body);
  END;

  INSERT INTO forums (category, name, description, sort_order) VALUES
    ('Community', 'General Discussion', 'General chat about anything and everything', 1),
    ('Community', 'Tech Talk', 'CPUs, GPUs, motherboards, memory and more', 2),
    ('Community', 'Gaming', 'PC and console gaming discussion', 3),
    ('Community', 'Deals & Buying Advice', 'Bargains, recommendations and price checks', 4),
    ('Community', 'Site Feedback', 'Suggestions and problems with this site', 5);
  `,
  `
  ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN totp_secret TEXT;
  ALTER TABLE users ADD COLUMN totp_pending_secret TEXT;
  ALTER TABLE users ADD COLUMN totp_enabled_at INTEGER;
  ALTER TABLE users ADD COLUMN totp_last_step INTEGER;

  CREATE TABLE recovery_codes (
    user_id   INTEGER NOT NULL REFERENCES users(id),
    code_hash TEXT    NOT NULL,
    used_at   INTEGER,
    PRIMARY KEY (user_id, code_hash)
  );

  CREATE TABLE login_challenges (
    id         TEXT    PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    next       TEXT    NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts   INTEGER NOT NULL DEFAULT 0
  );
  `,
  `
  ALTER TABLE forums ADD COLUMN legacy_slug TEXT;
  CREATE UNIQUE INDEX idx_forums_legacy_slug ON forums(legacy_slug) WHERE legacy_slug IS NOT NULL;
  ALTER TABLE posts ADD COLUMN fingerprint TEXT;
  CREATE UNIQUE INDEX idx_posts_fingerprint ON posts(fingerprint) WHERE fingerprint IS NOT NULL;
  `,
  // Fingerprints now use the end of a post; the importer recomputes cleared ones.
  `UPDATE posts SET fingerprint = NULL;`,
  // Original members, rebuilt from the archived posts; a live account can claim one.
  `
  CREATE TABLE archive_members (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    post_count    INTEGER NOT NULL DEFAULT 0,
    thread_count  INTEGER NOT NULL DEFAULT 0,
    first_post_at INTEGER,
    last_post_at  INTEGER,
    claimed_by    INTEGER REFERENCES users(id),
    claimed_at    INTEGER
  );
  CREATE UNIQUE INDEX idx_archive_members_claimed ON archive_members(claimed_by) WHERE claimed_by IS NOT NULL;
  CREATE INDEX idx_archive_members_posts ON archive_members(post_count DESC);
  CREATE INDEX idx_posts_author ON posts(author COLLATE NOCASE, created_at) WHERE is_archived = 1;

  CREATE TABLE claim_requests (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id  INTEGER NOT NULL REFERENCES archive_members(id),
    user_id    INTEGER NOT NULL REFERENCES users(id),
    evidence   TEXT    NOT NULL,
    created_at INTEGER NOT NULL,
    decided_at INTEGER,
    decided_by INTEGER REFERENCES users(id),
    approved   INTEGER
  );
  CREATE UNIQUE INDEX idx_claims_open ON claim_requests(user_id) WHERE decided_at IS NULL;
  `,
  // Common Crawl pages were saved without their capture time, so undated posts got 1899 dates.
  // Date each from the post before it in the thread (or the thread's earliest real date).
  `
  UPDATE posts SET created_at = COALESCE(
    (SELECT MAX(q.created_at) FROM posts q
      WHERE q.thread_id = posts.thread_id AND q.id < posts.id AND q.created_at >= 946684800),
    (SELECT MIN(q.created_at) FROM posts q
      WHERE q.thread_id = posts.thread_id AND q.created_at >= 946684800),
    created_at)
  WHERE created_at < 946684800;
  UPDATE threads SET created_at = COALESCE(
    (SELECT MIN(created_at) FROM posts WHERE thread_id = threads.id AND created_at >= 946684800),
    created_at)
  WHERE created_at < 946684800;
  `,
  // Titles taken from a page's <title> kept the site's name on the end.
  `
  UPDATE threads SET title = rtrim(substr(title, 1, length(title) - length(' - HEXUS.community discussion forums')))
  WHERE title LIKE '% - HEXUS.community discussion forums';
  `,
  // Last visit and read markers (new posts since your last visit), and a counter that only
  // content changes move, so caches are not reset by members' activity.
  `
  ALTER TABLE users ADD COLUMN last_activity_at INTEGER;
  ALTER TABLE users ADD COLUMN last_visit_at INTEGER;
  CREATE TABLE thread_reads (
    user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    thread_id INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    read_at   INTEGER NOT NULL,
    PRIMARY KEY (user_id, thread_id)
  ) WITHOUT ROWID;
  CREATE INDEX idx_threads_last_post ON threads(last_post_at) WHERE deleted_at IS NULL;
  CREATE INDEX idx_users_activity ON users(last_activity_at);

  CREATE TABLE content_version (id INTEGER PRIMARY KEY CHECK (id = 1), n INTEGER NOT NULL);
  INSERT INTO content_version VALUES (1, 0);
  CREATE TRIGGER cv_posts_ins AFTER INSERT ON posts BEGIN UPDATE content_version SET n = n + 1; END;
  CREATE TRIGGER cv_posts_del AFTER UPDATE OF deleted_at ON posts BEGIN UPDATE content_version SET n = n + 1; END;
  CREATE TRIGGER cv_threads_ins AFTER INSERT ON threads BEGIN UPDATE content_version SET n = n + 1; END;
  CREATE TRIGGER cv_threads_upd AFTER UPDATE OF deleted_at, forum_id, title, last_post_at ON threads
    BEGIN UPDATE content_version SET n = n + 1; END;
  CREATE TRIGGER cv_forums_ins AFTER INSERT ON forums BEGIN UPDATE content_version SET n = n + 1; END;
  CREATE TRIGGER cv_forums_upd AFTER UPDATE ON forums BEGIN UPDATE content_version SET n = n + 1; END;
  CREATE TRIGGER cv_forums_del AFTER DELETE ON forums BEGIN UPDATE content_version SET n = n + 1; END;
  CREATE TRIGGER cv_users_ins AFTER INSERT ON users BEGIN UPDATE content_version SET n = n + 1; END;
  CREATE TRIGGER cv_users_ban AFTER UPDATE OF banned_at ON users BEGIN UPDATE content_version SET n = n + 1; END;
  CREATE TRIGGER cv_members_ins AFTER INSERT ON archive_members BEGIN UPDATE content_version SET n = n + 1; END;
  `,
  // Profiles: location, about, signature, and an uploaded avatar.
  `
  ALTER TABLE users ADD COLUMN location  TEXT NOT NULL DEFAULT '';
  ALTER TABLE users ADD COLUMN about     TEXT NOT NULL DEFAULT '';
  ALTER TABLE users ADD COLUMN signature TEXT NOT NULL DEFAULT '';
  CREATE TABLE avatars (
    user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    mime       TEXT    NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/gif')),
    data       BLOB    NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
  // Private messages. Each side deletes its own copy; the row goes when both have.
  `
  CREATE TABLE private_messages (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subject              TEXT    NOT NULL,
    body                 TEXT    NOT NULL,
    created_at           INTEGER NOT NULL,
    read_at              INTEGER,
    deleted_by_sender    INTEGER NOT NULL DEFAULT 0,
    deleted_by_recipient INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_pm_inbox ON private_messages(recipient_id, created_at DESC) WHERE deleted_by_recipient = 0;
  CREATE INDEX idx_pm_sent  ON private_messages(sender_id, created_at DESC) WHERE deleted_by_sender = 0;
  CREATE INDEX idx_pm_unread ON private_messages(recipient_id) WHERE read_at IS NULL AND deleted_by_recipient = 0;
  `,
  // Thread subscriptions, and finding live members' posts by author (archived posts have their own index).
  `
  CREATE TABLE thread_subscriptions (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    thread_id  INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, thread_id)
  ) WITHOUT ROWID;
  CREATE INDEX idx_subscriptions_thread ON thread_subscriptions(thread_id);
  CREATE INDEX idx_posts_live_author ON posts(author COLLATE NOCASE, created_at) WHERE is_archived = 0;
  `,
  // Block list: members whose private messages someone does not want.
  `
  CREATE TABLE user_blocks (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, blocked_id)
  ) WITHOUT ROWID;
  `,
  // hexus.net news and reviews: headline, summary and links only; the article text stays on hexus.net.
  `
  CREATE TABLE articles (
    id           INTEGER PRIMARY KEY,
    url          TEXT    NOT NULL,
    section      TEXT    NOT NULL,
    type         TEXT    NOT NULL,
    category     TEXT    NOT NULL,
    title        TEXT    NOT NULL,
    summary      TEXT    NOT NULL,
    published_at INTEGER NOT NULL,
    forum_thread INTEGER
  );
  CREATE INDEX idx_articles_time ON articles(published_at DESC, id DESC);
  CREATE INDEX idx_articles_section ON articles(section, published_at DESC, id DESC);
  CREATE INDEX idx_articles_thread ON articles(forum_thread) WHERE forum_thread IS NOT NULL;
  `,
  // The background mosaic: small square copies of pictures from members' posts, each linked to its post.
  `
  CREATE TABLE mosaic_tiles (
    id             INTEGER PRIMARY KEY,
    sha            TEXT    NOT NULL UNIQUE,
    legacy_post_id INTEGER NOT NULL,
    post_id        INTEGER REFERENCES posts(id) ON DELETE SET NULL,
    src            TEXT    NOT NULL,
    thumb          BLOB    NOT NULL,
    added_at       INTEGER NOT NULL,
    hidden_at      INTEGER,
    hidden_by      INTEGER REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX idx_mosaic_post ON mosaic_tiles(post_id);
  `,
  // Running totals for the front page: live threads, and live posts in live threads, per board.
  // Posts and threads are never hard-deleted and boards only when empty, so these triggers see every change.
  `
  CREATE INDEX idx_posts_live_thread ON posts(thread_id) WHERE deleted_at IS NULL;
  CREATE INDEX idx_threads_live_last ON threads(forum_id, last_post_at DESC, id DESC) WHERE deleted_at IS NULL;
  CREATE TABLE forum_stats (
    forum_id INTEGER PRIMARY KEY REFERENCES forums(id) ON DELETE CASCADE,
    threads  INTEGER NOT NULL DEFAULT 0,
    posts    INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO forum_stats (forum_id, threads, posts)
    SELECT f.id,
      (SELECT COUNT(*) FROM threads t WHERE t.forum_id = f.id AND t.deleted_at IS NULL),
      (SELECT COUNT(*) FROM threads t JOIN posts p ON p.thread_id = t.id AND p.deleted_at IS NULL
        WHERE t.forum_id = f.id AND t.deleted_at IS NULL)
    FROM forums f;
  CREATE TRIGGER fs_forums_ins AFTER INSERT ON forums BEGIN INSERT INTO forum_stats (forum_id) VALUES (new.id); END;
  CREATE TRIGGER fs_threads_ins AFTER INSERT ON threads WHEN new.deleted_at IS NULL
    BEGIN UPDATE forum_stats SET threads = threads + 1 WHERE forum_id = new.forum_id; END;
  CREATE TRIGGER fs_threads_upd AFTER UPDATE OF deleted_at, forum_id ON threads
    WHEN (old.deleted_at IS NULL) != (new.deleted_at IS NULL) OR old.forum_id != new.forum_id
    BEGIN
      UPDATE forum_stats SET threads = threads - 1,
        posts = posts - (SELECT COUNT(*) FROM posts WHERE thread_id = old.id AND deleted_at IS NULL)
        WHERE forum_id = old.forum_id AND old.deleted_at IS NULL;
      UPDATE forum_stats SET threads = threads + 1,
        posts = posts + (SELECT COUNT(*) FROM posts WHERE thread_id = new.id AND deleted_at IS NULL)
        WHERE forum_id = new.forum_id AND new.deleted_at IS NULL;
    END;
  CREATE TRIGGER fs_posts_ins AFTER INSERT ON posts WHEN new.deleted_at IS NULL
    BEGIN
      UPDATE forum_stats SET posts = posts + 1
        WHERE forum_id = (SELECT forum_id FROM threads WHERE id = new.thread_id AND deleted_at IS NULL);
    END;
  CREATE TRIGGER fs_posts_upd AFTER UPDATE OF deleted_at ON posts
    WHEN (old.deleted_at IS NULL) != (new.deleted_at IS NULL)
    BEGIN
      UPDATE forum_stats SET posts = posts + (CASE WHEN new.deleted_at IS NULL THEN 1 ELSE -1 END)
        WHERE forum_id = (SELECT forum_id FROM threads WHERE id = new.thread_id AND deleted_at IS NULL);
    END;
  `,
];

export const migrate = (db: Db): number => {
  const current = Number(db.pragma('user_version', { simple: true }));
  MIGRATIONS.slice(current).forEach((sql, i) => {
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${current + i + 1}`);
    })();
  });
  return MIGRATIONS.length;
};

export const openDb = (file: string): Db => {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
};

export const now = (): number => Math.floor(Date.now() / 1000);
