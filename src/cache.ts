/** Remembers the last value and recomputes it only when the key changes. */
export const cachedBy = <T>(key: () => string, compute: () => T): (() => T) => {
  let last: { readonly key: string; readonly value: T } | undefined;
  return () => {
    const k = key();
    if (last?.key !== k) last = { key: k, value: compute() };
    return last.value;
  };
};
