import { type Db, now } from './db.ts';
import type {
  Forum,
  ForumSummary,
  ModLogEntry,
  Page,
  Post,
  PostWithAuthor,
  PrivateMessage,
  ReportView,
  Role,
  SearchHit,
  SiteTotals,
  SubscribedThread,
  Thread,
  ThreadWithForum,
  User,
} from './model.ts';
import { pageWindow } from './paging.ts';

export const THREADS_PER_PAGE = 25;
export const POSTS_PER_PAGE = 20;
export const MEMBERS_PER_PAGE = 50;
export const RESULTS_PER_PAGE = 25;

const USER_COLUMNS = `id, username, email, role, joined_at, post_count, banned_at, ban_reason, must_change_password,
  totp_enabled_at, last_activity_at, last_visit_at, location, about, signature,
  (SELECT updated_at FROM avatars WHERE avatars.user_id = users.id) AS avatar_at`;

// Users

export const findUserById = (db: Db, id: number): User | undefined =>
  db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).get(id) as User | undefined;

export const findUserByName = (db: Db, username: string): User | undefined =>
  db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE username = ?`).get(username) as User | undefined;

export const findPasswordHash = (db: Db, userId: number): string | undefined =>
  (
    db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId) as
      | { password_hash: string }
      | undefined
  )?.password_hash;

export const usernameOrEmailTaken = (db: Db, username: string, email: string): boolean =>
  db.prepare('SELECT 1 FROM users WHERE username = ? OR email = ?').get(username, email) !== undefined;

export const createUser = (
  db: Db,
  input: {
    readonly username: string;
    readonly email: string;
    readonly passwordHash: string;
    readonly role?: Role;
    readonly mustChangePassword?: boolean;
  },
): number =>
  Number(
    db
      .prepare(
        `INSERT INTO users (username, email, password_hash, role, joined_at, must_change_password)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.username,
        input.email,
        input.passwordHash,
        input.role ?? 'member',
        now(),
        input.mustChangePassword ? 1 : 0,
      ).lastInsertRowid,
  );

export const setUserRole = (db: Db, userId: number, role: Role): void => {
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, userId);
};

export const setUserBan = (db: Db, userId: number, reason: string | null): void => {
  db.prepare('UPDATE users SET banned_at = ?, ban_reason = ? WHERE id = ?').run(
    reason === null ? null : now(),
    reason,
    userId,
  );
  if (reason !== null) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
};

/** Replaces the password and signs the member out everywhere. */
export const setPasswordHash = (db: Db, userId: number, passwordHash: string, mustChange = false): void => {
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?').run(
      passwordHash,
      mustChange ? 1 : 0,
      userId,
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  })();
};

