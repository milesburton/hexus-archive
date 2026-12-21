---
title: Recovering old posts
description: How threads from the original Hexus.net forums are recovered from public copies.
---

The Hexus forums closed to new posts around 1 March 2025. Hexus left a frozen static copy of three
boards (the closure notice, HEXUS News and HEXUS Reviews) online at `forums.hexus.net`, with every
author shown as "deleted". Everything else survives only in public archives, so posts are gathered
from these sources:

| Source | Pages | Command |
| --- | --- | --- |
| Internet Archive's Wayback Machine | vBulletin 3 thread pages (2004 to 2007), "lite" archive pages (whole threads on one page), and vBulletin 4 pages under each board's folder | `archive:list`, `archive:fetch` |
| [Common Crawl](https://commoncrawl.org/) | vBulletin 4 thread pages and printable pages (16 posts each), 2008 onwards | `node dist/archive/cli-cc.js` |
| The static copy on `forums.hexus.net` | News and Reviews threads, complete | `node dist/archive/cli-static.js` |
| WARC files, such as ArchiveBot's crawls of the forum, if access is granted | Any thread page in them | `npm run archive:warc` |

Every request sends the User-Agent `HexusArchiveBot/1.0 (+https://hexusarchive.milesburton.com/about)`.

Recovered posts go into read-only archive boards named after the original boards, under the
original usernames. They are not linked to member accounts on this site.

## The three steps

All three can be stopped and started again; each picks up where it left off.

| Step | Command | What it does | Output (in `data/archive/`) |
| --- | --- | --- | --- |
| List | `npm run archive:list` | Reads the Wayback index (CDX) for `showthread.php`, the lite archive and every board folder learnt from Common Crawl, one index page every 10 seconds (`ARCHIVE_DELAY_MS`), then keeps one copy of each thread page: the largest copy from before 2007, or failing that the largest later copy. Publishes `snapshots.jsonl` on start and after each board, so the fetcher sees finds without waiting for the whole pass. | `cdx/*.txt` (raw index pages), `snapshots.jsonl` |
| Fetch | `npm run archive:fetch` | Downloads each chosen copy in order of value: printable pages (`-print.html`) of threads the library lacks, other pages of those threads, printable pages of threads already held, then the rest. Ordinary pages of a thread with a printable page imported, fetched or queued are skipped, as are single-post links whose post is held. The queue is planned again every 1,500 pages (`ARCHIVE_BATCH`). Downloads run with two downloads at once and request starts at least 4.5 seconds apart (about 13 a minute). Uses curl, because archive.org refuses Node's built-in client. A rate limit (429) pauses every download for 1, 2, 4… up to 15 minutes; outages (5xx, timeouts) retry from 15 seconds. | `raw/*.html.gz` (untouched pages, a permanent backup), `fetched.jsonl` |
| Import | `npm run archive:import` | Parses every downloaded page and adds new posts to the database. | rows in `forums`, `threads`, `posts` |

Set `ARCHIVE_INTERVAL_MS` to change the gap between requests, `ARCHIVE_WORKERS` the number of
parallel downloads, and `ARCHIVE_DIR` to keep the files elsewhere. Stay under about 15 requests a
minute: the Internet Archive is a charity, and it blocks addresses that ask for more.

## Common Crawl

Common Crawl's index server (`index.commoncrawl.org`) often times out, so `cli-cc` reads the
published index files on `data.commoncrawl.org` instead. Each crawl's `cluster.idx` is sorted, so a
binary search with small byte-range requests finds the index blocks for `net,hexus,forums)/`, and only
those blocks are read: about 25 requests per crawl. Each chosen page is then read as one byte range
of its WARC file, 0.5 seconds apart. Crawls run newest first; a crawl that fails is retried on the
next run. Output goes to `data/archive/cc/` (`records.jsonl`, `listed.json`, `raw/`, `fetched.jsonl`).

## The static copy

Only the first listing page of each board survived in the static copy (later ones show a log-in
form), but its thread pages are all there. `cli-static` therefore takes thread URLs from the first
listing pages and from every News and Reviews URL in the Common Crawl and Wayback indexes, fetches
each thread's first page, and then its other pages. One request every 2 seconds
(`ARCHIVE_STATIC_INTERVAL_MS`). Output goes to `data/archive/static/`. Pages on these boards are
left out of the Wayback and Common Crawl downloads.

## WARC files

ArchiveTeam's ArchiveBot crawled the forum in November 2021 (job `20211102192710a7aso`, about 104
files of roughly 5 GB) and again in February and March 2025. Those files are not open to the
public, so access has been requested from the Internet Archive. If it is granted, `cli-warc` reads
them:

```sh
npm run archive:warc -- data/incoming/                 # every .warc, .warc.gz and .warc.zst in a folder
npm run archive:warc -- https://example.org/x.warc.gz  # streamed, nothing kept but the pages
npm run archive:warc -- --list warc-urls.txt           # one path or URL per line; # starts a comment
```

- Files are read as a stream, one record at a time, so a 5 GB file needs neither 5 GB of memory nor
  5 GB of disk. Streaming from a URL is the way to read the 2021 crawl on a server that cannot hold it.
