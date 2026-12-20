import type { Db } from './db.ts';
import { now } from './db.ts';
import type { Page } from './model.ts';
import { pageWindow } from './paging.ts';

/** Names the old forum showed for posts without a real member behind them. */
export const NOT_MEMBERS = ['deleted', 'Guest', 'Unknown', 'Unregistered', ''] as const;
const NOT_MEMBERS_SQL = NOT_MEMBERS.map((n) => `'${n}'`).join(', ');

export const ARCHIVE_MEMBERS_PER_PAGE = 50;
export const MEMBER_POSTS_PER_PAGE = 20;

export type ArchiveMember = {
  readonly id: number;
  readonly username: string;
  readonly post_count: number;
  readonly thread_count: number;
  readonly first_post_at: number | null;
  readonly last_post_at: number | null;
  readonly claimed_by: number | null;
  readonly claimed_at: number | null;
  readonly claimed_name: string | null;
};

export type MemberPost = {
  readonly post_id: number;
  readonly thread_id: number;
  readonly thread_title: string;
  readonly forum_id: number;
  readonly forum_name: string;
  readonly body: string;
  readonly created_at: number;
};

export type MemberThread = {
  readonly id: number;
  readonly title: string;
  readonly created_at: number;
  readonly reply_count: number;
};

export type BoardCount = { readonly forum_id: number; readonly name: string; readonly posts: number };

export type ClaimView = {
  readonly id: number;
  readonly member_id: number;
  readonly member_name: string;
  readonly member_posts: number;
  readonly user_id: number;
  readonly user_name: string;
  readonly user_joined_at: number;
  readonly evidence: string;
  readonly created_at: number;
};

// Before 2000 the forum did not exist: such dates are import mistakes, not history.
const REAL_DATE = 946684800;

type Tally = {
  readonly username: string;
  readonly post_count: number;
  readonly first_post_at: number | null;
  readonly last_post_at: number | null;
};

/**
 * Rebuilds the archived members from the archived posts: one per name (case ignored), with post
 * and thread counts and first and last post. Claims are kept. Returns the number of members.
 * The counting is a plain read (seconds on the full archive); only the short write that follows
 * takes the lock, so live posting is never held up.
 */
export const refreshArchiveMembers = (db: Db): number => {
  const tallies = db
    .prepare(
      `SELECT author AS username, COUNT(*) AS post_count,
              MIN(CASE WHEN created_at >= ${REAL_DATE} THEN created_at END) AS first_post_at,
              MAX(created_at) AS last_post_at
       FROM posts
       WHERE is_archived = 1 AND deleted_at IS NULL AND TRIM(author) NOT IN (${NOT_MEMBERS_SQL})
       GROUP BY author COLLATE NOCASE`,
    )
    .all() as Tally[];
  const started = new Map(
    (
      db
        .prepare(
          `SELECT author, COUNT(*) AS n FROM threads WHERE is_archived = 1 AND deleted_at IS NULL
           GROUP BY author COLLATE NOCASE`,
        )
        .all() as { author: string; n: number }[]
    ).map((r) => [r.author.toLowerCase(), r.n]),
  );
  const upsert = db.prepare(
    `INSERT INTO archive_members (username, post_count, thread_count, first_post_at, last_post_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(username) DO UPDATE SET
       post_count = excluded.post_count,
       thread_count = excluded.thread_count,
       first_post_at = excluded.first_post_at,
       last_post_at = excluded.last_post_at`,
  );
  db.transaction(() => {
    for (const t of tallies) {
      upsert.run(
        t.username,
        t.post_count,
        started.get(t.username.toLowerCase()) ?? 0,
        t.first_post_at,
        t.last_post_at,
      );
    }
  })();
  return (db.prepare('SELECT COUNT(*) AS n FROM archive_members').get() as { n: number }).n;
};