export const listMembers = (db: Db, requested: number): Page<User> => {
  const total = (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  const w = pageWindow(total, MEMBERS_PER_PAGE, requested);
  const items = db
    .prepare(`SELECT ${USER_COLUMNS} FROM users ORDER BY joined_at DESC, id DESC LIMIT ? OFFSET ?`)
    .all(w.limit, w.offset) as User[];
  return { items, page: w.page, pages: w.pages, total };
};

// Two-factor authentication

export type TwoFactorState = {
  readonly secret: string | null;
  readonly pendingSecret: string | null;
  readonly lastStep: number | null;
};

export const findTwoFactor = (db: Db, userId: number): TwoFactorState => {
  const row = db
    .prepare('SELECT totp_secret, totp_pending_secret, totp_last_step FROM users WHERE id = ?')
    .get(userId) as
    | { totp_secret: string | null; totp_pending_secret: string | null; totp_last_step: number | null }
    | undefined;
  return {
    secret: row?.totp_secret ?? null,
    pendingSecret: row?.totp_pending_secret ?? null,
    lastStep: row?.totp_last_step ?? null,
  };
};

export const setPendingTotpSecret = (db: Db, userId: number, secret: string | null): void => {
  db.prepare('UPDATE users SET totp_pending_secret = ? WHERE id = ?').run(secret, userId);
};

/** Switches two-factor on with the pending secret and replaces any recovery codes. */
export const enableTwoFactor = (
  db: Db,
  userId: number,
  secret: string,
  step: number,
  recoveryCodeHashes: readonly string[],
): void => {
  db.transaction(() => {
    db.prepare(
      `UPDATE users SET totp_secret = ?, totp_pending_secret = NULL, totp_enabled_at = ?, totp_last_step = ?
       WHERE id = ?`,
    ).run(secret, now(), step, userId);
    replaceRecoveryCodes(db, userId, recoveryCodeHashes);
  })();
};

export const replaceRecoveryCodes = (db: Db, userId: number, codeHashes: readonly string[]): void => {
  db.transaction(() => {
    db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').run(userId);
    const insert = db.prepare('INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)');
    for (const hash of codeHashes) insert.run(userId, hash);
  })();
};

export const disableTwoFactor = (db: Db, userId: number): void => {
  db.transaction(() => {
    db.prepare(
      `UPDATE users SET totp_secret = NULL, totp_pending_secret = NULL, totp_enabled_at = NULL,
       totp_last_step = NULL WHERE id = ?`,
    ).run(userId);
    db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').run(userId);
  })();
};

export const deleteUserSessions = (db: Db, userId: number): void => {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
};

export const recordTotpStep = (db: Db, userId: number, step: number): void => {
  db.prepare('UPDATE users SET totp_last_step = ? WHERE id = ?').run(step, userId);
};

/** Marks a recovery code used; true only the first time a valid code is spent. */
export const useRecoveryCode = (db: Db, userId: number, codeHash: string): boolean =>
  db
    .prepare('UPDATE recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL')
    .run(now(), userId, codeHash).changes === 1;

export const unusedRecoveryCodes = (db: Db, userId: number): number =>
  (
    db
      .prepare('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL')
      .get(userId) as { n: number }
  ).n;

export type LoginChallenge = {
  readonly id: string;
  readonly user_id: number;
  readonly next: string;
  readonly expires_at: number;
  readonly attempts: number;
};

export const createLoginChallenge = (
  db: Db,
  id: string,
  userId: number,
  next: string,
  ttlSeconds: number,
): void => {
  db.prepare('DELETE FROM login_challenges WHERE expires_at <= ?').run(now());
  db.prepare('INSERT INTO login_challenges (id, user_id, next, expires_at) VALUES (?, ?, ?, ?)').run(
    id,
    userId,
    next,
    now() + ttlSeconds,
  );
};

export const findLoginChallenge = (db: Db, id: string): LoginChallenge | undefined =>
  db.prepare('SELECT * FROM login_challenges WHERE id = ? AND expires_at > ?').get(id, now()) as
    | LoginChallenge
    | undefined;

export const countChallengeAttempt = (db: Db, id: string): void => {
  db.prepare('UPDATE login_challenges SET attempts = attempts + 1 WHERE id = ?').run(id);
};

export const deleteLoginChallenge = (db: Db, id: string): void => {
  db.prepare('DELETE FROM login_challenges WHERE id = ?').run(id);
};

// Sessions

export const createSession = (db: Db, id: string, userId: number, ttlSeconds: number): void => {
  const t = now();
  db.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    id,
    userId,
    t,
    t + ttlSeconds,
  );
};

export const findSessionUser = (db: Db, sessionId: string): User | undefined =>
  db
    .prepare(
      `SELECT u.id, u.username, u.email, u.role, u.joined_at, u.post_count, u.banned_at, u.ban_reason,
              u.must_change_password, u.totp_enabled_at, u.last_activity_at, u.last_visit_at,
              u.location, u.about, u.signature,
              (SELECT updated_at FROM avatars WHERE avatars.user_id = u.id) AS avatar_at,
              (SELECT COUNT(*) FROM private_messages m
                WHERE m.recipient_id = u.id AND m.read_at IS NULL AND m.deleted_by_recipient = 0
                  AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.user_id = m.recipient_id AND b.blocked_id = m.sender_id)) AS unread_messages,
              (SELECT COUNT(*) ${SUBSCRIPTION_JOINS}
                WHERE ts.user_id = u.id AND ${SUBSCRIPTION_UPDATED}) AS subscription_updates
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ? AND u.banned_at IS NULL`,
    )
    .get(sessionId, now()) as User | undefined;

// Profiles and avatars

export const PROFILE_LIMITS = { location: 50, about: 1000, signature: 300, signatureLines: 4 } as const;

export const updateProfile = (
  db: Db,
  userId: number,
  input: { readonly location: string; readonly about: string; readonly signature: string },
): void => {
  db.prepare('UPDATE users SET location = ?, about = ?, signature = ? WHERE id = ?').run(
    input.location,
    input.about,
    input.signature,
    userId,
  );
};

export type Avatar = { readonly mime: string; readonly data: Buffer; readonly updated_at: number };

export const findAvatar = (db: Db, userId: number): Avatar | undefined =>
  db.prepare('SELECT mime, data, updated_at FROM avatars WHERE user_id = ?').get(userId) as
    | Avatar
    | undefined;

export const setAvatar = (db: Db, userId: number, mime: string, data: Buffer, t: number = now()): void => {
  db.prepare(
    `INSERT INTO avatars (user_id, mime, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at`,
  ).run(userId, mime, data, t);
};

export const deleteAvatar = (db: Db, userId: number): void => {
  db.prepare('DELETE FROM avatars WHERE user_id = ?').run(userId);
};

