---
title: Background mosaic
description: How the site's background is built from pictures members posted, and how staff take one out.
---

The page background is a mosaic of small, darkened copies of pictures that members posted on the
Hexus forums: cars, computer builds, aircraft, animals, landscapes. Every picture is credited on
[Pictures from members' posts](/pictures), which links each one to the post it came from. The
footer of every page links there as "Background pictures".

## What is kept

Only a 120 pixel square copy of each picture is stored, in the `mosaic_tiles` table, with the
original address and the Hexus post id. The full-size originals are not served.

Pictures were chosen by eye from numbered contact sheets. Left out on purpose:

- photos where a person or a child can be recognised (weddings, portraits, gigs, street photos)
- personal documents, screenshots, charts and other pictures that are mostly text
- memes, crude or sexualised pictures
- images whose host now serves a placeholder (Photobucket and TinyPic)

Small or silhouetted figures in a landscape were allowed.

## Building it

The steps run on the server, where the forum's raw pages are.

1. **Collect.** A one-off script read the recovered posts for picture addresses and fetched the ones
   still online, one request a second, into a folder with `img/` and `fetched.jsonl` (one line per
   address: `src`, `postId`, `status`, `file`). The Wayback Machine was not used for this.
2. **Prepare.** `npm run mosaic:prepare -- <folder>` drops pictures that are too small, oddly shaped,
   flat or from placeholder hosts, merges near-duplicates (the same picture posted again, found by a
   64-bit difference hash) and leaves out pictures posted in more than three posts, which are
   usually signatures or banners. It writes `review/candidates.jsonl` and numbered contact sheets,
   48 to a sheet, in `review/sheets/`.
3. **Review.** Look at each sheet and write the numbers to keep in a text file, one line per sheet:

   ```text
   1: 3 4 5 9
   2: 50 51 # 52 was a wedding photo
   ```

4. **Add.** `npm run mosaic:add -- <folder> <approved file>` stores the thumbnails. Running it again
   skips pictures already added, so a later review can add more.

The site composes the background itself from the stored thumbnails when `/mosaic.jpg` is first
asked for, and again whenever a picture is added, hidden or shown. It shows at most 800 pictures at
80 pixels each (`MAX_BACKGROUND_TILES`), because with every picture at once each one is too small to
make out. Which 800 is drawn by a shuffle seeded with the day number (UTC), so the background is
steady through a day and changes at midnight; an hourly check builds the new one before a visitor
asks for it. Every picture appears on some days. The grid is about 16:9; spare cells repeat
pictures from the start. The result is desaturated, darkened and tinted towards the site's steel
blue so the panels on top keep their contrast.

If there are no tiles, `/mosaic.jpg` answers 404 and the page falls back to plain navy.

## Hiding a picture

Moderators and administrators see a **Hide** button under each picture on the pictures page. A
hidden picture leaves the background within five minutes (browsers keep the background that long)
and its thumbnail is no longer served to anyone else. It stays on the staff view, faded, with
**Show again**. Both actions are in the moderation log.

To remove one for good, delete its row:

```sh
sqlite3 data/forum.db "DELETE FROM mosaic_tiles WHERE id = 123"
```
