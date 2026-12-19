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

/** Threads already imported whole from a printable page, read from the import ledger ids. */
export const wholeThreadIds = (ledgerIds: Iterable<string>): ReadonlySet<number> =>
  new Set(
    [...ledgerIds].flatMap((id) => {
      const m = id.match(/(?:^|\/)v4_(\d+)_.*[-_]print\.html\.gz$/);
      return m ? [Number(m[1])] : [];
    }),
  );

export type QueueInput = {
  readonly snapshots: readonly Keyed[];
  /** Keys already fetched. */
  readonly done: ReadonlySet<string>;
  /** Threads already held in full, so none of their pages are needed. */
  readonly wholeThreads: ReadonlySet<number>;
  /** Threads with at least one post in the database. */
  readonly heldThreads: ReadonlySet<number>;
  /** Original post ids already in the database. */
  readonly heldPosts: ReadonlySet<number>;
  /** Snapshots to leave out for other reasons (such as boards served by the static copy). */
  readonly exclude?: (s: Keyed) => boolean;
};

export type QueuePlan = {
  readonly queue: readonly Keyed[];
  readonly skipped: {
    readonly done: number;
    readonly whole: number;
    readonly heldPost: number;
    readonly excluded: number;
  };
};

/** True when the page could add a thread the library does not have yet. */
const isNew = (s: Keyed, heldThreads: ReadonlySet<number>): boolean => {
  const thread = threadIdOf(s.key);
  return thread === null || !heldThreads.has(thread);
};

/**
 * Orders the pages still to fetch: pages that could add a new thread first, then public-era copies,
 * then the largest. Pages already covered (whole thread imported, or the single post already held)
 * are left out.
 */
export const planQueue = (input: QueueInput): QueuePlan => {
  const { snapshots, done, wholeThreads, heldThreads, heldPosts, exclude } = input;
  const skipReason = (s: Keyed): keyof QueuePlan['skipped'] | null => {
    if (done.has(s.key)) return 'done';
    if (exclude?.(s)) return 'excluded';
    const thread = threadIdOf(s.key);
    if (thread !== null && wholeThreads.has(thread)) return 'whole';
    const post = postIdOf(s.key);
    if (post !== null && heldPosts.has(post)) return 'heldPost';
    return null;
  };
  const reasons = snapshots.map(skipReason);
  const count = (r: keyof QueuePlan['skipped']): number => reasons.filter((x) => x === r).length;
  const skipped = {
    done: count('done'),
    whole: count('whole'),
    heldPost: count('heldPost'),
    excluded: count('excluded'),
  };
  const queue = snapshots.filter((_, i) => reasons[i] === null);
  return {
    queue: queue.toSorted(
      (a, b) =>
        Number(isNew(b, heldThreads)) - Number(isNew(a, heldThreads)) ||
        Number(b.timestamp < PUBLIC_UNTIL) - Number(a.timestamp < PUBLIC_UNTIL) ||
        b.length - a.length,
    ),
    skipped,
  };
};