// Private messages

export const MESSAGE_LIMITS = { subject: 100, body: 5000 } as const;
export const MESSAGES_PER_PAGE = 25;

const MESSAGE_COLUMNS = `m.id, m.sender_id, s.username AS sender, m.recipient_id, r.username AS recipient,
  m.subject, m.body, m.created_at, m.read_at`;
const MESSAGE_JOINS =
  'FROM private_messages m JOIN users s ON s.id = m.sender_id JOIN users r ON r.id = m.recipient_id';

export const sendMessage = (
  db: Db,
  input: {
    readonly senderId: number;
    readonly recipientId: number;
    readonly subject: string;
    readonly body: string;
  },
  t: number = now(),
): number =>
  Number(
    db
      .prepare(
        'INSERT INTO private_messages (sender_id, recipient_id, subject, body, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(input.senderId, input.recipientId, input.subject, input.body, t).lastInsertRowid,
  );

export type Box = 'inbox' | 'sent';

const BOX_WHERE: Readonly<Record<Box, string>> = {
  // Messages from blocked members stay out of the inbox (and come back if they are unblocked).
  inbox: `m.recipient_id = ? AND m.deleted_by_recipient = 0 AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.user_id = m.recipient_id AND b.blocked_id = m.sender_id)`,
  sent: 'm.sender_id = ? AND m.deleted_by_sender = 0',
};

export const listMessages = (db: Db, userId: number, box: Box, requested: number): Page<PrivateMessage> => {
  const where = `WHERE ${BOX_WHERE[box]}`;
  const total = (
    db.prepare(`SELECT COUNT(*) AS n FROM private_messages m ${where}`).get(userId) as { n: number }
  ).n;
  const w = pageWindow(total, MESSAGES_PER_PAGE, requested);
  const items = db
    .prepare(
      `SELECT ${MESSAGE_COLUMNS} ${MESSAGE_JOINS} ${where} ORDER BY m.created_at DESC, m.id DESC LIMIT ? OFFSET ?`,
    )
    .all(userId, w.limit, w.offset) as PrivateMessage[];
  return { items, page: w.page, pages: w.pages, total };
};

/** A message the member may see: one they sent or received and have not deleted. */
export const findMessageFor = (db: Db, id: number, userId: number): PrivateMessage | undefined =>
  db
    .prepare(
      `SELECT ${MESSAGE_COLUMNS} ${MESSAGE_JOINS}
       WHERE m.id = ? AND ((m.recipient_id = ? AND m.deleted_by_recipient = 0)
                        OR (m.sender_id = ? AND m.deleted_by_sender = 0))`,
    )
    .get(id, userId, userId) as PrivateMessage | undefined;

export const markMessageRead = (db: Db, id: number, recipientId: number, t: number = now()): void => {
  db.prepare(
    'UPDATE private_messages SET read_at = ? WHERE id = ? AND recipient_id = ? AND read_at IS NULL',
  ).run(t, id, recipientId);
};

export type BlockedMember = { readonly id: number; readonly username: string; readonly created_at: number };

export const blockUser = (db: Db, userId: number, blockedId: number, t: number = now()): void => {
  db.prepare('INSERT OR IGNORE INTO user_blocks (user_id, blocked_id, created_at) VALUES (?, ?, ?)').run(
    userId,
    blockedId,
    t,
  );
};

export const unblockUser = (db: Db, userId: number, blockedId: number): void => {
  db.prepare('DELETE FROM user_blocks WHERE user_id = ? AND blocked_id = ?').run(userId, blockedId);
};

export const hasBlocked = (db: Db, userId: number, otherId: number): boolean =>
  db.prepare('SELECT 1 FROM user_blocks WHERE user_id = ? AND blocked_id = ?').get(userId, otherId) !==
  undefined;

export const listBlocked = (db: Db, userId: number): readonly BlockedMember[] =>
  db
    .prepare(
      `SELECT u.id, u.username, b.created_at FROM user_blocks b JOIN users u ON u.id = b.blocked_id
       WHERE b.user_id = ? ORDER BY u.username COLLATE NOCASE`,
    )
    .all(userId) as BlockedMember[];

/** Removes the message from this member's box, and from the database once both sides have. */
export const deleteMessageFor = (db: Db, id: number, userId: number): void => {
  db.transaction(() => {
    db.prepare('UPDATE private_messages SET deleted_by_recipient = 1 WHERE id = ? AND recipient_id = ?').run(
      id,
      userId,
    );
    db.prepare('UPDATE private_messages SET deleted_by_sender = 1 WHERE id = ? AND sender_id = ?').run(
      id,
      userId,
    );
    db.prepare(
      'DELETE FROM private_messages WHERE id = ? AND deleted_by_sender = 1 AND deleted_by_recipient = 1',
    ).run(id);
  })();
};

// Thread subscriptions

const SUBSCRIPTION_JOINS = `FROM thread_subscriptions ts JOIN threads t ON t.id = ts.thread_id
  LEFT JOIN thread_reads r ON r.user_id = ts.user_id AND r.thread_id = ts.thread_id`;
/** A subscribed thread has news when someone posted after the member last read it (or subscribed). */
const SUBSCRIPTION_UPDATED =
  't.deleted_at IS NULL AND t.last_post_at > MAX(ts.created_at, COALESCE(r.read_at, 0))';

export const subscribe = (db: Db, userId: number, threadId: number, t: number = now()): void => {
  db.prepare(
    'INSERT OR IGNORE INTO thread_subscriptions (user_id, thread_id, created_at) VALUES (?, ?, ?)',
  ).run(userId, threadId, t);
};

export const unsubscribe = (db: Db, userId: number, threadId: number): void => {
  db.prepare('DELETE FROM thread_subscriptions WHERE user_id = ? AND thread_id = ?').run(userId, threadId);
};

export const isSubscribed = (db: Db, userId: number, threadId: number): boolean =>
  db
    .prepare('SELECT 1 FROM thread_subscriptions WHERE user_id = ? AND thread_id = ?')
    .get(userId, threadId) !== undefined;

/** The member's subscribed threads, those with news first, then by latest post. */
export const listSubscriptions = (db: Db, userId: number, requested: number): Page<SubscribedThread> => {
  const total = (
    db
      .prepare(`SELECT COUNT(*) AS n ${SUBSCRIPTION_JOINS} WHERE ts.user_id = ? AND t.deleted_at IS NULL`)
      .get(userId) as { n: number }
  ).n;
  const w = pageWindow(total, THREADS_PER_PAGE, requested);
  const items = db
    .prepare(
      `SELECT t.*, f.name AS forum_name, f.is_archive AS forum_is_archive,
              (${SUBSCRIPTION_UPDATED}) AS updated
       ${SUBSCRIPTION_JOINS} JOIN forums f ON f.id = t.forum_id
       WHERE ts.user_id = ? AND t.deleted_at IS NULL
       ORDER BY updated DESC, t.last_post_at DESC, t.id DESC LIMIT ? OFFSET ?`,
    )
    .all(userId, w.limit, w.offset) as SubscribedThread[];
  return { items, page: w.page, pages: w.pages, total };
};

// Visits, read markers and who's online

/** A gap this long between requests starts a new visit. */
export const VISIT_GAP_SECONDS = 15 * 60;
const TOUCH_EVERY_SECONDS = 60;

/**
 * Records activity at most once a minute. When a member comes back after a gap, the end of their
 * previous visit becomes their "last visit": posts after it are new to them.
 */
export const touchActivity = (db: Db, user: User, t: number = now()): User => {
  const last = user.last_activity_at;
  if (last !== null && t - last < TOUCH_EVERY_SECONDS) return user;
  const lastVisit = last === null ? t : t - last >= VISIT_GAP_SECONDS ? last : (user.last_visit_at ?? last);
  db.prepare('UPDATE users SET last_activity_at = ?, last_visit_at = ? WHERE id = ?').run(
    t,
    lastVisit,
    user.id,
  );
  return { ...user, last_activity_at: t, last_visit_at: lastVisit };
};

/** "Mark all read": everything posted until now is no longer new. */
export const markAllRead = (db: Db, userId: number, t: number = now()): void => {
  db.prepare('UPDATE users SET last_visit_at = ? WHERE id = ?').run(t, userId);
};

export const markThreadRead = (db: Db, userId: number, threadId: number, t: number = now()): void => {
  db.prepare(
    `INSERT INTO thread_reads (user_id, thread_id, read_at) VALUES (?, ?, ?)
     ON CONFLICT (user_id, thread_id) DO UPDATE SET read_at = excluded.read_at`,
  ).run(userId, threadId, t);
};

/** When each of these threads was last read by the member. */
export const readTimes = (
  db: Db,
  userId: number,
  threadIds: readonly number[],
): ReadonlyMap<number, number> =>
  threadIds.length === 0
    ? new Map()
    : new Map(
        (
          db
            .prepare(
              `SELECT thread_id, read_at FROM thread_reads WHERE user_id = ? AND thread_id IN (${threadIds.map(() => '?').join(',')})`,
            )
            .all(userId, ...threadIds) as { thread_id: number; read_at: number }[]
        ).map((r) => [r.thread_id, r.read_at]),
      );

/** Threads with posts after `since` that the member has not read since (user 0: a guest). */
export const listNewThreads = (
  db: Db,
  userId: number,
  since: number,
  requested: number,
): Page<ThreadWithForum> => {
  const where = `FROM threads t JOIN forums f ON f.id = t.forum_id
    LEFT JOIN thread_reads r ON r.user_id = ? AND r.thread_id = t.id
    WHERE t.deleted_at IS NULL AND t.last_post_at > ? AND (r.read_at IS NULL OR r.read_at < t.last_post_at)`;
  const total = (db.prepare(`SELECT COUNT(*) AS n ${where}`).get(userId, since) as { n: number }).n;
  const w = pageWindow(total, THREADS_PER_PAGE, requested);
  const items = db
    .prepare(
      `SELECT t.*, f.name AS forum_name, f.is_archive AS forum_is_archive ${where}
       ORDER BY t.last_post_at DESC, t.id DESC LIMIT ? OFFSET ?`,
    )
    .all(userId, since, w.limit, w.offset) as ThreadWithForum[];
  return { items, page: w.page, pages: w.pages, total };
};

export type OnlineMember = { readonly id: number; readonly username: string; readonly role: Role };

export const listOnlineMembers = (db: Db, t: number = now()): readonly OnlineMember[] =>
  db
    .prepare(
      `SELECT id, username, role FROM users
       WHERE last_activity_at > ? AND banned_at IS NULL ORDER BY username COLLATE NOCASE`,
    )
    .all(t - VISIT_GAP_SECONDS) as OnlineMember[];

export const deleteSession = (db: Db, sessionId: string): void => {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
};

export const purgeExpiredSessions = (db: Db): number =>
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now()).changes;

