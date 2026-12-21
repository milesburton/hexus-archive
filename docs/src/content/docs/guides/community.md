---
title: Look and community features
description: "The mid-2000s forum skin, and what members can do: new posts, profiles, private messages, subscriptions and search."
---

The site is built to feel like an enthusiast forum from about 2006, in its own design: a navy and
amber skin and its own CRT logo. It uses no Hexus logo or trademarks.

## The look

- **Skin**: `src/views/css.ts`. All colour pairs are checked for WCAG AA contrast in
  `test/contrast.test.ts`, so change a colour there and the test tells you if it fails.
- **Header**: logo, a quick login box for guests, and for members a welcome panel with their
  avatar, last visit and links to messages, subscriptions and their account.
- **Board and thread icons** (`src/views/icons.ts`): folder icons for new posts, no new posts,
  hot (20+ replies), sticky and locked, with a legend under each list.
- **Postbit**: next to each post is the author's rank (by post count, from Newcomer to Part of the
  Furniture), avatar, join date or "posting since", location and post count. Their signature
  goes under the post.
- **Front page** is cached until the content changes (`cachedBy` with the `content_version`
  counter that triggers update), so members' activity does not rebuild it.

## New posts and who's online

- Activity is recorded at most once a minute. A gap of 15 minutes starts a new visit, and the end
  of the previous visit becomes the member's **last visit**.
- **New posts** (`/new`) lists threads with posts since the last visit that the member has not
  read. Guests see the last 24 hours. Opening a thread marks it read; "Mark all posts read" clears
  the list.
- **Who's online** shows members active in the last 15 minutes and a count of guests. Guests are
  counted in memory from a hash of their address, and nothing about them is stored.

## Profiles

Members edit these under **Your account → Profile** (`/account/profile`):

- **Avatar**: PNG, JPEG or GIF, at most 100 KB and 200 by 200 pixels. The type is read from the
  file's contents, not its name, and SVG is refused because it can carry script. Members without
  one get a generated pattern.
- **Location** (50 characters), **About you** (1,000) and a **signature** (4 lines, 300
  characters).
- An original member who has claimed their old name shows their new avatar on their old posts too.

## Private messages

- **Inbox** (`/messages`), **Sent** (`/messages/sent`) and **New message** (`/messages/new`).
  "Send … a private message" on a member's profile fills in the name.
- The header shows how many messages are unread. Sent messages show when they were read.
- **Reply** fills in the sender, a "Re:" subject and the message quoted.
- Each side deletes its own copy; the message is removed from the database when both have.
- Subjects are up to 100 characters and messages up to 5,000. A member can send 10 messages in
  10 minutes. Nobody can message themselves, a banned member or a name that is not a member here.
  Original members can be messaged once they have joined and claimed their name.
- Only the sender and the recipient can open a message. Staff cannot read them.
- **Blocked members** (`/messages/blocked`): a member can block others, there or with the button on
  their profile. A blocked member cannot send them messages (they are told the recipient "is not
  accepting private messages from you"), and messages they sent earlier are hidden from the inbox
  and the unread count until they are unblocked. A block works one way. Moderators and
  administrators cannot be blocked, and a block never stops staff, so notices always arrive.

## Subscriptions

- Members follow the threads they start or reply to, and can subscribe to any other thread with
  the button at the top of it.
- The header shows **Subscriptions: N updated** when followed threads have replies the member
  has not read. `/subscriptions` lists those first, in bold, with an Unsubscribe button on each.
- There is no separate notifications table: a thread counts as updated when its last post is newer
  than both the subscription and the member's last read of it, so reading the thread clears it.

## Search

`/search` takes any mix of:

- **Words**: full-text search of posts, best matches first, with the matches highlighted.
- **Posted by**: a member's name, ignoring case, for live and recovered posts alike. With only a
  name you get their posts, newest first.
- **Board**: limit to one board.
- **Search thread titles only**: matches threads whose titles contain every word (`%` and `_` are
  taken literally), optionally by thread starter.

The quick search box in the navigation bar searches words only.

Speed on the live archive (900,000 posts): most searches take under 0.2 s, and an author with
15,000 posts takes about 0.2 s. A very common word such as "the" matches most posts and takes
about 3 s, because every match is ranked.

## Tables

| Table | Added in | Holds |
| --- | --- | --- |
| `thread_reads` | migration 8 | When each member last read each thread |
| `content_version` | migration 8 | A counter that content changes move; the front-page cache key |
| `avatars` | migration 9 | Uploaded avatars, as image data |
| `private_messages` | migration 10 | Messages, with a deleted flag for each side |
| `thread_subscriptions` | migration 11 | Who follows which thread, and since when |
| `user_blocks` | migration 12 | Who has blocked whom from sending them private messages |
| `articles` | migration 13 | hexus.net headlines, summaries and links for `/news` |

Migration 11 also adds `idx_posts_live_author`. With the archive's `idx_posts_author`, it lets
search find an author's posts without scanning the whole table.
