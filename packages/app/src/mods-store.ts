/**
 * The mods turned on for a game (Options › Data), kept across reloads, so the game opens with them and a save made
 * with a mod loads with it. An app setting of this device (localStorage), not in the save; one list per game
 * (game-scope.ts: the imported game's is `lantern-nds:mods`, the demo's `lantern-nds:mods:demo`).
 */
import { readStored, store } from './device-store.ts';
import { scoped, type GameScope } from './game-scope.ts';

export const MODS_KEY = 'lantern-nds:mods'; // a new key with the stored names' pre-rename prefix

/** The mods the game was opened without for want of their add-on, which come back on with it (`backWithAddon`). */
export const ASIDE_KEY = 'lantern-nds:mods-aside'; // a new key with the stored names' pre-rename prefix

const PACK_ID = /^[a-z][a-z0-9-]*$/;

/** Parses the stored list strictly: a JSON array of distinct pack ids. `problem` says why it was rejected (none are on then). */
export function parseMods(raw: string | null): { mods: string[]; problem: string | null } {
  if (raw === null) return { mods: [], problem: null };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (e) {
    return { mods: [], problem: `not JSON (${(e as Error).message})` };
  }
  if (!Array.isArray(value)) return { mods: [], problem: 'not a list' };
  const bad = value.find((v) => typeof v !== 'string' || !PACK_ID.test(v));
  if (bad !== undefined) return { mods: [], problem: `${JSON.stringify(bad)} is not a pack id` };
  if (new Set(value).size !== value.length) return { mods: [], problem: 'a mod is listed twice' };
  return { mods: value as string[], problem: null };
}

/** The stored list of this game's mods (unparsed), or null. */
export function storedMods(scope: GameScope): string | null {
  return readStored(scoped(MODS_KEY, scope));
}

/**
 * The stored mods that `available` (the mods for this base) has, in the stored order. A list that does not parse,
 * or a mod no longer offered (removed from the build, a dev server's that is not running), is dropped with a warning.
 */
export function rememberedMods(available: readonly string[], raw: string | null): string[] {
  const { mods, problem } = parseMods(raw);
  if (problem) console.warn(`${MODS_KEY}: ignored (${problem})`);
  const missing = mods.filter((id) => !available.includes(id));
  if (missing.length) console.warn(`${MODS_KEY}: ${missing.join(', ')} not available, left off`);
  return mods.filter((id) => available.includes(id));
}

/** Stores the mods that are on; returns the error message when storage refuses (private mode, quota). */
export function storeMods(mods: readonly string[], scope: GameScope): string | null {
  return store(scoped(MODS_KEY, scope), JSON.stringify(mods));
}

/** Keeps the mods the game leaves off for want of an add-on: an update asks for that ROM again, and its mods come back with it. */
export function setAside(ids: readonly string[], scope: GameScope): void {
  const err = store(scoped(ASIDE_KEY, scope), JSON.stringify([...new Set([...parseMods(readStored(scoped(ASIDE_KEY, scope))).mods, ...ids])]));
  if (err) console.warn(`the mods left off are not remembered: ${err}`);
}

/** The mods set aside whose add-ons are here again, among `offered`. They are set aside no longer, nor is a mod no longer offered. */
export function backWithAddon(offered: readonly { id: string; needs: readonly unknown[] }[], scope: GameScope): string[] {
  const raw = readStored(scoped(ASIDE_KEY, scope));
  if (raw === null) return [];
  const aside = offered.filter((m) => parseMods(raw).mods.includes(m.id));
  store(scoped(ASIDE_KEY, scope), JSON.stringify(aside.filter((m) => m.needs.length).map((m) => m.id)));
  return aside.filter((m) => !m.needs.length).map((m) => m.id);
}
