/**
 * When the game converts again from the kept ROM (kept-rom.ts): at a start whose import is outdated, damaged or gone, by
 * itself once per version. A try that was cut off (a phone short of memory ends the tab) may be cut off again, so the
 * next start waits for the player's button and nothing loops. main.ts runs it, in the ROM page's session.
 */
import { readStored, store } from './device-store.ts';
import { kindOf } from './import-kind.ts';
import { IMPORTER_VERSION } from './importer.ts';
import type { KeptRom } from './kept-rom.ts';
import type { ImportMeta } from './store.ts';

/** localStorage: the importer version whose conversion this device started by itself, until a start finds the game whole. */
const TRIED_KEY = 'opensinnoh:converting';

/** The ROM a start without a playable game converts: the kept one, unless the stored imports are of another game or language. */
export function romToConvert(imports: readonly ImportMeta[], kept: KeptRom | null): KeptRom | null {
  const games = imports.filter((m) => !m.addon);
  return kept && (!games.length || games.some((m) => kindOf(m) === 'platinum' && m.romSha1 === kept.sha1)) ? kept : null;
}

/** Takes this version's one try. False when it was taken before, or cannot be remembered (blocked storage). */
export const takeTry = (): boolean => readStored(TRIED_KEY) !== IMPORTER_VERSION && store(TRIED_KEY, IMPORTER_VERSION) === null;

/** The try was not used up: the game is whole, or the conversion never began (no room). */
export function giveTryBack(): void {
  if (readStored(TRIED_KEY) !== null) localStorage.removeItem(TRIED_KEY);
}
