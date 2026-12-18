# Hexus Archive @ MilesBurton.com

A community forum for former members of the Hexus.net forums, styled after the original vBulletin
board, with threads recovered from the Internet Archive's Wayback Machine.

Live at <https://hexusarchive.milesburton.com>. Not affiliated with Hexus or its former owners.

Full documentation is in [`docs/`](docs/) (an Astro Starlight site: `npm run docs:dev`).

## Quick start

```bash
npm install
npm run dev                    # http://localhost:3000, database in data/forum.db
npm run check                  # lint, type check and tests
```

Create the first administrator (prints a one-time password):

```bash
npm run build && npm run user:create-admin -- "<username>" "<email>"
```

At first login you must choose your own password and set up two-factor authentication with an
authenticator app. Moderators and administrators always need two-factor; members can turn it on
from **Your account**.

## Stack

TypeScript on Node.js 22+, Express 5, SQLite (better-sqlite3, FTS5 search). Server-rendered HTML with
no client-side JavaScript. Tests: Vitest, Supertest and axe-core. Lint and format: Biome.

## Licence

The code is MIT licensed (see [LICENSE](LICENSE)). Posts recovered from the Wayback Machine belong to
their original authors and are not covered by it; see the site's About page for removal requests.
