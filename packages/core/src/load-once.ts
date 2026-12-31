/** Moves `key` to the most-recently-used end of `map` when present. */
export function touch<K, V>(map: Map<K, V>, key: K): void {
  if (!map.has(key)) return;
  const value = map.get(key)!;
  map.delete(key);
  map.set(key, value);
}

/** What `load` gives for `key`, loaded once and kept in `cache`; a load that failed is not kept, so the next one who needs it tries again. */
export function loadOnce<K, T>(cache: Map<K, Promise<T>>, key: K, load: () => Promise<T>): Promise<T> {
  let p = cache.get(key);
  if (!p) {
    cache.set(key, (p = load()));
    p.catch(() => {
      if (cache.get(key) === p) cache.delete(key);
    });
  }
  return p;
}
