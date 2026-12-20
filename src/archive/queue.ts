import { PUBLIC_UNTIL } from './cdx.ts';
import type { Keyed } from './store.ts';

/** The original thread id in a page key (t:, lite: or v4:), or null for single-post keys. */
export const threadIdOf = (key: string): number | null => {
  const m = key.match(/^(?:t|lite|v4):(\d+):/);
  return m ? Number(m[1]) : null;
};

/** The original post id in a single-post key (p:123), or null. */
export const postIdOf = (key: string): number | null => {
  const m = key.match(/^p:(\d+)$/);
  return m ? Number(m[1]) : null;
};

/** A vBSEO printable page (-print.html or -2-print.html): many posts to a page, so few requests per thread. */
export const isPrintKey = (key: string): boolean => /^v4:\d+:.*-print$/.test(key);

/** Threads with a printable page already imported, read from the import ledger ids. */
export const printedThreadIds = (ledgerIds: Iterable<string>): ReadonlySet<number> =>
  new Set(
    [...ledgerIds].flatMap((id) => {
      const m = id.match(/(?:^|\/)v4_(\d+)_.*[-_]print(?:\.\d{14})?\.html\.gz$/);
      return m ? [Number(m[1])] : [];
    }),
  );

/**
 * The page number in a page key (t:, lite:, or vBSEO -N / -N-print), 1 when there is none. A vBSEO
 * title ending in a number (gtx-980) reads as a late page; that only delays it within its tier.
 */
export const pageOf = (key: string): number => {
  const m = key.match(/^(?:t|lite):\d+:(\d+)/) ?? key.match(/^v4:\d+:.*-(\d+)(?:-print)?$/);
  return m ? Number(m[1]) : 1;
};

export type SkipReason = 'done' | 'excluded' | 'printed' | 'heldPost';

export type QueueInput = {
  readonly snapshots: readonly Keyed[];
  /** Keys already fetched. */
  readonly done: ReadonlySet<string>;
  /** Threads with a printable page imported: their ordinary pages are not needed. */
  readonly printedThreads: ReadonlySet<number>;
  /** Threads with at least one post in the database. */
  readonly heldThreads: ReadonlySet<number>;
  /** Original post ids already in the database. */
  readonly heldPosts: ReadonlySet<number>;
  /** Snapshots to leave out for other reasons (such as boards served by the static copy). */
  readonly exclude?: (s: Keyed) => boolean;
};

export type QueuePlan = {
  readonly queue: readonly Keyed[];
  readonly skipped: Readonly<Record<SkipReason, number>>;
};

/**
 * Orders the pages still to fetch so each request adds as much as it can, since the Wayback Machine
 * allows only about 13 a minute:
 *  1. printable pages of threads the library lacks (up to 16 posts each),
 *  2. other pages of threads the library lacks (about 10 posts each),
 *  3. printable pages of threads already held (they fill gaps),
 *  4. other thread pages, then single-post links last (one post each);
 * within each, a thread's first page before its later ones (each new thread appears as early as
 * possible), then public-era copies, then the largest.
 * Left out: ordinary pages of a thread whose printable page is imported or queued, and single-post
 * links whose post is held. Printable pages are always kept, as long threads have several.
 */
export const planQueue = (input: QueueInput): QueuePlan => {
  const { snapshots, done, printedThreads, heldThreads, heldPosts, exclude } = input;
  // A printable page counts once queued or fetched, even before its import reaches the ledger.
  const printed = new Set([
    ...printedThreads,
    ...snapshots.filter((s) => isPrintKey(s.key) && !exclude?.(s)).flatMap((s) => threadIdOf(s.key) ?? []),
  ]);
  const skipReason = (s: Keyed): SkipReason | null => {
    if (done.has(s.key)) return 'done';
    if (exclude?.(s)) return 'excluded';
    const thread = threadIdOf(s.key);
    if (thread !== null && !isPrintKey(s.key) && printed.has(thread)) return 'printed';
    const post = postIdOf(s.key);
    if (post !== null && heldPosts.has(post)) return 'heldPost';
    return null;
  };
  const reasons = snapshots.map(skipReason);
  const count = (r: SkipReason): number => reasons.filter((x) => x === r).length;
  const tier = (s: Keyed): number => {
    const thread = threadIdOf(s.key);
    if (thread === null) return 4;
    const isNew = !heldThreads.has(thread);
    const print = isPrintKey(s.key);
    if (isNew) return print ? 0 : 1;
    return print ? 2 : 3;
  };
  return {
    queue: snapshots
      .filter((_, i) => reasons[i] === null)
      .toSorted(
        (a, b) =>
          tier(a) - tier(b) ||
          pageOf(a.key) - pageOf(b.key) ||
          Number(b.timestamp < PUBLIC_UNTIL) - Number(a.timestamp < PUBLIC_UNTIL) ||
          b.length - a.length,
      ),
    skipped: {
      done: count('done'),
      excluded: count('excluded'),
      printed: count('printed'),
      heldPost: count('heldPost'),
    },
  };
};
