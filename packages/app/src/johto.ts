/**
 * Johto's switch as the ROM page sets it. Johto is a bundled mod on the player's HeartGold (pack-source.ts
 * `ADDON_EXPANSIONS`), so whether it is on is the mods' list (mods-store.ts, Platinum's), and Options › Data turns it on
 * and off as any mod. The ROM page offers HeartGold for Johto, so adding HeartGold there turns it on.
 *
 * The list alone cannot say what a player chose: an importer update asks for the HeartGold ROM again, and a game opened
 * without it drops Johto from the list. `lantern-nds:johto` (`on` or `off`) keeps the choice for when HeartGold is added
 * again. A player who added HeartGold before the page offered Johto is kept as they had it (`keepJohto`): not switched on
 * unasked, only offered. The key is there on every device that had HeartGold, so it also tells that it is missing (`heartGoldGone`).
 */
import { forget, readStored, store } from './device-store.ts';
import { inOrder, keepOff, MODS_KEY, parseMods, setAside, storeMods, turnedOff, waitingMods } from './mods-store.ts';

export const JOHTO = 'johto';
export const JOHTO_KEY = 'lantern-nds:johto'; // a new key with the stored names' pre-rename prefix

const listed = (): string[] => parseMods(readStored(MODS_KEY)).mods;

/** Whether the imported Platinum opens with Johto on. */
export const johtoOn = (): boolean => listed().includes(JOHTO);

/** Keeps the player's choice about Johto (Options › Data, or the ROM page). */
export function storeJohto(on: boolean): void {
  const err = store(JOHTO_KEY, on ? 'on' : 'off');
  if (err) console.warn(`Johto's switch is kept for this visit only: ${err}`);
}

/** At the start, with a HeartGold import stored (an outdated one too): a device with no choice kept yet keeps how it has it. */
export function keepJohto(): void {
  if (readStored(JOHTO_KEY) === null) storeJohto(johtoOn());
}

/** Turns Johto on for the imported Platinum's next start (a save takes an added mod: docs/decisions.md, saves). */
export function turnOnJohto(): void {
  if (!johtoOn()) {
    const err = storeMods(inOrder(listed(), [JOHTO], waitingMods(null).order), null);
    if (err) console.warn(`Johto was not turned on: ${err}`);
  }
  storeJohto(true);
}

/** HeartGold was added: Johto goes on, unless this device had HeartGold with Johto off. Returns whether it is on. */
export function johtoAdded(): boolean {
  if (readStored(JOHTO_KEY) !== 'off') turnOnJohto();
  return johtoOn();
}

/**
 * Before Platinum opens: Johto chosen but not on was left off by the game, so it waits (mods-start.ts). v0.36.0 left it off
 * beside Aurora Isle, and older versions with their HeartGold import, without keeping that they did. Not when the player
 * turned it off, which "Start without mods" (nothing on at all) of those versions did without changing the switch. Then CONTINUE does not ask about it either.
 */
export function settleJohto(heartGold: boolean): void {
  if (johtoOn()) return;
  const chosen = readStored(JOHTO_KEY);
  const startedWithout = heartGold && !listed().length && !waitingMods(null).waiting.includes(JOHTO);
  if (chosen === 'on' && !turnedOff(null).includes(JOHTO) && !startedWithout) return setAside(JOHTO, null);
  if (chosen === 'on') storeJohto(false);
  if (chosen !== null) keepOff([JOHTO], null);
}

/** The player goes on without HeartGold: they removed it, or asked not to be told again. Until it is added again. */
const WITHOUT_KEY = 'lantern-nds:without-heartgold'; // a new key with the stored names' pre-rename prefix
export function goWithoutHeartGold(): void {
  const err = store(WITHOUT_KEY, '1');
  if (err) console.warn(`that HeartGold is not wanted is kept for this visit only: ${err}`);
}

/** Whether this device had HeartGold and lacks it now (`here`: it is stored) though the player did not remove it: an update asks for it again. */
export function heartGoldGone(here: boolean): boolean {
  if (here && readStored(WITHOUT_KEY) !== null) forget(WITHOUT_KEY);
  return !here && readStored(JOHTO_KEY) !== null && readStored(WITHOUT_KEY) === null;
}
