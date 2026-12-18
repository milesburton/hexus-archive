---
title: Testing
description: What the tests cover and how to run them.
---

```bash
npm test             # all tests
npm run coverage     # with coverage; fails below 80% lines, functions, statements or 75% branches
npm run check        # lint + type check + tests, the same as CI
```

Each test gets a fresh in-memory database, so tests are independent and fast.

| File | Covers |
| --- | --- |
| `html.test.ts` | Escaping, including attribute break-outs |
| `security.test.ts` | Password hashing, tokens, cookie parsing, rate limiter, registration rules |
| `permissions.test.ts` | Every permission rule for visitors, members, moderators, admins and banned members |
| `paging.test.ts`, `components.test.ts` | Paging maths, page links, dates, role badges, config |
| `repo.test.ts` | Every query: counts, soft deletes, sessions, bans, reports, the moderation log, search |
| `app.test.ts` | The whole app over HTTP: registration, log-in, CSRF, rate limits, posting, editing, reporting, moderation, administration, security headers and escaping |
| `a11y.test.ts`, `contrast.test.ts` | Accessibility (see [Accessibility](/reference/accessibility/)) |
| `archive/*.test.ts` | Parsing recovered Hexus pages and importing them |

Live infrastructure (the tunnel, the server, the Wayback Machine) is not tested in CI; the
deployment guide has the manual checks.
