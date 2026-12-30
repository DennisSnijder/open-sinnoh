/**
 * The mods of the game being opened or played, for what must work when that game does not: the crash screen and a failed
 * start name those that are on and offer to start without them, and error reports leave out every mod that does not come
 * with OpenSinnoh (telemetry/scrub.ts).
 */
import type { GameScope } from './game-scope.ts';
import { reopen } from './leave-guard.ts';
import { parseMods, storedMods, storeMods } from './mods-store.ts';
import { S } from './strings/index.ts';

export interface KnownMod {
  id: string;
  name: string;
  /** It comes with OpenSinnoh. */
  bundled: boolean;
  on: boolean;
}

/** `scope`: whose remembered list turns them off; undefined where none is kept (dev packs, named in the URL). */
let known: { mods: readonly KnownMod[]; scope: GameScope | undefined } = { mods: [], scope: undefined };

export function setKnownMods(mods: readonly KnownMod[], scope: GameScope | undefined): void {
  known = { mods, scope };
}

/** Before the packs are read only the remembered ids are known. */
export function expectMods(scope: GameScope): void {
  setKnownMods(parseMods(storedMods(scope)).mods.map((id) => ({ id, name: id, bundled: false, on: true })), scope);
}

let saved: () => readonly string[] = () => [];
/** The ids of mods the running game's save still holds, on this device or not. */
export function setSavedMods(source: () => readonly string[]): void {
  saved = source;
}

export const modsOn = (): KnownMod[] => known.mods.filter((m) => m.on);
/** The mods a report must not name. */
export const foreignMods = (): KnownMod[] => [
  ...known.mods.filter((m) => !m.bundled),
  ...saved().filter((id) => !known.mods.some((m) => m.id === id)).map((id) => ({ id, name: id, bundled: false, on: false })),
];

/** The mod that is on whose thing `error` (or one it wraps) names, as every id in a message is written (`<mod>:NAME`), or null. */
export function blamedMod(error: unknown): KnownMod | null {
  for (let e = error; e instanceof Error; e = e.cause) {
    const { message } = e;
    const mod = modsOn().find((m) => new RegExp(`(?<![\\w-])${m.id}:`).test(message));
    if (mod) return mod;
  }
  return null;
}

/** What the player reads of the mods beside `error`: those that are on, and the one it names. '' with none on. */
export function modsLine(error: unknown): string {
  const on = modsOn();
  return on.length ? S.crash.modsOn(S.mods.list(on.map((m) => m.name)), on.length > 1, blamedMod(error)?.name ?? null) : '';
}

/** Turns every mod off and opens the game again; the save is not touched. Null when no mod is on, or none is remembered. */
export function startWithoutMods(): (() => void) | null {
  const { scope } = known;
  if (scope === undefined || !modsOn().length) return null;
  return () => {
    const err = storeMods([], scope);
    if (err) throw new Error(`the mods are still on: ${err}`);
    reopen();
  };
}
