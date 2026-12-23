/**
 * Johto's switch as the ROM page sets it. Johto is a bundled mod on the player's HeartGold (pack-source.ts
 * `ADDON_EXPANSIONS`), so whether it is on is the mods' list (mods-store.ts, Platinum's), and Options › DATA turns it on
 * and off as any mod. The ROM page offers HeartGold for Johto, so adding HeartGold there turns it on.
 *
 * The list alone cannot say what a player chose: an importer update asks for the HeartGold ROM again, and a game opened
 * without it drops Johto from the list. `lantern-nds:johto` (`on` or `off`) keeps the choice for when HeartGold is added
 * again. A player who added HeartGold before the page offered Johto is kept as they had it (`keepJohto`): not switched on
 * unasked, only offered.
 */
import { MODS_KEY, parseMods, storeMods } from './mods-store.ts';

export const JOHTO = 'johto';
export const JOHTO_KEY = 'lantern-nds:johto'; // a new key with the stored names' pre-rename prefix

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // Blocked storage.
  }
}

const listed = (): string[] => parseMods(read(MODS_KEY)).mods;

/** Whether the imported Platinum opens with Johto on. */
export const johtoOn = (): boolean => listed().includes(JOHTO);

/** Keeps the player's choice about Johto (Options › DATA, or the ROM page). */
export function storeJohto(on: boolean): void {
  try {
    localStorage.setItem(JOHTO_KEY, on ? 'on' : 'off');
  } catch (e) {
    console.warn(`Johto's switch is kept for this visit only: ${(e as Error).message}`);
  }
}

/** At the start, with a HeartGold import stored (an outdated one too): a device with no choice kept yet keeps how it has it. */
export function keepJohto(): void {
  if (read(JOHTO_KEY) === null) storeJohto(johtoOn());
}

/** Turns Johto on for the imported Platinum's next start (a save takes an added mod: docs/decisions.md, saves). */
export function turnOnJohto(): void {
  if (!johtoOn()) {
    const err = storeMods([...listed(), JOHTO], null);
    if (err) console.warn(`Johto was not turned on: ${err}`);
  }
  storeJohto(true);
}

/** HeartGold was added: Johto goes on, unless this device had HeartGold with Johto off. Returns whether it is on. */
export function johtoAdded(): boolean {
  if (read(JOHTO_KEY) !== 'off') turnOnJohto();
  return johtoOn();
}
