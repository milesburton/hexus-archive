---
title: Data model
description: The SQLite tables and what they hold.
---

One SQLite database (`data/forum.db`, WAL mode, foreign keys on). Times are Unix seconds.
Migrations live in `src/db.ts` and run on start; `PRAGMA user_version` records which have run.

| Table | Holds | Notes |
| --- | --- | --- |
| `users` | Members | `role` is `member`, `moderator` or `admin`. Usernames and emails are unique, case-insensitively. `banned_at` and `ban_reason` are set by bans. `must_change_password` holds a member on the password page. `totp_secret` (base32), `totp_enabled_at` and `totp_last_step` (the last code used, to stop replays) are two-factor; `totp_pending_secret` is the key shown during setup. |
| `forums` | Boards | `category` groups boards on the front page. `is_archive` boards are read-only. `legacy_id` is the original Hexus board number for imported boards. |
| `threads` | Threads | `author` is a copy of the starter's name (recovered threads have no `user_id`). `is_sticky`, `is_locked`, `is_archived`, `deleted_at`. `legacy_id` and `source_url` point back to the Wayback copy. |
| `posts` | Posts | Plain text, shown with line breaks kept. `edited_at` and `edited_by` record edits. `legacy_id` is the original Hexus post number. |
| `posts_fts` | Search index | FTS5 table kept in step with `posts` by triggers. |
| `sessions` | Log-ins | Random 256-bit id in the `hx_sid` cookie; 30 days. Removed on log-out, ban, password change and two-factor reset. |
| `login_challenges` | Half-finished two-factor log-ins | Random id in the `hx_2fa` cookie; 5 minutes, 5 attempts. Deleted when the code is accepted. |
| `recovery_codes` | Two-factor recovery codes | SHA-256 of each code; `used_at` set when spent. |
| `reports` | Reported posts | Open until a moderator resolves them. |
| `mod_log` | Staff actions | Who did what to which thread, post, member or board. |
| `archive_members` | Original members | Rebuilt from archived posts after each import ([Original members](/guides/original-members/)). `username` is unique ignoring case. `claimed_by` links the live account that proved it was theirs (unique). |
| `claim_requests` | Claims on original members | `evidence` is the member's own words. Open while `decided_at` is null; one open claim per account. `approved` is 1 or 0 once decided. |
| `mosaic_tiles` | Background mosaic pictures | A 120 pixel square JPEG `thumb` of a picture from a recovered post, with its original `src`, the Hexus `legacy_post_id` and the local `post_id` it links to (null if that post is not here). `sha` (of the original file) is unique. `hidden_at` and `hidden_by` are set when staff hide it ([Background mosaic](/guides/background-mosaic/)). |
| `forum_stats` | Running totals per board | Live threads and live posts in live threads, kept by triggers on `forums`, `threads` and `posts` (migration 15) so the front page and site totals never count rows. Posts and threads are only soft-deleted, so the triggers see every change. |

Archived posts have an index on `author` (case ignored) and `created_at`, for member profiles.

Counts (`threads.reply_count`, `users.post_count`, `forum_stats`) are kept up to date as posts are added and
deleted, so pages do not count rows on every request.
