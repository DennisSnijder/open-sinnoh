/**
 * The saves' names in the browser, and whether there is one: for the ROM page, which greets a player whose game is no longer
 * stored (an update, DELETE GAME, a browser that cleared it) and loads no engine to look.
 */
import { readStored } from './device-store.ts';

export const SAVES_DB = 'lantern-nds-saves'; // pre-rename name, kept: players' stored data uses it
export const SUSPEND_SLOT = 'suspend';
/** localStorage, with the slot after it: the place of a page that went away while it showed (suspend.ts `leave`), until the next start. */
export const LEFT_KEY = 'opensinnoh:suspend-left:';

/** Whether this browser keeps a save of the imported Platinum, or the place it was left at. (Another game's slots have a colon: game-scope.ts.) */
export async function hasSavedGame(): Promise<boolean> {
  if (readStored(LEFT_KEY + SUSPEND_SLOT) !== null) return true;
  const db = await new Promise<IDBDatabase | null>((resolve, reject) => {
    const req = indexedDB.open(SAVES_DB);
    // No such database yet: it is not made here.
    req.onupgradeneeded = () => req.transaction!.abort();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => (req.error?.name === 'AbortError' ? resolve(null) : reject(req.error!));
  });
  if (!db) return false;
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const req = db.transaction('saves').objectStore('saves').getAllKeys();
      req.onsuccess = () => resolve(req.result.some((slot) => !String(slot).includes(':')));
      req.onerror = () => reject(req.error!);
    });
  } finally {
    db.close();
  }
}
