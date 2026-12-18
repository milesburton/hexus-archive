---
title: Architecture
description: How the code is organised and why.
---

The forum is one Node.js process serving server-rendered HTML from a single SQLite file. There is no
client-side JavaScript: every action is a plain HTML form, which keeps the site fast, accessible and
easy to secure.

## Layout

| Path | Purpose |
| --- | --- |
| `src/server.ts` | Entry point: reads config, opens the database, starts listening |
| `src/app.ts` | `createApp({ db })`: middleware and routers, used by the server and the tests |
| `src/web.ts` | Request helpers: sessions, CSRF check, the account gate (forced password change and staff two-factor), flash messages, rendering, security headers |
| `src/routes/` | `public.ts` (reading), `auth.ts` (register, log in, two-factor step), `account.ts` (password, two-factor setup), `posting.ts` (write), `staff.ts` (moderation, admin) |
| `src/permissions.ts` | Every "can this person do this?" rule, as pure functions |
| `src/repo.ts` | Every SQL query, as functions taking the database first |
| `src/db.ts` | Opening SQLite and running numbered migrations |
| `src/views/` | HTML: `layout.ts` (page shell), `pages.ts` and `account-pages.ts` (one function per page), `components.ts`, `css.ts` |
| `src/html.ts` | The `html` template tag that escapes every value unless it is already HTML |
| `src/totp.ts`, `src/two-factor.ts` | RFC 6238 codes, recovery codes, and checking a member's second factor |
| `src/security.ts` | Password hashing, tokens, cookie parsing, rate limiting, registration rules |
| `src/archive/` | Recovering threads from the Wayback Machine (see [Recovering old posts](/guides/archive-import/)) |
| `src/cli/` | Server-side commands: `set-role`, `create-admin`, `reset-password`, `reset-2fa` |

## Principles

- **Functional core.** Permissions, validation, paging, parsing and views are pure functions of their
  inputs, so they are tested directly. Route handlers are thin: load, check permission, act, redirect.
- **Safe by default.** Views can only produce HTML through the `html` tag, which escapes everything,
  so forgetting to escape is not possible. SQL always uses bound parameters.
- **Post, redirect, get.** Every successful form post answers `303 See Other`, so refreshing never
  re-submits. Validation errors re-render the form with the error and what was typed.
- **Soft deletes.** Posts and threads are hidden with `deleted_at`, never removed, so moderation can
  be reviewed and undone in the database.

## Request flow

1. `securityHeaders` sets the Content Security Policy and friends.
2. `express.urlencoded` parses forms (100 KB limit).
3. `sessionAndCsrf` loads the member from the `hx_sid` cookie, issues or reads the `hx_csrf` token,
   picks up any flash message, and rejects any POST whose `_csrf` field does not match.
4. The routers handle the request; unknown paths fall through to a 404 page.
