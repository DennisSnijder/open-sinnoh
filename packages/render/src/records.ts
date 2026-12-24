import type { Id } from '@opensinnoh/core';

/** The record with this id; a missing one is a broken scene, and throws. */
export function need<T>(map: ReadonlyMap<Id, T>, id: Id, what: string): T {
  const v = map.get(id);
  if (!v) throw new Error(`render: missing ${what} ${id}`);
  return v;
}
