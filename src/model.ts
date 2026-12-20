export const ROLES = ['member', 'moderator', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const isRole = (value: unknown): value is Role => ROLES.includes(value as Role);

export type User = {
  readonly id: number;
  readonly username: string;
  readonly email: string;
  readonly role: Role;
  readonly joined_at: number;
  readonly post_count: number;
  readonly banned_at: number | null;
  readonly ban_reason: string | null;
  readonly must_change_password: number;
  readonly totp_enabled_at: number | null;
  readonly last_activity_at: number | null;
  readonly last_visit_at: number | null;
  readonly location: string;
  readonly about: string;
  readonly signature: string;
  /** When the member last uploaded an avatar; null while they use the generated one. */
  readonly avatar_at: number | null;
  /** Unread private messages; only filled in for the signed-in member. */
  readonly unread_messages?: number;
  /** Subscribed threads with posts the member has not read; only for the signed-in member. */
  readonly subscription_updates?: number;
};

export type SubscribedThread = ThreadWithForum & { readonly updated: number };

export type PrivateMessage = {
  readonly id: number;
  readonly sender_id: number;
  readonly sender: string;
  readonly recipient_id: number;
  readonly recipient: string;
  readonly subject: string;
  readonly body: string;
  readonly created_at: number;
  readonly read_at: number | null;
};

export type Forum = {
  readonly id: number;
  readonly category: string;
  readonly name: string;
  readonly description: string;
  readonly sort_order: number;
  readonly is_archive: number;
  readonly legacy_id: number | null;
};

export type ForumSummary = Forum & {
  readonly thread_count: number;
  readonly post_count: number;
  readonly last_post_at: number | null;
  readonly last_thread_id: number | null;
  readonly last_thread_title: string | null;
  readonly last_post_author: string | null;
};

export type SiteTotals = {
  readonly members: number;
  readonly threads: number;
  readonly posts: number;
  readonly original_members: number;
  readonly newest_member_id: number | null;
  readonly newest_member: string | null;
};

export type Thread = {
  readonly id: number;
  readonly forum_id: number;
  readonly title: string;
  readonly user_id: number | null;
  readonly author: string;
  readonly created_at: number;
  readonly last_post_at: number;
  readonly reply_count: number;
  readonly is_archived: number;
  readonly is_sticky: number;
  readonly is_locked: number;
  readonly deleted_at: number | null;
  readonly legacy_id: number | null;
  readonly source_url: string | null;
};

export type ThreadWithForum = Thread & { readonly forum_name: string; readonly forum_is_archive: number };

export type Post = {
  readonly id: number;
  readonly thread_id: number;
  readonly user_id: number | null;
  readonly author: string;
  readonly body: string;
  readonly created_at: number;
  readonly edited_at: number | null;
  readonly edited_by: number | null;
  readonly is_archived: number;
  readonly deleted_at: number | null;
  readonly legacy_id: number | null;
};

export type PostWithAuthor = Post & {
  readonly author_role: Role | null;
  readonly author_post_count: number | null;
  readonly author_joined_at: number | null;
  /** For archived posts: the original member, when the author was a real member. */
  readonly archive_member_id: number | null;
  readonly archive_post_count: number | null;
  readonly archive_first_post_at: number | null;
  readonly archive_claimed_by: number | null;
  readonly author_location: string | null;
  readonly author_signature: string | null;
  /** The account whose uploaded avatar the post shows (the author, or whoever claimed the old name). */
  readonly avatar_user_id: number | null;
  readonly avatar_at: number | null;
};

export type Report = {
  readonly id: number;
  readonly post_id: number;
  readonly reporter_id: number;
  readonly reason: string;
  readonly created_at: number;
  readonly resolved_at: number | null;
  readonly resolved_by: number | null;
};

export type ReportView = Report & {
  readonly reporter: string;
  readonly post_author: string;
  readonly post_body: string;
  readonly thread_id: number;
  readonly thread_title: string;
};

export type ModLogEntry = {
  readonly id: number;
  readonly actor: string | null;
  readonly action: string;
  readonly target_type: string;
  readonly target_id: number;
  readonly detail: string;
  readonly created_at: number;
};

export type SearchHit = {
  /** Null for a "titles only" result, which links to the thread. */
  readonly post_id: number | null;
  readonly thread_id: number;
  readonly thread_title: string;
  readonly forum_name: string;
  readonly author: string;
  readonly created_at: number;
  readonly snippet: string;
};

export type Page<T> = {
  readonly items: readonly T[];
  readonly page: number;
  readonly pages: number;
  readonly total: number;
};
