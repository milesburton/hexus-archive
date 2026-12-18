import path from 'node:path';

export type Config = {
  readonly port: number;
  readonly dbPath: string;
  readonly trustProxy: string;
  readonly production: boolean;
};

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => ({
  port: Number(env.PORT ?? 3000),
  dbPath: env.DB_PATH ?? path.resolve('data', 'forum.db'),
  trustProxy: env.TRUST_PROXY ?? 'loopback',
  production: env.NODE_ENV === 'production',
});
