/**
 * The mods turned on for a game (Options › Data), kept across reloads, so the game opens with them and a save made
 * with a mod loads with it. An app setting of this device (localStorage), not in the save; one list per game
 * (game-scope.ts: the imported game's is `lantern-nds:mods`, the demo's `lantern-nds:mods:demo`).
 */
import { forget, readStored, store } from './device-store.ts';
import { scoped, type GameScope } from './game-scope.ts';

export const MODS_KEY = 'lantern-nds:mods'; // a new key with the stored names' pre-rename prefix

/**
 * While the game opens without a mod that the player did not turn off (its add-on is missing, or it does not load): the
 * whole list with it in its place. Those of it that are not on wait to come back (mods-start.ts). A list from v0.36.1 has only the waiting ones.
 */
export const ASIDE_KEY = 'lantern-nds:mods-aside'; // a new key with the stored names' pre-rename prefix
/** What the waiting mods were last tried with (mods-start.ts `modsToOpen`). */
export const TRIED_KEY = 'lantern-nds:mods-tried'; // a new key with the stored names' pre-rename prefix
/** The mods the player turned off, or left off when asked: never asked about, nor turned on by themselves. */
export const OFF_KEY = 'lantern-nds:mods-off'; // a new key with the stored names' pre-rename prefix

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

const ids = (key: string, scope: GameScope): string[] => parseMods(readStored(scoped(key, scope))).mods;
function keep(key: string, scope: GameScope, list: readonly string[]): void {
  const name = scoped(key, scope);
  if (!list.length) return forget(name);
  const err = store(name, JSON.stringify(list));
  if (err) console.warn(`${name} is not remembered: ${err}`);
}

/** `on` with `more` put in where `order` has them: before the first that comes after them there, else last. */
export function inOrder(on: readonly string[], more: readonly string[], order: readonly string[]): string[] {
  const out = [...on];
  for (const id of more) {
    const at = order.includes(id) ? out.findIndex((o) => order.indexOf(o) > order.indexOf(id)) : -1;
    out.splice(at < 0 ? out.length : at, 0, id);
  }
  return out;
}

/** The mods that are off though the player did not turn them off (`ASIDE_KEY`), the order they have among those that are on, and what they were last tried with. */
export function waitingMods(scope: GameScope): { waiting: string[]; order: string[]; tried: string | null } {
  const order = ids(ASIDE_KEY, scope);
  const on = ids(MODS_KEY, scope);
  return { waiting: order.filter((id) => !on.includes(id)), order, tried: readStored(scoped(TRIED_KEY, scope)) };
}

/**
 * Stores the mods that are on, as the player chose them: one that was on and is not any more is turned off for good, one
 * that waits goes on waiting. Returns the error message when storage refuses (private mode, quota).
 */
export function storeMods(mods: readonly string[], scope: GameScope): string | null {
  const was = ids(MODS_KEY, scope);
  const { waiting, order } = waitingMods(scope);
  const err = store(scoped(MODS_KEY, scope), JSON.stringify(mods));
  if (err) return err;
  const still = waiting.filter((id) => !mods.includes(id));
  keep(ASIDE_KEY, scope, still.length ? inOrder(mods, still, order) : []);
  keepOff(was, scope);
  return null;
}

/** The player leaves these mods off: those of them that are not on are not asked about. */
export function keepOff(left: readonly string[], scope: GameScope): void {
  const on = ids(MODS_KEY, scope);
  keep(OFF_KEY, scope, [...new Set([...ids(OFF_KEY, scope), ...left])].filter((id) => !on.includes(id)));
}
export const turnedOff = (scope: GameScope): string[] => ids(OFF_KEY, scope);

/** Stores what the game opened with, of `all` that should be on: the others wait, tried with `tried`. */
export function storeOpened(on: readonly string[], all: readonly string[], tried: string, scope: GameScope): void {
  const err = store(scoped(MODS_KEY, scope), JSON.stringify(on));
  if (err) console.warn(`the mods that are on are not remembered: ${err}`);
  const waits = all.some((id) => !on.includes(id));
  keep(ASIDE_KEY, scope, waits ? all : []);
  if (waits) store(scoped(TRIED_KEY, scope), tried);
  else forget(scoped(TRIED_KEY, scope));
}

/** A mod that is off, though the player did not turn it off, waits from now on, to be tried at the next start. */
export function setAside(id: string, scope: GameScope): void {
  const { waiting, order } = waitingMods(scope);
  if (waiting.includes(id)) return;
  keep(ASIDE_KEY, scope, [...inOrder(ids(MODS_KEY, scope), waiting, order), id]);
  forget(scoped(TRIED_KEY, scope));
}
