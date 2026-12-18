---
title: Run it locally
description: Install, run and check the forum on your own machine.
---

You need Node.js 22.18 or newer (it runs TypeScript directly) and a C toolchain only if
`better-sqlite3` has no prebuilt binary for your platform.

```bash
npm install
npm run dev          # http://localhost:3000, restarts on change
```

The database is created at `data/forum.db` on first start, with five community boards. Set
`DB_PATH` to use another file and `PORT` for another port.

## Make yourself an administrator

Register in the browser, then:

```bash
npm run build
npm run user:role -- "your name" admin
```

## Checks

```bash
npm run check        # Biome lint and format check, TypeScript, all tests
npm run coverage     # tests with a coverage report (fails under 80% lines)
npm run format       # apply Biome formatting
```

## The docs site

```bash
npm --prefix docs install
npm run docs:dev     # http://localhost:4321
npm run docs:build   # static site in docs/dist
```
