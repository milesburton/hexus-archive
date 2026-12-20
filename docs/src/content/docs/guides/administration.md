---
title: Administering
description: Roles, two-factor authentication, boards and account problems.
---

Administrators see an **Admin** tab with every member and every board. Commands below run in the
app folder on the server (`ssh "$HOST"`, then `cd ~/hexus-archive`).

## The first administrator

```bash
npm run user:create-admin -- "<username>" "<email>" ~/admin-password.txt
```

This makes an administrator with a random one-time password, written to the file given (mode 600;
leave the file name off to print it instead). Read it, delete the file, and log in. The site then
holds the account on its account pages until you have:

1. chosen your own password, and
2. turned on two-factor authentication with an authenticator app, and saved the ten recovery codes.

Only then do the Admin and Moderation pages open.

## Roles

There are three roles: member, moderator and administrator. Change a role in the Admin page's
members table, or with `npm run user:role -- "<username>" <member|moderator|admin>`.
Administrators cannot change their own role, so the site always keeps at least the administrator
who is making changes.

Moderators and administrators **must** use two-factor authentication. A member promoted to staff is
sent to set it up at their next page view, and staff cannot turn it off.

## Two-factor problems

A member who has lost their phone can log in with one of their recovery codes, then set up the app
again from **Your account → Two-factor authentication**. If they have no codes left, check who is
asking, then use **Reset** in the Admin page's Two-factor column (not available for your own
account), or on the server:

```bash
npm run user:reset-2fa -- "<username>"
```

Both log the member out everywhere. Staff must set two-factor up again at their next login.

## Claims on original members

Open claims are listed at the top of **Admin**. Read the evidence, then approve or reject; see
[Original members](/guides/original-members/). Approving one claim rejects any other open claim on
the same name.

## Boards

Edit a board's category, name, description and order in place. Boards are grouped on the front page
by category, archive boards last. **Add a board** creates a new community board. Archive boards are
created by the importer, not here.

## Forgotten passwords

The site does not send email, so password resets are done by an administrator on the server. Check
who is asking first (for example by a post from a known address or account), then:

```bash
npm run user:password -- "<username>"
```

It prints a new random password and logs the member out everywhere. Send it to them privately; they
must choose a new one at their next login. Two-factor stays on if they had it.