// Forums

type BoardCounts = {
  forum_id: number;
  thread_count: number;
  post_count: number;
  last_post_at: number | null;
};

export const listForumSummaries = (db: Db): readonly ForumSummary[] => {
  // reply_count + 1 is a thread's live post count while it has any; threads with none count 0.
  const counts = new Map(
    (
      db
        .prepare(
          `SELECT t.forum_id, COUNT(*) AS thread_count, MAX(t.last_post_at) AS last_post_at,
             SUM(CASE WHEN EXISTS (SELECT 1 FROM posts p WHERE p.thread_id = t.id AND p.deleted_at IS NULL)
                 THEN t.reply_count + 1 ELSE 0 END) AS post_count
           FROM threads t WHERE t.deleted_at IS NULL GROUP BY t.forum_id`,
        )
        .all() as BoardCounts[]
    ).map((c) => [c.forum_id, c]),
  );
  const lastThread = db.prepare(
    'SELECT id, title FROM threads WHERE forum_id = ? AND deleted_at IS NULL ORDER BY last_post_at DESC, id DESC LIMIT 1',
  );
  const lastAuthor = db.prepare(
    'SELECT author FROM posts WHERE thread_id = ? AND deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1',
  );
  return listForums(db).map((f) => {
    const c = counts.get(f.id);
    const last = c ? (lastThread.get(f.id) as { id: number; title: string } | undefined) : undefined;
    const author = last ? (lastAuthor.get(last.id) as { author: string } | undefined) : undefined;
    return {
      ...f,
      thread_count: c?.thread_count ?? 0,
      post_count: c?.post_count ?? 0,
      last_post_at: c?.last_post_at ?? null,
      last_thread_id: last?.id ?? null,
      last_thread_title: last?.title ?? null,
      last_post_author: author?.author ?? null,
    };
  });
};

