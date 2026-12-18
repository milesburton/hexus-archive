---
title: Security
description: How members, passwords and forms are protected.
---

| Threat | Protection |
| --- | --- |
| Cross-site scripting | Every value goes through the escaping `html` tag. The Content Security Policy forbids scripts entirely (`script-src 'none'`) and allows styles only from the site. |
| Cross-site request forgery | Every form carries a token that must match the `hx_csrf` cookie (compared in constant time); cookies are `SameSite=Lax`. `form-action 'self'` stops forms posting elsewhere. |
| Stolen passwords | scrypt (N=16384, r=8, p=1) with a random salt per password. Minimum 10 characters. |
| Account takeover | Optional two-factor authentication for members, compulsory for moderators and administrators: RFC 6238 codes (SHA-1, 6 digits, 30 s, ±1 step) from any authenticator app. A code cannot be used twice. Ten single-use recovery codes, stored only as SHA-256 hashes. The second step is a separate 5-minute challenge (`hx_2fa` cookie, 5 wrong codes) and is limited to 5 codes per member every 15 minutes. Turning it on needs the password and a working code. |
| Guessing passwords | 10 attempts per address and username every 15 minutes. Unknown usernames take as long as wrong passwords, and the message never says which was wrong. |
| Spam sign-ups | 5 registrations per address per hour, and a hidden form field that bots fill in. |
| Flooding | 20 posts or threads per member every 10 minutes; 10 reports per hour. |
| Session theft | Session cookies are `HttpOnly`, `Secure` over HTTPS, random 256-bit ids, deleted on log-out, ban, password change or reset and two-factor reset. A session is only made after both steps of a two-factor log-in. |
| Open redirects | After log-in the app only follows same-site paths (`/…`, not `//…`). |
| Clickjacking | `frame-ancestors 'none'`. |
| Admin passwords | Administrators made on the command line get a random one-time password and must choose their own, then set up two-factor, before any other page opens. |
| Privilege misuse | All permission rules are in `src/permissions.ts` and tested. Admins cannot change their own role; moderators cannot ban staff. All staff actions are logged. |

## Known limits

- Rate limits are kept in memory, so they reset when the service restarts.
- Visitor addresses come from Cloudflare's `CF-Connecting-IP` header. Anyone who can reach port
  3005 directly (not through Cloudflare) could fake it, so keep that port off the internet.
- Two-factor secrets are stored in the database unencrypted, as they must be to check codes. Protect
  `data/forum.db` and its backups like a password file.
- There is no email, so there is no self-service password reset. Administrators reset passwords on
  the server.
