---
title: Original members
description: Profiles for the people who wrote the recovered posts, and how they claim their old name.
---

Every recovered post carries its author's name. The site turns those names into **original
members**: one profile per name, so a reader can see everything someone wrote and a former member
can find their old posts.

## Where they come from

`refreshArchiveMembers` (`src/members.ts`) rebuilds the `archive_members` table from the archived
posts after every import run (`archive:import`), so new posts show up within one import cycle.

- One member per name, ignoring case (`Bob` and `bob` are the same person).
- Names the old forum used for no real member are skipped: `deleted`, `Guest`, `Unknown`,
  `Unregistered`.
- Counts are of the **posts recovered so far**, not the member's total on the original forum.
- "First post" ignores dates before 2000, which can only be import mistakes.

The counting reads the whole archive (about 6 seconds on 860,000 posts) without a lock; only the
short write that follows (under 0.1 s) locks the database, so live posting is not held up.

## What readers see

- `/members/archive`: original members, busiest first, with a "name starts with" search.
- `/members/archive/<id>`: posts recovered, threads started, first and last post, the boards they
  posted in most, the latest threads they started and every post, newest first.
- In threads, an original member's name links to their profile, with their recovered post count and
  "Posting since".

## Reserved names

Nobody can register an original member's name. The registration form says why and points the
person to the claim process, in case the name was theirs.

## Claiming an old name

1. The former member registers under any name and logs in.
2. On their old profile they choose **Was this you?** and say how an administrator can tell: the
   email address they used on Hexus, a thread they remember, or another site where they use the
   same name. The form asks for 20 to 2,000 characters and warns not to send passwords.
3. Administrators see open claims at the top of **Admin**. Approving links the original member to
   the account; any other open claim on the same name is rejected at the same time.

Rules: one open claim per account, one account per original member, one original member per
account. Every claim and decision is written to the moderation log. A rejected member may claim
again.

Once linked, the old profile says "This member is now …", the live profile shows "On the original
Hexus", and their old posts say "Back here now".

There is no automatic proof of identity: the old forum's email addresses and passwords were never
recovered, so an administrator decides.
