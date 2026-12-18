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
export const curlGet = (url: string, timeoutSeconds = 90): Promise<Fetched> => {
  const out = path.join(tmpdir(), `hexus-${randomToken(8)}.bin`);
  return new Promise<Fetched>((resolve) => {
    execFile(
      'curl',
      ['-sS', '-L', '--max-time', String(timeoutSeconds), '-o', out, '-w', '%{http_code}', '--', url],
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

/** Fetches with exponential back-off while archive.org is rate limiting or unavailable. */
export const politeGet = async (
  url: string,
  options: {
    readonly get?: (url: string) => Promise<Fetched>;
    readonly wait?: (ms: number) => Promise<void>;
    readonly attempts?: number;
    readonly log?: (line: string) => void;
  } = {},
): Promise<Fetched> => {
  const { get = curlGet, wait = sleep, attempts = 6, log = () => {} } = options;
  for (let attempt = 0; ; attempt++) {
    const res = await get(url);
    if (!isRetryable(res.status) || attempt + 1 >= attempts) return res;
    const ms = backoffMs(attempt);
    log(`HTTP ${res.status} for ${url}; waiting ${Math.round(ms / 1000)}s (attempt ${attempt + 1})`);
    await wait(ms);
  }
};
