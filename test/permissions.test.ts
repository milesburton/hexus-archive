import { describe, expect, it } from 'vitest';
import type { Forum, Post, Role, Thread, User } from '../src/model.ts';
import {
  canBan,
  canChangeRole,
  canDeletePost,
  canEditPost,
  canReply,
  canReport,
  canStartThread,
  hasRole,
  isAdmin,
  isModerator,
} from '../src/permissions.ts';

const user = (id: number, role: Role = 'member', banned = false): User => ({
  id,
  username: `u${id}`,
  email: `u${id}@example.com`,
  role,
  joined_at: 0,
  post_count: 0,
  banned_at: banned ? 1 : null,
  ban_reason: banned ? 'spam' : null,
  must_change_password: 0,
  totp_enabled_at: null,
  last_activity_at: null,
  last_visit_at: null,
  location: '',
  about: '',
  signature: '',
  avatar_at: null,
});

const forum = (isArchive = false): Forum => ({
  id: 1,
  category: 'Community',
  name: 'General',
  description: '',
  sort_order: 1,
  is_archive: isArchive ? 1 : 0,
  legacy_id: null,
});

const thread = (
  changes: Partial<Thread & { forum_is_archive: number }> = {},
): Thread & { forum_is_archive: number } => ({
  id: 1,
  forum_id: 1,
  title: 't',
  user_id: 1,
  author: 'u1',
  created_at: 0,
  last_post_at: 0,
  reply_count: 0,
  is_archived: 0,
  is_sticky: 0,
  is_locked: 0,
  deleted_at: null,
  legacy_id: null,
  source_url: null,
  forum_is_archive: 0,
  ...changes,
});

const post = (changes: Partial<Post> = {}): Post => ({
  id: 1,
  thread_id: 1,
  user_id: 1,
  author: 'u1',
  body: 'hi',
  created_at: 0,
  edited_at: null,
  edited_by: null,
  is_archived: 0,
  deleted_at: null,
  legacy_id: null,
  ...changes,
});

const member = user(1);
const other = user(2);
const mod = user(3, 'moderator');
const admin = user(4, 'admin');
const bannedAdmin = user(5, 'admin', true);

describe('roles', () => {
  it('ranks admin above moderator above member', () => {
    expect([hasRole(member, 'moderator'), hasRole(mod, 'moderator'), hasRole(admin, 'moderator')]).toEqual([
      false,
      true,
      true,
    ]);
    expect([isAdmin(mod), isAdmin(admin), isModerator(null)]).toEqual([false, true, false]);
  });

  it('gives banned users no powers', () => {
    expect(isAdmin(bannedAdmin)).toBe(false);
    expect(canStartThread(bannedAdmin, forum())).toBe(false);
  });
});

describe('posting', () => {
  it('lets active members start threads, but not in archive boards or when logged out', () => {
    expect(canStartThread(member, forum())).toBe(true);
    expect(canStartThread(member, forum(true))).toBe(false);
    expect(canStartThread(null, forum())).toBe(false);
  });

  it('blocks replies to archived, deleted and archive-board threads', () => {
    expect(canReply(member, thread())).toBe(true);
    expect(canReply(member, thread({ is_archived: 1 }))).toBe(false);
    expect(canReply(member, thread({ deleted_at: 5 }))).toBe(false);
    expect(canReply(member, thread({ forum_is_archive: 1 }))).toBe(false);
    expect(canReply(null, thread())).toBe(false);
  });

  it('lets only moderators reply to locked threads', () => {
    expect(canReply(member, thread({ is_locked: 1 }))).toBe(false);
    expect(canReply(mod, thread({ is_locked: 1 }))).toBe(true);
  });
});

describe('editing and deleting', () => {
  it('lets authors edit their own posts', () => {
    expect(canEditPost(member, post(), thread())).toBe(true);
    expect(canEditPost(other, post(), thread())).toBe(false);
  });

  it('stops authors editing in locked threads or recovered posts', () => {
    expect(canEditPost(member, post(), thread({ is_locked: 1 }))).toBe(false);
    expect(canEditPost(member, post({ is_archived: 1 }), thread())).toBe(false);
  });

  it('lets moderators edit and delete anything not already deleted, including recovered posts', () => {
    expect(canEditPost(mod, post({ is_archived: 1, user_id: null }), thread({ is_locked: 1 }))).toBe(true);
    expect(canDeletePost(mod, post({ deleted_at: 1 }), thread())).toBe(false);
  });
});

describe('reporting', () => {
  it('lets members report other people’s posts, once logged in', () => {
    expect(canReport(other, post())).toBe(true);
    expect(canReport(member, post())).toBe(false);
    expect(canReport(null, post())).toBe(false);
    expect(canReport(other, post({ deleted_at: 1 }))).toBe(false);
  });
});

describe('staff powers', () => {
  it('lets admins change other people’s roles, but not their own', () => {
    expect(canChangeRole(admin, member)).toBe(true);
    expect(canChangeRole(admin, admin)).toBe(false);
    expect(canChangeRole(mod, member)).toBe(false);
  });

  it('lets moderators ban members only, and admins ban anyone but themselves', () => {
    expect(canBan(mod, member)).toBe(true);
    expect(canBan(mod, mod)).toBe(false);
    expect(canBan(mod, admin)).toBe(false);
    expect(canBan(admin, mod)).toBe(true);
    expect(canBan(admin, admin)).toBe(false);
    expect(canBan(member, other)).toBe(false);
  });
});
