/**
 * What a start does about an import that this version cannot play as it is.
 *
 * Steps bring it to this version when there are some (import-upgrades.ts): by itself, at every start until it is through,
 * as one that is cut off leaves the old import whole. After `UPGRADE_TRIES` that never came to an end it is left alone.
 *
 * Else the game converts again from the kept ROM (kept-rom.ts): at a start whose import is outdated, damaged or gone, by
 * itself once per version. A try that was cut off (a phone short of memory ends the tab) may be cut off again, so the
 * next start waits for the player's button and nothing loops. main.ts runs it, in the ROM page's session.
 */
import { forget, readStored, store } from './device-store.ts';
import { kindOf, outdated, VERSIONS } from './import-kind.ts';
import { IMPORTER_VERSION } from './importer.ts';
import { upgradePath, type Upgrade } from './import-upgrades.ts';
import type { KeptRom } from './kept-rom.ts';
import type { ImportMeta } from './store.ts';

/** localStorage: the importer version whose conversion this device started by itself, until a start finds the game whole. */
const TRIED_KEY = 'opensinnoh:converting';

/** localStorage: how many upgrades this device started that have not ended. */
const UPGRADING_KEY = 'opensinnoh:upgrading';
const UPGRADE_TRIES = 3;

/**
 * The outdated imports that steps bring to this version, and those steps; `kept` serves the steps that read the ROM. Not one
 * whose place a newer import has taken (its removal was refused).
 */
export function upgradable(imports: readonly ImportMeta[], kept: KeptRom | null, steps?: readonly Upgrade[]): { meta: ImportMeta; path: Upgrade[] }[] {
  const playable = new Set(imports.filter((m) => !outdated(m)).map(kindOf));
  return imports.flatMap((meta) => {
    if (playable.has(kindOf(meta))) return [];
    const path = upgradePath(meta.importerVersion, VERSIONS[kindOf(meta)], steps);
    return path && (meta.romSha1 === kept?.sha1 || !path.some((s) => s.rom)) ? [{ meta, path }] : [];
  });
}

/** Counts an upgrade that starts now. False when too many were cut off: the page dies of it on this device. */
export function takeUpgrade(): boolean {
  const cutOff = Number(readStored(UPGRADING_KEY));
  if (cutOff >= UPGRADE_TRIES) return false;
  store(UPGRADING_KEY, String(cutOff + 1));
  return true;
}

/** The upgrade came to an end, whichever. */
export const upgradeEnded = (): void => forget(UPGRADING_KEY);

/** The ROM a start without a playable game converts: the kept one, unless the stored imports are of another game or language. */
export function romToConvert(imports: readonly ImportMeta[], kept: KeptRom | null): KeptRom | null {
  const games = imports.filter((m) => !m.addon);
  return kept && (!games.length || games.some((m) => kindOf(m) === 'platinum' && m.romSha1 === kept.sha1)) ? kept : null;
}

/** Takes this version's one try. False when it was taken before, or cannot be remembered (blocked storage). */
export const takeTry = (): boolean => readStored(TRIED_KEY) !== IMPORTER_VERSION && store(TRIED_KEY, IMPORTER_VERSION) === null;

/** The try was not used up: the game is whole, or the conversion never began (no room). */
export function giveTryBack(): void {
  forget(TRIED_KEY);
  forget(UPGRADING_KEY);
}