const MEMBER_SELECT = `SELECT m.*, u.username AS claimed_name FROM archive_members m
  LEFT JOIN users u ON u.id = m.claimed_by`;

export const findArchiveMember = (db: Db, id: number): ArchiveMember | undefined =>
  db.prepare(`${MEMBER_SELECT} WHERE m.id = ?`).get(id) as ArchiveMember | undefined;

export const findArchiveMemberByName = (db: Db, username: string): ArchiveMember | undefined =>
  db.prepare(`${MEMBER_SELECT} WHERE m.username = ?`).get(username.trim()) as ArchiveMember | undefined;

/** The archived member a live account has claimed, if any. */
export const claimedMemberOf = (db: Db, userId: number): ArchiveMember | undefined =>
  db.prepare(`${MEMBER_SELECT} WHERE m.claimed_by = ?`).get(userId) as ArchiveMember | undefined;

/** An archived member's name cannot be registered by someone else. */
export const isReservedName = (db: Db, username: string): boolean =>
  findArchiveMemberByName(db, username) !== undefined;

const escapeLike = (text: string): string => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Archived members, busiest first; `q` filters by the start of the name. */
export const listArchiveMembers = (db: Db, requested: number, q = ''): Page<ArchiveMember> => {
  const prefix = `${escapeLike(q.trim())}%`;
  const total = (
    db.prepare("SELECT COUNT(*) AS n FROM archive_members WHERE username LIKE ? ESCAPE '\\'").get(prefix) as {
      n: number;
    }
  ).n;
  const w = pageWindow(total, ARCHIVE_MEMBERS_PER_PAGE, requested);
  const items = db
    .prepare(
      `${MEMBER_SELECT} WHERE m.username LIKE ? ESCAPE '\\'
       ORDER BY m.post_count DESC, m.username LIMIT ? OFFSET ?`,
    )
    .all(prefix, w.limit, w.offset) as ArchiveMember[];
  return { items, page: w.page, pages: w.pages, total };
};