/** Moves whenever posts, threads, boards or members change (triggers in migration 8): the index's cache key. */
export const indexVersion = (db: Db): string =>
  String((db.prepare('SELECT n FROM content_version').get() as { n: number }).n);

export const listForums = (db: Db): readonly Forum[] =>
  db.prepare('SELECT * FROM forums ORDER BY is_archive DESC, sort_order, name').all() as Forum[];

export const findForum = (db: Db, id: number): Forum | undefined =>
  db.prepare('SELECT * FROM forums WHERE id = ?').get(id) as Forum | undefined;

export const createForum = (
  db: Db,
  input: {
    readonly category: string;
    readonly name: string;
    readonly description: string;
    readonly sortOrder: number;
    readonly isArchive?: boolean;
    readonly legacyId?: number;
  },
): number =>
  Number(
    db
      .prepare(
        'INSERT INTO forums (category, name, description, sort_order, is_archive, legacy_id) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(
        input.category,
        input.name,
        input.description,
        input.sortOrder,
        input.isArchive ? 1 : 0,
        input.legacyId ?? null,
      ).lastInsertRowid,
  );

export const updateForum = (
  db: Db,
  id: number,
  input: {
    readonly category: string;
    readonly name: string;
    readonly description: string;
    readonly sortOrder: number;
  },
): void => {
  db.prepare('UPDATE forums SET category = ?, name = ?, description = ?, sort_order = ? WHERE id = ?').run(
    input.category,
    input.name,
    input.description,
    input.sortOrder,
    id,
  );
};

