import { execFile } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomToken } from '../security.ts';

export type Fetched = { readonly status: number; readonly body: Buffer };

/**
 * archive.org answers Node's built-in fetch with 429 but serves curl normally, so downloads go
 * through curl. Bodies are written to a temporary file to keep binary data intact.
 */
/** Identifies us honestly to every site we read. */
export const USER_AGENT = 'HexusArchiveBot/1.0 (+https://hexusarchive.milesburton.com/about)';

export type CurlOptions = {
  readonly timeoutSeconds?: number;
  /** An inclusive byte range, for reading one record out of a Common Crawl WARC file. */
  readonly range?: { readonly offset: number; readonly length: number };
};

export const curlArgs = (url: string, out: string, options: CurlOptions = {}): readonly string[] => {
  const { timeoutSeconds = 90, range } = options;
  return [
    '-sS',
    '-L',
    '--max-time',
    String(timeoutSeconds),
    '-A',
    USER_AGENT,
    ...(range ? ['-r', `${range.offset}-${range.offset + range.length - 1}`] : []),
    '-o',
    out,
    '-w',
    '%{http_code}',
    '--',
    url,
  ];
};

export const curlGet = (url: string, options: CurlOptions = {}): Promise<Fetched> => {
  const out = path.join(tmpdir(), `hexus-${randomToken(8)}.bin`);
  const timeoutSeconds = options.timeoutSeconds ?? 90;
  return new Promise<Fetched>((resolve) => {
    execFile(
      'curl',
      [...curlArgs(url, out, options)],
      { timeout: (timeoutSeconds + 10) * 1000 },
      async (_err, stdout) => {
        const status = Number.parseInt(String(stdout).trim(), 10) || 0;
        const body = await readFile(out).catch(() => Buffer.alloc(0));
        await rm(out, { force: true });
        resolve({ status, body });
      },
    );
  });
};

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export const isRetryable = (status: number): boolean => status === 0 || status === 429 || status >= 500;

export const backoffMs = (attempt: number, baseMs = 60_000, capMs = 15 * 60_000): number =>
  Math.min(capMs, baseMs * 2 ** attempt);

/** Rate limits (429) wait a minute and up; outages (5xx, timeouts) are usually brief, so start at 15 s. */
export const backoffFor = (status: number, attempt: number): number =>
  status === 429 ? backoffMs(attempt) : backoffMs(attempt, 15_000);

export type Pacer = {
  /** Resolves when the caller may start its next request. */
  readonly next: () => Promise<void>;
  /** Holds every caller back for `ms`, for example after a 429. */
  readonly holdFor: (ms: number) => void;
};

/** Spaces request starts at least `intervalMs` apart, however many workers share it. */
export const createPacer = (
  intervalMs: number,
  clock: () => number = Date.now,
  wait: (ms: number) => Promise<void> = sleep,
): Pacer => {
  let nextSlot = 0;
  return {
    next: async () => {
      const at = Math.max(clock(), nextSlot);
      nextSlot = at + intervalMs;
      const ms = at - clock();
      if (ms > 0) await wait(ms);
    },
    holdFor: (ms) => {
      nextSlot = Math.max(nextSlot, clock() + ms);
    },
  };
};

/** Fetches with exponential back-off while archive.org is rate limiting or unavailable. */
export const politeGet = async (
  url: string,
  options: {
    readonly get?: (url: string) => Promise<Fetched>;
    readonly wait?: (ms: number) => Promise<void>;
    readonly attempts?: number;
    readonly log?: (line: string) => void;
    readonly onRetry?: (status: number, ms: number) => void;
  } = {},
): Promise<Fetched> => {
  const { get = curlGet, wait = sleep, attempts = 6, log = () => {}, onRetry = () => {} } = options;
  for (let attempt = 0; ; attempt++) {
    const res = await get(url);
    if (!isRetryable(res.status) || attempt + 1 >= attempts) return res;
    const ms = backoffFor(res.status, attempt);
    onRetry(res.status, ms);
    log(`HTTP ${res.status} for ${url}; waiting ${Math.round(ms / 1000)}s (attempt ${attempt + 1})`);
    await wait(ms);
  }
};