/** The member's archived posts, newest first. */
export const listMemberPosts = (db: Db, member: ArchiveMember, requested: number): Page<MemberPost> => {
  const w = pageWindow(member.post_count, MEMBER_POSTS_PER_PAGE, requested);
  const items = db
    .prepare(
      `SELECT p.id AS post_id, p.thread_id, t.title AS thread_title, f.id AS forum_id, f.name AS forum_name,
              p.body, p.created_at
       FROM posts p JOIN threads t ON t.id = p.thread_id JOIN forums f ON f.id = t.forum_id
       WHERE p.is_archived = 1 AND p.author = ? COLLATE NOCASE AND p.deleted_at IS NULL
         AND t.deleted_at IS NULL
       ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
    )
    .all(member.username, w.limit, w.offset) as MemberPost[];
  return { items, page: w.page, pages: w.pages, total: member.post_count };
};

/** Threads the member started, newest first. */
export const listMemberThreads = (db: Db, member: ArchiveMember, limit = 10): readonly MemberThread[] =>
  db
    .prepare(
      `SELECT t.id, t.title, t.created_at,
              (SELECT COUNT(*) FROM posts p WHERE p.thread_id = t.id AND p.deleted_at IS NULL) - 1 AS reply_count
       FROM threads t
       WHERE t.is_archived = 1 AND t.author = ? COLLATE NOCASE AND t.deleted_at IS NULL
       ORDER BY t.created_at DESC LIMIT ?`,
    )
    .all(member.username, limit) as MemberThread[];

/** The boards the member posted in most. */
export const memberBoards = (db: Db, member: ArchiveMember, limit = 5): readonly BoardCount[] =>
  db
    .prepare(
      `SELECT f.id AS forum_id, f.name, COUNT(*) AS posts
       FROM posts p JOIN threads t ON t.id = p.thread_id JOIN forums f ON f.id = t.forum_id
       WHERE p.is_archived = 1 AND p.author = ? COLLATE NOCASE AND p.deleted_at IS NULL
       GROUP BY f.id ORDER BY posts DESC LIMIT ?`,
    )
    .all(member.username, limit) as BoardCount[];

// Claims

export type ClaimResult = 'requested' | 'already-claimed' | 'own-claim-open' | 'has-member';

/** A live account asks to be recognised as an archived member; an administrator decides. */
export const requestClaim = (db: Db, memberId: number, userId: number, evidence: string): ClaimResult =>
  db.transaction((): ClaimResult => {
    const member = findArchiveMember(db, memberId);
    if (!member || member.claimed_by !== null) return 'already-claimed';
    if (claimedMemberOf(db, userId)) return 'has-member';
    const open = db
      .prepare('SELECT 1 FROM claim_requests WHERE user_id = ? AND decided_at IS NULL')
      .get(userId);
    if (open) return 'own-claim-open';
    db.prepare(
      'INSERT INTO claim_requests (member_id, user_id, evidence, created_at) VALUES (?, ?, ?, ?)',
    ).run(memberId, userId, evidence, now());
    return 'requested';
  })();

/** The account's undecided claim, if any. */
export const openClaimOf = (db: Db, userId: number): { member_id: number; member_name: string } | undefined =>
  db
    .prepare(
      `SELECT c.member_id, m.username AS member_name FROM claim_requests c
       JOIN archive_members m ON m.id = c.member_id
       WHERE c.user_id = ? AND c.decided_at IS NULL`,
    )
    .get(userId) as { member_id: number; member_name: string } | undefined;

export const listOpenClaims = (db: Db): readonly ClaimView[] =>
  db
    .prepare(
      `SELECT c.id, c.member_id, m.username AS member_name, m.post_count AS member_posts,
              c.user_id, u.username AS user_name, u.joined_at AS user_joined_at, c.evidence, c.created_at
       FROM claim_requests c
       JOIN archive_members m ON m.id = c.member_id
       JOIN users u ON u.id = c.user_id
       WHERE c.decided_at IS NULL ORDER BY c.created_at`,
    )
    .all() as ClaimView[];

export type ClaimDecision = {
  readonly memberId: number;
  readonly userId: number;
  readonly approved: boolean;
};

/**
 * Approves or rejects an open claim. Approving links the member to the account and rejects every
 * other open claim on the same member. Returns null if the claim is not open (or the member was
 * claimed meanwhile, in which case the claim is rejected).
 */
export const decideClaim = (
  db: Db,
  claimId: number,
  adminId: number,
  approve: boolean,
): ClaimDecision | null =>
  db.transaction((): ClaimDecision | null => {
    const claim = db
      .prepare('SELECT member_id, user_id FROM claim_requests WHERE id = ? AND decided_at IS NULL')
      .get(claimId) as { member_id: number; user_id: number } | undefined;
    if (!claim) return null;
    const at = now();
    const decide = db.prepare(
      'UPDATE claim_requests SET decided_at = ?, decided_by = ?, approved = ? WHERE id = ?',
    );
    const member = findArchiveMember(db, claim.member_id);
    const possible = member?.claimed_by === null && claimedMemberOf(db, claim.user_id) === undefined;
    if (!approve || !possible) {
      decide.run(at, adminId, 0, claimId);
      return approve ? null : { memberId: claim.member_id, userId: claim.user_id, approved: false };
    }
    db.prepare('UPDATE archive_members SET claimed_by = ?, claimed_at = ? WHERE id = ?').run(
      claim.user_id,
      at,
      claim.member_id,
    );
    decide.run(at, adminId, 1, claimId);
    db.prepare(
      'UPDATE claim_requests SET decided_at = ?, decided_by = ?, approved = 0 WHERE member_id = ? AND decided_at IS NULL',
    ).run(at, adminId, claim.member_id);
    return { memberId: claim.member_id, userId: claim.user_id, approved: true };
  })();
