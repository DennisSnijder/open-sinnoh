/**
 * The import this device's game opened with was checked record by record. That takes a third of the start on a phone, and
 * neither the import nor the check changes until one of them is replaced: the same build does not check it again. Mods and
 * add-ons are checked at every start. Whatever stops the game takes the stamp away, so the next start checks everything
 * and says what is wrong.
 */
import { readStored, store } from './device-store.ts';

const KEY = 'opensinnoh:import-checked';

/** What was checked (`key`, the import's) and what checked it: `chunk`, the URL of the built file that has the checks in it or names those that have, by their content. Null under the dev server, whose files have no such names. */
const stamp = (key: string, chunk: string): string | null => {
  const file = /[^/]+-[\w-]{8}\.js$/.exec(chunk)?.[0];
  return file ? `${key} ${file}` : null;
};

export function wasChecked(key: string, chunk: string): boolean {
  const s = stamp(key, chunk);
  return s !== null && readStored(KEY) === s;
}

/** The game opened with every record of the import checked. */
export function rememberChecked(key: string, chunk: string): void {
  const s = stamp(key, chunk);
  if (s !== null) store(KEY, s);
}

export function forgetChecked(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Blocked storage has no stamp either.
  }
}