- Only HTTP 200 responses for thread pages the parsers understand are kept (the same URLs the Wayback
  listing looks for). Images, other sites and the boards served by the static copy are skipped. Each page
  is kept only if it is larger than the copy already held from earlier WARC files.
- Pages go to `data/archive/warc/raw/` with the capture time in the name, listed in
  `warc/fetched.jsonl`. `warc/sources.jsonl` records each file read; a file that fails part-way (a
  dropped connection, a truncated file) is read again on the next run, and finished files are not.
- Extra request headers, such as an access key, go in a file named by `ARCHIVE_WARC_HEADERS_FILE`,
  one `Name: value` per line, with mode 600. They are never put on the command line.
- `.warc.zst` needs Node.js 22.15 or later, and only plain Zstandard works. Files compressed with a
  custom dictionary (as Wget-AT writes) need unpacking with `zstd -D` first.
- The import step picks the pages up as a fourth source (after Wayback and Common Crawl). The Wayback
  fetcher leaves out any page already held from a WARC file, and counts a WARC printable page as
  covering its thread.

## hexus.net articles

The news and reviews site, hexus.net, stopped publishing on 1 November 2021 but is still online, so
its articles are copied from the site itself rather than from the Wayback Machine (which keeps its
whole allowance for the forum). `npm run archive:hexusnet`:

1. Walks each section's listing back to its oldest page, tech first, then gaming, business, ce and
   mobile. Listings page backwards with `/<section>/?end=<unix time>`; made-up values return 404, so
   the walk follows each page's own "older" link. If that link is missing it works out the next one
   from the last article's date (UK time) plus one second. Every article found goes to
   `data/archive/hexusnet/articles.jsonl` with its title, summary, listing date and the forum thread
   it was discussed in.
2. Saves every article, tech news first, then reviews, features and the rest, newest first, and
   every page of long reviews (found in the "Page Jump" menu) as `raw/<id>-p<page>.html.gz`, listed in
   `fetched.jsonl`.

One request at a time, at least 2 seconds apart (`ARCHIVE_HEXUSNET_INTERVAL_MS`). 200 and 404 are
final; anything else is tried again on the next run. Listing progress is kept in `listing.json`.

### How the articles are shown

The articles are Hexus's own work, not members' posts, so the site shows only the headline, date,
section and the one-line summary from the listing. Each entry on `/news` links to the article on
hexus.net, to the Wayback Machine's copy (`https://web.archive.org/web/2021/<url>`), and to this
site's copy of the forum thread where readers discussed it, when the forum import has that thread
(matched on `threads.legacy_id`). A recovered comment thread links back to its article in turn.

`npm run archive:import` copies `articles.jsonl` into the `articles` table on every run, writing only
new or changed rows. The saved pages in `raw/` are kept on the server as a backup and are never
served.

## Running it on the server

Each source runs as its own systemd service. When a run ends, systemd starts it again after a
pause (`RestartSec`), and the services are enabled so they start at boot. Every step resumes where it
stopped. One unit per source, all alike apart from the script and the pause:

| Unit | Script | Pause between runs |
|---|---|---|
| `hexus-archive-list` | `cli-list.js` (with `ARCHIVE_DELAY_MS=20000`) | 6 hours |
| `hexus-archive-recover` | `cli-fetch.js` | 10 minutes |
| `hexus-archive-cc` | `cli-cc.js` | 1 hour |
| `hexus-archive-static` | `cli-static.js` | 1 hour |
| `hexus-archive-hexusnet` | `cli-hexusnet.js` | 1 hour |
| `hexus-archive-import` | `cli-import.js` | 30 minutes, so posts appear as they arrive |

```ini
# /etc/systemd/system/hexus-archive-import.service (APP and APP_USER as on your server)
[Unit]
Description=Hexus Archive recovery: import
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
User=APP_USER
Group=APP_USER
WorkingDirectory=APP
Environment=ARCHIVE_DIR=APP/data/archive
Environment=DB_PATH=APP/data/forum.db
Environment=NODE_ENV=production
ExecStart=/usr/bin/node dist/archive/cli-import.js
Restart=always
RestartSec=1800
Nice=10

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now hexus-archive-{list,recover,cc,static,import}
journalctl -u hexus-archive-import -f          # progress
sudo systemctl disable --now hexus-archive-cc  # stop one for good
```

## How pages are read

Three parsers cover the forum's page styles: `src/archive/parse.ts` (vBulletin 3 thread pages,
2004 to 2007), `src/archive/lite.ts` (the lite archive) and `src/archive/vb4.ts` (vBulletin 4 thread
and printable pages from 2008). For vBulletin 3 pages:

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

- Only pages an archive saved can be recovered, so many threads are missing pages and some boards
  are missing entirely.
- Printable and lite pages have no post numbers. The same post from different sources is matched by
  its number, by the same named author in the same minute of the thread, or by a fingerprint of the
  thread, time and end of the post; a post edited between copies can still appear twice.
- Authors in Hexus's static copy are "deleted"; that choice is kept.
- Attachments and images hosted on Hexus are not recovered; posts show `[image]` instead.
