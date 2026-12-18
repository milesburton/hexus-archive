import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import type { Snapshot } from './cdx.ts';

export const archiveDir = (env: NodeJS.ProcessEnv = process.env): string =>
  path.resolve(env.ARCHIVE_DIR ?? path.join('data', 'archive'));

export type Paths = {
  readonly root: string;
  readonly cdx: string;
  readonly raw: string;
  readonly snapshots: string;
  readonly manifest: string;
};

export const paths = (root: string): Paths => ({
  root,
  cdx: path.join(root, 'cdx'),
  raw: path.join(root, 'raw'),
  snapshots: path.join(root, 'snapshots.jsonl'),
  manifest: path.join(root, 'fetched.jsonl'),
});

export const ensureDirs = (p: Paths): void => {
  for (const dir of [p.root, p.cdx, p.raw]) mkdirSync(dir, { recursive: true });
};

export type Keyed = Snapshot & { readonly key: string };
export type ManifestEntry = Keyed & {
  readonly file: string | null;
  readonly status: number;
  readonly at: string;
};

export const readJsonl = <T>(file: string): readonly T[] =>
  existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as T)
    : [];

export const appendJsonl = (file: string, value: unknown): Promise<void> =>
  appendFile(file, `${JSON.stringify(value)}\n`);
