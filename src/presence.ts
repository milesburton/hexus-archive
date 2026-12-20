import { createHash } from 'node:crypto';

export type Presence = {
  /** Notes a guest as seen now. The address is hashed and kept only in memory. */
  readonly seen: (address: string, t: number) => void;
  /** Guests seen within the last `window` seconds. */
  readonly guests: (t: number, window: number) => number;
};

const MAX_TRACKED = 10_000;

export const createPresence = (): Presence => {
  const lastSeen = new Map<string, number>();
  const key = (address: string) => createHash('sha256').update(address).digest('base64url').slice(0, 16);
  const prune = (cutoff: number) => {
    for (const [k, t] of lastSeen) if (t < cutoff) lastSeen.delete(k);
  };
  return {
    seen: (address, t) => {
      const k = key(address);
      lastSeen.delete(k);
      lastSeen.set(k, t);
      if (lastSeen.size > MAX_TRACKED) {
        const oldest = lastSeen.keys().next().value;
        if (oldest !== undefined) lastSeen.delete(oldest);
      }
    },
    guests: (t, window) => {
      prune(t - window);
      return lastSeen.size;
    },
  };
};
