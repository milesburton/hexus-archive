---
title: Deploy and operate
description: How the live site is hosted, deployed and checked.
---

In the examples below, `$HOST` is the SSH login for the server (for example `you@server`) and the
app lives in `~/hexus-archive` there.

## How a visitor reaches the site

```
browser → Cloudflare (TLS) → Cloudflare Tunnel → tunnel host → http://<server>:3005
```

Nothing is forwarded through the firewall: the tunnel host (`cloudflared`) connects out to
Cloudflare, and Cloudflare terminates TLS. Any reverse proxy that sets `X-Forwarded-Proto` works the
same way.

The app trusts `X-Forwarded-*` headers only from the addresses in `TRUST_PROXY` (loopback by
default), so cookies are marked `Secure` when the visitor used HTTPS. Set it to include the tunnel
host or proxy. Visitor addresses for rate limiting come from Cloudflare's `CF-Connecting-IP` header.

## The service

A systemd unit such as `/etc/systemd/system/hexusarchive.service`:

| Setting     | Value                                                                                                      |
| ----------- | ---------------------------------------------------------------------------------------------------------- |
| Command     | `/usr/bin/node dist/server.js`, working directory `~/hexus-archive`                                        |
| User        | an unprivileged account that owns `data/`                                                                  |
| Environment | `NODE_ENV=production`, `PORT=3005`, `DB_PATH=<app>/data/forum.db`, `TRUST_PROXY=loopback, <proxy address>` |
| Hardening   | `NoNewPrivileges`, `ProtectSystem=strict` with only `data/` writable, `PrivateTmp`                         |

## Deploy a new version

From the project folder on your workstation:

```bash
npm run check && npm run build
rsync -a dist package.json package-lock.json README.md "$HOST":hexus-archive/
ssh "$HOST" 'cd ~/hexus-archive && npm ci --omit=dev && sudo systemctl restart hexusarchive'
curl -s https://hexusarchive.milesburton.com/healthz      # {"ok":true}
```

Never copy over `data/`: it holds the live members and posts. Schema changes run automatically on
start (SQLite `user_version` migrations in `src/db.ts`), so back up first:

```bash
ssh "$HOST" 'cd ~/hexus-archive && node -e "require(\"better-sqlite3\")(\"data/forum.db\").backup(\"data/forum-$(date +%F).db\")"'
```

## Run book

```bash
ssh "$HOST" systemctl status hexusarchive
ssh "$HOST" journalctl -u hexusarchive -n 100
ssh "$HOST" sudo systemctl restart hexusarchive
```

| Symptom                             | Check                                                                |
| ----------------------------------- | -------------------------------------------------------------------- |
| Cloudflare error 1033 or 502        | `cloudflared` on the tunnel host (`systemctl status`, journal)       |
| 502 from Cloudflare, tunnel healthy | Is the service running and listening on 3005?                        |
| Everyone logged out after a deploy  | Expected only if `data/` was replaced; sessions live in the database |
| "Your form expired" on every post   | Browser blocking cookies, or the site reached over plain HTTP        |