export const deleteEmptyForum = (db: Db, id: number): boolean => {
  const used = db.prepare('SELECT 1 FROM threads WHERE forum_id = ? LIMIT 1').get(id) !== undefined;
  return used ? false : db.prepare('DELETE FROM forums WHERE id = ?').run(id).changes === 1;
};

// Threads

export const listThreads = (db: Db, forumId: number, requested: number): Page<Thread> => {
  const total = (
    db
      .prepare('SELECT COUNT(*) AS n FROM threads WHERE forum_id = ? AND deleted_at IS NULL')
      .get(forumId) as {
      n: number;
    }
  ).n;
  const w = pageWindow(total, THREADS_PER_PAGE, requested);
  const items = db
    .prepare(
      `SELECT * FROM threads WHERE forum_id = ? AND deleted_at IS NULL
       ORDER BY is_sticky DESC, last_post_at DESC, id DESC LIMIT ? OFFSET ?`,
    )
    .all(forumId, w.limit, w.offset) as Thread[];
  return { items, page: w.page, pages: w.pages, total };
};

export const findThread = (db: Db, id: number): ThreadWithForum | undefined =>
  db
    .prepare(
      `SELECT t.*, f.name AS forum_name, f.is_archive AS forum_is_archive
       FROM threads t JOIN forums f ON f.id = t.forum_id WHERE t.id = ?`,
    )
    .get(id) as ThreadWithForum | undefined;

