---
title: Recovering old posts
description: How threads from the original Hexus.net forums are recovered from the Wayback Machine.
---

The original forums at `forums.hexus.net` are gone, but the Internet Archive's Wayback Machine saved
many thread pages. Until about the end of 2006 the forum was public, so those copies contain the
posts. Later copies are mostly the log-in page, because the forum then required members to sign in.

Recovered posts go into read-only archive boards named after the original boards, under the
original usernames. They are not linked to member accounts on this site.

## The three steps

All three can be stopped and started again; each picks up where it left off.

| Step | Command | What it does | Output (in `data/archive/`) |
| --- | --- | --- | --- |
| List | `npm run archive:list` | Reads the Wayback index (CDX) for every saved `showthread.php` page, one index page every 10 seconds, then keeps one copy of each thread page: the largest copy from before 2007, or failing that the largest later copy. | `cdx/*.txt` (raw index pages), `snapshots.jsonl` |
| Fetch | `npm run archive:fetch` | Downloads each chosen copy, public-era copies first, with two downloads at once and request starts at least 4.5 seconds apart (about 13 a minute). Uses curl, because archive.org refuses Node's built-in client. A rate limit (429) pauses every download for 1, 2, 4… up to 15 minutes; outages (5xx, timeouts) retry from 15 seconds. | `raw/*.html.gz` (untouched pages, a permanent backup), `fetched.jsonl` |
| Import | `npm run archive:import` | Parses every downloaded page and adds new posts to the database. | rows in `forums`, `threads`, `posts` |

Set `ARCHIVE_INTERVAL_MS` to change the gap between requests, `ARCHIVE_WORKERS` the number of
parallel downloads, and `ARCHIVE_DIR` to keep the files elsewhere. Stay under about 15 requests a
minute: the Internet Archive is a charity, and it blocks addresses that ask for more.

## Running it on the server

The recovery runs as a one-off systemd service on the server, so it survives log-outs. It lists,
then fetches, and imports every 30 minutes while fetching so posts appear on the site as they
arrive:

```bash
# APP is the app folder on the server and APP_USER the account that owns it
ssh "$HOST" "sudo systemd-run --unit=hexus-archive-recover --uid=$APP_USER --gid=$APP_USER \
  --working-directory=$APP \
  --setenv=ARCHIVE_DIR=$APP/data/archive \
  --setenv=DB_PATH=$APP/data/forum.db -p Nice=10 \
  /bin/bash -c 'set -e; node dist/archive/cli-list.js; node dist/archive/cli-fetch.js & F=\$!; \
  while kill -0 \$F 2>/dev/null; do sleep 1800; node dist/archive/cli-import.js || true; done; \
  wait \$F; node dist/archive/cli-import.js'"

ssh "$HOST" journalctl -u hexus-archive-recover -f                 # progress
ssh "$HOST" sudo systemctl stop hexus-archive-recover         # stop; start again later
```

## How pages are read

The parser (`src/archive/parse.ts`) understands the vBulletin 3 pages Hexus used in 2004–2006:

- Each post starts at an `<a name="post123">` anchor; `123` becomes the post's `legacy_id`, so
  importing the same page twice adds nothing, and posts a moderator deleted stay deleted.
- The author and their old member number come from the `postmenu_123` block; posts by guests keep
  the guest name.
- Dates such as `19-12-2004, 08:44 PM` are UK time (GMT or BST). "Today" and "Yesterday" are worked
  out from when the Wayback Machine saved the page.
- The message is turned into plain text: line breaks kept, links written as `text (address)`, smilies
  as their text, other images as `[image]`, quotes as `> ` lines (shown as quote boxes) and code
  blocks with their indentation.
- The board comes from the breadcrumb; threads with no breadcrumb go to "Unsorted threads".
- Pages are decoded as Windows-1252 unless they declare another character set, so curly quotes and
  pound signs come out right.

Copies that turn out to be the log-in page, or that have no posts, are counted and skipped.

## Known gaps

- Only pages the Wayback Machine saved can be recovered, so many threads are missing pages and some
  boards are missing entirely.
- The forum's "lite" archive (`archive/index.php`) is not read yet: no saved example has been checked.
- Attachments and images hosted on Hexus are not recovered; posts show `[image]` instead.
