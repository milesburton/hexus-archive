import { describe, expect, it } from 'vitest';
import {
  isPrintKey,
  pageOf,
  planQueue,
  postIdOf,
  printedThreadIds,
  type QueueInput,
  threadIdOf,
} from '../src/archive/queue.ts';
import type { Keyed } from '../src/archive/store.ts';

const snap = (key: string, timestamp = '20050101000000', length = 1000): Keyed => ({
  key,
  timestamp,
  original: `https://forums.hexus.net/${key}`,
  status: '200',
  length,
});

const none = new Set<never>();
const plan = (snapshots: readonly Keyed[], extra: Partial<QueueInput> = {}) =>
  planQueue({ snapshots, done: none, printedThreads: none, heldThreads: none, heldPosts: none, ...extra });
const keys = (q: readonly Keyed[]): readonly string[] => q.map((s) => s.key);

describe('fetch queue', () => {
  it('reads thread and post ids from page keys', () => {
    expect(threadIdOf('t:123:2:')).toBe(123);
    expect(threadIdOf('lite:45:1')).toBe(45);
    expect(threadIdOf('v4:678:some-title-print')).toBe(678);
    expect(threadIdOf('p:99')).toBeNull();
    expect(postIdOf('p:99')).toBe(99);
    expect(postIdOf('t:1:1:')).toBeNull();
  });

  it('recognises printable pages, including later ones', () => {
    expect(isPrintKey('v4:1:title-print')).toBe(true);
    expect(isPrintKey('v4:1:title-2-print')).toBe(true);
    expect(isPrintKey('v4:1:title-2')).toBe(false);
    expect(isPrintKey('t:1:1:')).toBe(false);
  });

  it('finds threads with a printable page in the import ledger', () => {
    const ids = printedThreadIds([
      'cc/v4_78460_wrong-graphics-card-print.html.gz',
      'wayback/v4_500_title_print.html.gz',
      'cc/v4_81173_asus-p5b-deluxe.html.gz',
      'wayback/t_34128_1_.html.gz',
    ]);
    expect([...ids].toSorted((a, b) => a - b)).toEqual([500, 78460]);
  });

  it('skips fetched, excluded and held-post pages and counts why', () => {
    const { queue, skipped } = plan(
      [snap('t:1:1:'), snap('p:10'), snap('p:11'), snap('v4:3:x'), snap('t:4:1:')],
      {
        done: new Set(['t:1:1:']),
        heldPosts: new Set([10]),
        exclude: (s) => s.key === 'v4:3:x',
      },
    );
    expect(keys(queue)).toEqual(['t:4:1:', 'p:11']);
    expect(skipped).toEqual({ done: 1, excluded: 1, printed: 0, heldPost: 1 });
  });

  it('drops ordinary pages of a printed thread but keeps every printable page', () => {
    const { queue, skipped } = plan(
      [snap('t:2:1:'), snap('v4:2:a-2'), snap('v4:2:a-print'), snap('v4:2:a-2-print'), snap('v4:5:b-3')],
      { printedThreads: new Set([5]) },
    );
    expect(keys(queue).toSorted()).toEqual(['v4:2:a-2-print', 'v4:2:a-print']);
    expect(skipped.printed).toBe(3);
  });

  it('still counts a printable page as covering its thread after it has been fetched', () => {
    const { queue } = plan([snap('v4:2:a-print'), snap('v4:2:a-2')], { done: new Set(['v4:2:a-print']) });
    expect(queue).toEqual([]);
  });

  it('orders new-thread print pages, then new-thread pages, then held-thread prints, then the rest', () => {
    const { queue } = plan(
      [
        snap('t:1:2:', '20050101000000', 9000),
        snap('v4:1:held-2-print', '20210101000000', 50),
        snap('t:2:1:', '20080101000000', 500),
        snap('t:3:1:', '20050101000000', 100),
        snap('t:4:1:', '20050101000000', 200),
        snap('v4:9:new-print', '20210101000000', 10),
      ],
      { heldThreads: new Set([1]) },
    );
    expect(keys(queue)).toEqual(['v4:9:new-print', 't:4:1:', 't:3:1:', 't:2:1:', 'v4:1:held-2-print']);
  });

  it('reads page numbers from page keys', () => {
    expect(pageOf('t:5:3:')).toBe(3);
    expect(pageOf('lite:5:2')).toBe(2);
    expect(pageOf('v4:5:title-7-print')).toBe(7);
    expect(pageOf('v4:5:title-print')).toBe(1);
    expect(pageOf('v4:5:title-4')).toBe(4);
    expect(pageOf('p:5')).toBe(1);
  });

  it('fetches first pages before later ones and single-post links last', () => {
    const { queue } = plan([
      snap('p:77', '20050101000000', 99999),
      snap('v4:8:b-3-print', '20210101000000', 9000),
      snap('v4:9:a-print', '20210101000000', 10),
      snap('v4:8:b-print', '20210101000000', 20),
      snap('t:4:2:', '20050101000000', 9000),
      snap('t:4:1:', '20050101000000', 10),
    ]);
    expect(keys(queue)).toEqual([
      'v4:8:b-print',
      'v4:9:a-print',
      'v4:8:b-3-print',
      't:4:1:',
      't:4:2:',
      'p:77',
    ]);
  });
});