export const createThread = (
  db: Db,
  input: { readonly forumId: number; readonly title: string; readonly body: string; readonly user: User },
): number =>
  db.transaction(() => {
    const t = now();
    const threadId = Number(
      db
        .prepare(
          'INSERT INTO threads (forum_id, title, user_id, author, created_at, last_post_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(input.forumId, input.title, input.user.id, input.user.username, t, t).lastInsertRowid,
    );
    db.prepare('INSERT INTO posts (thread_id, user_id, author, body, created_at) VALUES (?, ?, ?, ?, ?)').run(
      threadId,
      input.user.id,
      input.user.username,
      input.body,
      t,
    );
    db.prepare('UPDATE users SET post_count = post_count + 1 WHERE id = ?').run(input.user.id);
    subscribe(db, input.user.id, threadId, t);
    return threadId;
  })();

export const setThreadFlag = (
  db: Db,
  threadId: number,
  flag: 'is_sticky' | 'is_locked',
  value: boolean,
): void => {
  db.prepare(`UPDATE threads SET ${flag} = ? WHERE id = ?`).run(value ? 1 : 0, threadId);
};

export const moveThread = (db: Db, threadId: number, forumId: number): void => {
  db.prepare('UPDATE threads SET forum_id = ? WHERE id = ?').run(forumId, threadId);
};

export const softDeleteThread = (db: Db, threadId: number): void => {
  db.prepare('UPDATE threads SET deleted_at = ? WHERE id = ?').run(now(), threadId);
};

// Posts

export const listPosts = (db: Db, threadId: number, requested: number): Page<PostWithAuthor> => {
  const total = (
    db
      .prepare('SELECT COUNT(*) AS n FROM posts WHERE thread_id = ? AND deleted_at IS NULL')
      .get(threadId) as {
      n: number;
    }
  ).n;
  const w = pageWindow(total, POSTS_PER_PAGE, requested);
  const items = db
    .prepare(
      `SELECT p.*, u.role AS author_role, u.post_count AS author_post_count, u.joined_at AS author_joined_at,
              am.id AS archive_member_id, am.post_count AS archive_post_count,
              am.first_post_at AS archive_first_post_at, am.claimed_by AS archive_claimed_by,
              u.location AS author_location, u.signature AS author_signature,
              av.user_id AS avatar_user_id, av.updated_at AS avatar_at
       FROM posts p LEFT JOIN users u ON u.id = p.user_id
       LEFT JOIN archive_members am ON p.is_archived = 1 AND am.username = p.author
       LEFT JOIN avatars av ON av.user_id = COALESCE(p.user_id, am.claimed_by)
       WHERE p.thread_id = ? AND p.deleted_at IS NULL
       ORDER BY p.created_at, p.id LIMIT ? OFFSET ?`,
    )
    .all(threadId, w.limit, w.offset) as PostWithAuthor[];
  return { items, page: w.page, pages: w.pages, total };
};

export const findPost = (db: Db, id: number): Post | undefined =>
  db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as Post | undefined;

export const postPosition = (db: Db, post: Post): number =>
  (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM posts WHERE thread_id = ? AND deleted_at IS NULL
         AND (created_at < ? OR (created_at = ? AND id <= ?))`,
      )
      .get(post.thread_id, post.created_at, post.created_at, post.id) as { n: number }
  ).n;

export const addReply = (
  db: Db,
  input: { readonly threadId: number; readonly body: string; readonly user: User },
): number =>
  db.transaction(() => {
    const t = now();
    const postId = Number(
      db
        .prepare('INSERT INTO posts (thread_id, user_id, author, body, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(input.threadId, input.user.id, input.user.username, input.body, t).lastInsertRowid,
    );
    db.prepare('UPDATE threads SET reply_count = reply_count + 1, last_post_at = ? WHERE id = ?').run(
      t,
      input.threadId,
    );
    db.prepare('UPDATE users SET post_count = post_count + 1 WHERE id = ?').run(input.user.id);
    subscribe(db, input.user.id, input.threadId, t);
    return postId;
  })();

export const editPost = (db: Db, postId: number, body: string, editorId: number): void => {
  db.prepare('UPDATE posts SET body = ?, edited_at = ?, edited_by = ? WHERE id = ?').run(
    body,
    now(),
    editorId,
    postId,
  );
};

export const softDeletePost = (db: Db, post: Post): void => {
  db.transaction(() => {
    db.prepare('UPDATE posts SET deleted_at = ? WHERE id = ?').run(now(), post.id);
    db.prepare('UPDATE threads SET reply_count = MAX(reply_count - 1, 0) WHERE id = ?').run(post.thread_id);
    if (post.user_id !== null) {
      db.prepare('UPDATE users SET post_count = MAX(post_count - 1, 0) WHERE id = ?').run(post.user_id);
    }
  })();
};

export const isFirstPost = (db: Db, post: Post): boolean =>
  (
    db
      .prepare('SELECT id FROM posts WHERE thread_id = ? ORDER BY created_at, id LIMIT 1')
      .get(post.thread_id) as { id: number } | undefined
  )?.id === post.id;

// Reports and moderation log

export const createReport = (db: Db, postId: number, reporterId: number, reason: string): number =>
  Number(
    db
      .prepare('INSERT INTO reports (post_id, reporter_id, reason, created_at) VALUES (?, ?, ?, ?)')
      .run(postId, reporterId, reason, now()).lastInsertRowid,
  );

export const listOpenReports = (db: Db): readonly ReportView[] =>
  db
    .prepare(
      `SELECT r.*, u.username AS reporter, p.author AS post_author, p.body AS post_body,
              t.id AS thread_id, t.title AS thread_title
       FROM reports r
       JOIN users u ON u.id = r.reporter_id
       JOIN posts p ON p.id = r.post_id
       JOIN threads t ON t.id = p.thread_id
       WHERE r.resolved_at IS NULL ORDER BY r.created_at`,
    )
    .all() as ReportView[];

export const resolveReport = (db: Db, reportId: number, moderatorId: number): boolean =>
  db
    .prepare('UPDATE reports SET resolved_at = ?, resolved_by = ? WHERE id = ? AND resolved_at IS NULL')
    .run(now(), moderatorId, reportId).changes === 1;

export const logAction = (
  db: Db,
  entry: {
    readonly actorId: number | null;
    readonly action: string;
    readonly targetType: string;
    readonly targetId: number;
    readonly detail?: string;
  },
): void => {
  db.prepare(
    'INSERT INTO mod_log (actor_id, action, target_type, target_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(entry.actorId, entry.action, entry.targetType, entry.targetId, entry.detail ?? '', now());
};

export const recentModLog = (db: Db, limit = 50): readonly ModLogEntry[] =>
  db
    .prepare(
      `SELECT m.id, u.username AS actor, m.action, m.target_type, m.target_id, m.detail, m.created_at
       FROM mod_log m LEFT JOIN users u ON u.id = m.actor_id ORDER BY m.id DESC LIMIT ?`,
    )
    .all(limit) as ModLogEntry[];

// Search

const MARK_START = '';
const MARK_END = '';
export const SNIPPET_MARKS = { start: MARK_START, end: MARK_END } as const;

export const toFtsQuery = (input: string): string | null => {
  const terms = input
    .split(/\s+/)
    .map((t) => t.replace(/"/g, '').trim())
    .filter((t) => t.length > 0)
    .slice(0, 12);
  return terms.length === 0 ? null : terms.map((t) => `"${t}"`).join(' ');
};

export type SearchInput = {
  readonly q: string;
  readonly author: string;
  readonly forumId: number | null;
  readonly titlesOnly: boolean;
};

export const EMPTY_SEARCH: SearchInput = { q: '', author: '', forumId: null, titlesOnly: false };

const NO_RESULTS: Page<SearchHit> = { items: [], page: 1, pages: 1, total: 0 };

const likePattern = (term: string): string => `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

type Query = {
  readonly from: string;
  readonly params: readonly unknown[];
  readonly select: string;
  readonly order: string;
};

/** Thread titles containing every word, optionally by thread starter and board. */
const titleQuery = (input: SearchInput): Query | null => {
  const words = input.q
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .slice(0, 12);
  if (words.length === 0 && !input.author) return null;
  const where = ['t.deleted_at IS NULL'];
  const params: unknown[] = [];
  for (const w of words) {
    where.push("t.title LIKE ? ESCAPE '\\'");
    params.push(likePattern(w));
  }
  if (input.author) {
    where.push('t.author = ? COLLATE NOCASE');
    params.push(input.author);
  }
  if (input.forumId !== null) {
    where.push('t.forum_id = ?');
    params.push(input.forumId);
  }
  return {
    from: `FROM threads t JOIN forums f ON f.id = t.forum_id WHERE ${where.join(' AND ')}`,
    params,
    select: `NULL AS post_id, t.id AS thread_id, t.title AS thread_title, f.name AS forum_name,
             t.author, t.created_at, '' AS snippet`,
    order: 't.last_post_at DESC, t.id DESC',
  };
};

/** Posts matching the words (best first), or all of an author's posts (newest first). */
const postQuery = (input: SearchInput): Query | null => {
  const match = toFtsQuery(input.q);
  if (match === null && !input.author) return null;
  const where = ['p.deleted_at IS NULL', 't.deleted_at IS NULL'];
  const params: unknown[] = [];
  if (match !== null) {
    where.push('posts_fts MATCH ?');
    params.push(match);
  }
  if (input.author) {
    // Two partial indexes cover authors, one for recovered posts and one for live ones; an OR scans every post.
    where.push(
      `p.id IN (SELECT id FROM posts WHERE is_archived = 1 AND author = ? COLLATE NOCASE
                UNION ALL SELECT id FROM posts WHERE is_archived = 0 AND author = ? COLLATE NOCASE)`,
    );
    params.push(input.author, input.author);
  }
  if (input.forumId !== null) {
    where.push('t.forum_id = ?');
    params.push(input.forumId);
  }
  return {
    from: `FROM ${match !== null ? 'posts_fts JOIN posts p ON p.id = posts_fts.rowid' : 'posts p'}
      JOIN threads t ON t.id = p.thread_id JOIN forums f ON f.id = t.forum_id
      WHERE ${where.join(' AND ')}`,
    params,
    select: `p.id AS post_id, t.id AS thread_id, t.title AS thread_title, f.name AS forum_name, p.author, p.created_at,
             ${match !== null ? `snippet(posts_fts, 0, '${MARK_START}', '${MARK_END}', '…', 24)` : "substr(p.body, 1, 200) || CASE WHEN length(p.body) > 200 THEN '…' ELSE '' END"} AS snippet`,
    order: match !== null ? 'rank' : 'p.created_at DESC, p.id DESC',
  };
};

export const search = (db: Db, input: SearchInput, requested: number): Page<SearchHit> => {
  const query = input.titlesOnly ? titleQuery(input) : postQuery(input);
  if (query === null) return NO_RESULTS;
  const total = (db.prepare(`SELECT COUNT(*) AS n ${query.from}`).get(...query.params) as { n: number }).n;
  const w = pageWindow(total, RESULTS_PER_PAGE, requested);
  const items = db
    .prepare(`SELECT ${query.select} ${query.from} ORDER BY ${query.order} LIMIT ? OFFSET ?`)
    .all(...query.params, w.limit, w.offset) as SearchHit[];
  return { items, page: w.page, pages: w.pages, total };
};

export const searchPosts = (db: Db, q: string, requested: number): Page<SearchHit> =>
  search(db, { ...EMPTY_SEARCH, q }, requested);

export const siteTotals = (db: Db): SiteTotals =>
  db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM users) AS members,
              (SELECT COUNT(*) FROM threads WHERE deleted_at IS NULL) AS threads,
              (SELECT COUNT(*) FROM posts WHERE deleted_at IS NULL) AS posts,
              (SELECT COUNT(*) FROM archive_members) AS original_members,
              (SELECT id FROM users WHERE banned_at IS NULL ORDER BY joined_at DESC, id DESC LIMIT 1) AS newest_member_id,
              (SELECT username FROM users WHERE banned_at IS NULL ORDER BY joined_at DESC, id DESC LIMIT 1) AS newest_member`,
    )
    .get() as SiteTotals;
