import { describe, expect, it } from 'vitest';
import { planQueue, postIdOf, threadIdOf, wholeThreadIds } from '../src/archive/queue.ts';
import type { Keyed } from '../src/archive/store.ts';

const snap = (key: string, timestamp = '20050101000000', length = 1000): Keyed => ({
  key,
  timestamp,
  original: `https://forums.hexus.net/${key}`,
  status: '200',
  length,
});

const none = new Set<never>();
const plan = (snapshots: readonly Keyed[], extra: Partial<Parameters<typeof planQueue>[0]> = {}) =>
  planQueue({ snapshots, done: none, wholeThreads: none, heldThreads: none, heldPosts: none, ...extra });

describe('fetch queue', () => {
  it('reads thread and post ids from page keys', () => {
    expect(threadIdOf('t:123:2:')).toBe(123);
    expect(threadIdOf('lite:45:1')).toBe(45);
    expect(threadIdOf('v4:678:some-title-print')).toBe(678);
    expect(threadIdOf('p:99')).toBeNull();
    expect(postIdOf('p:99')).toBe(99);
    expect(postIdOf('t:1:1:')).toBeNull();
  });

  it('finds threads imported whole from printable pages in the ledger', () => {
    const ids = wholeThreadIds([
      'cc/v4_78460_wrong-graphics-card-print.html.gz',
      'wayback/v4_500_title_print.html.gz',
      'cc/v4_81173_asus-p5b-deluxe.html.gz',
      'wayback/t_34128_1_.html.gz',
    ]);
    expect([...ids].toSorted((a, b) => a - b)).toEqual([500, 78460]);
  });

  it('skips fetched, excluded, whole-thread and held-post pages and counts why', () => {
    const { queue, skipped } = plan(
      [snap('t:1:1:'), snap('t:2:3:'), snap('p:10'), snap('p:11'), snap('v4:3:x'), snap('t:4:1:')],
      {
        done: new Set(['t:1:1:']),
        wholeThreads: new Set([2]),
        heldPosts: new Set([10]),
        exclude: (s) => s.key === 'v4:3:x',
      },
    );
    expect(queue.map((s) => s.key)).toEqual(['p:11', 't:4:1:']);
    expect(skipped).toEqual({ done: 1, whole: 1, heldPost: 1, excluded: 1 });
  });

  it('puts pages that could add new threads first, then public-era copies, then the largest', () => {
    const { queue } = plan(
      [
        snap('t:1:2:', '20050101000000', 9000),
        snap('t:2:1:', '20080101000000', 500),
        snap('t:3:1:', '20050101000000', 100),
        snap('t:4:1:', '20050101000000', 200),
      ],
      { heldThreads: new Set([1]) },
    );
    expect(queue.map((s) => s.key)).toEqual(['t:4:1:', 't:3:1:', 't:2:1:', 't:1:2:']);
  });
});
