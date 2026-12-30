/**
 * The saves' names in the browser, what tells two apart, and whether there is one: for the ROM page too, which greets a
 * player whose game is no longer stored (an update, DELETE GAME, a browser that cleared it) and loads no engine to look.
 */
import { readStored } from './device-store.ts';

export const SAVES_DB = 'lantern-nds-saves'; // pre-rename name, kept: players' stored data uses it
export const SAVE_SLOT = 'main';
export const SUSPEND_SLOT = 'suspend';
/** localStorage, with the slot after it: the place of a page that went away while it showed (suspend.ts `leave`), until the next start. */
export const LEFT_KEY = 'opensinnoh:suspend-left:';

/** What tells two saves apart, whatever their schema version, and the packs in it; null when unreadable. */
export function readSave(json: string): { ticks: number; /** The player's name, when it has one. */ player: string; seed: unknown; trainer: unknown; savedAt: number; /** `id@version`. */ packs: string[]; /** Its mods' names by id, those it knows. */ names: Map<string, string> } | null {
  try {
    const { state, savedAt } = JSON.parse(json) as { state?: { tick?: unknown; names?: { player?: unknown }; seed?: unknown; trainerId?: unknown; packs?: { id: string; version: string; name?: string }[] }; savedAt?: unknown };
    if (typeof state?.tick !== 'number') return null;
    const packs = Array.isArray(state.packs) ? state.packs : [];
    return { ticks: state.tick, player: typeof state.names?.player === 'string' ? state.names.player : '', seed: state.seed, trainer: state.trainerId, savedAt: typeof savedAt === 'string' ? Date.parse(savedAt) : NaN, packs: packs.map((p) => `${p.id}@${p.version}`), names: new Map(packs.flatMap((p) => (typeof p.name === 'string' ? [[p.id, p.name]] : []))) };
  } catch {
    return null;
  }
}

/**
 * Whether two saves are of different adventures: each new game draws its seed, which never changes, and its trainer ID
 * (the oldest saves have neither). False when either is unreadable.
 */
export function otherAdventure(a: string, b: string): boolean {
  const x = readSave(a);
  const y = readSave(b);
  if (!x || !y) return false;
  const differ = (p: unknown, q: unknown) => p !== undefined && q !== undefined && p !== q;
  return differ(x.seed, y.seed) || differ(x.trainer, y.trainer);
}

/**
 * Whether the player's place (`point`) is what to go on from rather than `save`. In one adventure: with more play, or
 * written later (an older file imported and played on; the save it does not go on from is kept, save-copy.ts). Between two
 * (a new game not saved yet, over an older save) ticks say nothing: the one written last, and the point when that cannot
 * be told, since the save stays in its slot either way. An unreadable one loses (its load would report the problem).
 */
export function pointWins(point: string, save: string): boolean {
  const p = readSave(point);
  const s = readSave(save);
  if (!p || !s) return p !== null;
  return otherAdventure(point, save) ? !(s.savedAt > p.savedAt) : p.ticks > s.ticks || p.savedAt > s.savedAt;
}

/** The place stored in the suspend slot `slot`, or the one a page left in localStorage that could not go in there yet, when that is newer. */
export async function readPoint(store: { get(slot: string): Promise<string | undefined> }, slot: string): Promise<string | undefined> {
  const [left, there] = [readStored(LEFT_KEY + slot), await store.get(slot)];
  return left !== null && (there === undefined || pointWins(left, there)) ? left : there;
}

/** The place in localStorage is in its slot now, or not wanted any more. */
export function forgetLeft(slot: string): void {
  // A storage that refuses has nothing left in it.
  if (readStored(LEFT_KEY + slot) !== null) localStorage.removeItem(LEFT_KEY + slot);
}

/** Every stored save by its slot, or only the slots (`values` off: no save is read); empty when this browser has no such database yet (it is not made here). */
async function readSaves(values: boolean): Promise<Map<string, string>> {
  const db = await new Promise<IDBDatabase | null>((resolve, reject) => {
    const req = indexedDB.open(SAVES_DB);
    req.onupgradeneeded = () => req.transaction!.abort();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => (req.error?.name === 'AbortError' ? resolve(null) : reject(req.error!));
  });
  if (!db) return new Map();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('saves');
      const [slots, saves] = [tx.objectStore('saves').getAllKeys(), values ? tx.objectStore('saves').getAll() : null];
      tx.oncomplete = () => resolve(new Map(slots.result.map((slot, i) => [String(slot), (saves?.result[i] as string | undefined) ?? ''])));
      tx.onabort = () => reject(tx.error ?? new Error('the saves could not be read'));
    });
  } finally {
    db.close();
  }
}

/** The imported Platinum's slots: another game's have a colon (game-scope.ts). */
const platinums = (slots: Iterable<string>): string[] => [...slots].filter((slot) => !slot.includes(':'));

/** Whether this browser keeps a save of the imported Platinum, or the place it was left at. */
export async function hasSavedGame(): Promise<boolean> {
  return readStored(LEFT_KEY + SUSPEND_SLOT) !== null || platinums((await readSaves(false)).keys()).length > 0;
}

/** What the imported Platinum's CONTINUE would go on from, else the first of its earlier saves (save-copy.ts): for the ROM page, where no game can export it. */
export async function savedGame(): Promise<string | null> {
  const saves = await readSaves(true);
  const [point, save] = [await readPoint({ get: async (slot) => saves.get(slot) }, SUSPEND_SLOT), saves.get(SAVE_SLOT)];
  if (point !== undefined && (save === undefined || pointWins(point, save))) return point;
  return save ?? saves.get(platinums(saves.keys())[0] ?? '') ?? null;
}

/** Gives a save to the player as a file, ours or a cartridge's (bytes). `scope`: the game it is of (game-scope.ts), none for the imported Platinum. */
export function downloadSave(save: string | Uint8Array<ArrayBuffer>, scope: string | null): void {
  const text = typeof save === 'string';
  const url = URL.createObjectURL(new Blob([save], { type: text ? 'application/json' : 'application/octet-stream' }));
  Object.assign(document.createElement('a'), { href: url, download: `opensinnoh-${scope === null ? '' : `${scope}-`}save-${new Date().toISOString().slice(0, 10)}.${text ? 'json' : 'sav'}` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
