import type { Forum, Post, Role, Thread, User } from './model.ts';

type Viewer = User | null;

const RANK: Readonly<Record<Role, number>> = { member: 0, moderator: 1, admin: 2 };

export const hasRole = (user: Viewer, role: Role): boolean =>
  user !== null && user.banned_at === null && RANK[user.role] >= RANK[role];

export const isModerator = (user: Viewer): boolean => hasRole(user, 'moderator');
export const isAdmin = (user: Viewer): boolean => hasRole(user, 'admin');

const isActive = (user: Viewer): user is User => user !== null && user.banned_at === null;

export const canStartThread = (user: Viewer, forum: Forum): boolean =>
  isActive(user) && forum.is_archive === 0;

export const canReply = (user: Viewer, thread: Thread & { readonly forum_is_archive: number }): boolean =>
  isActive(user) &&
  thread.deleted_at === null &&
  thread.is_archived === 0 &&
  thread.forum_is_archive === 0 &&
  (thread.is_locked === 0 || isModerator(user));

export const canEditPost = (user: Viewer, post: Post, thread: Thread): boolean => {
  if (!isActive(user) || post.deleted_at !== null) return false;
  if (isModerator(user)) return true;
  return post.user_id === user.id && post.is_archived === 0 && thread.is_locked === 0;
};

export const canDeletePost = canEditPost;

export const canReport = (user: Viewer, post: Post): boolean =>
  isActive(user) && post.user_id !== user.id && post.deleted_at === null;

export const canChangeRole = (actor: Viewer, target: User): boolean =>
  isAdmin(actor) && actor?.id !== target.id;

export const canBan = (actor: Viewer, target: User): boolean => {
  if (!isModerator(actor) || actor?.id === target.id) return false;
  return isAdmin(actor) || target.role === 'member';
};
