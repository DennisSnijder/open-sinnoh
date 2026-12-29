/** What the player reads when a save file cannot be used (Options › Data › Import save) or a save cannot be written. */
import { NewerSaveError, NotASaveError, PackMismatchError, SaveError, SaveStorageFullError, type UsedPokemon } from '@opensinnoh/game';
import { S } from './strings/index.ts';

/** The pack of the player's HeartGold ROM (importer `HGSS_PACK`). */
const HEARTGOLD = 'hgss';
const idOf = (pack: string) => pack.slice(0, pack.lastIndexOf('@'));

/** Where a save uses a mod, in the player's words (`PackMismatchError.uses`: `state.player.zone (x:ZONE)`); others as they are. A Pokémon by its name and place. */
export function whereUsed(uses: readonly string[], pokemon: readonly UsedPokemon[] = []): string {
  const mons = pokemon.map((p) => S.saveErrors.pokemonIn(p.name, typeof p.in === 'string' ? p.in : p.in.name));
  const words = uses.flatMap((u) =>
    /^state\.(player|objects|follower)\b/.test(u) ? S.saveErrors.usePlace
    : /^state\.(party|boxes|daycare)\b/.test(u) ? (mons.length ? mons : S.saveErrors.usePokemon)
    : /^state\.(bag|registeredItem)\b/.test(u) ? S.saveErrors.useItem
    : u,
  );
  return [...new Set(words)].join(', ');
}

/** The message for a save the browser did not write (`IndexedDbSaveStore.put` leaves the one before it in its slot). */
export function saveWriteMessage(e: Error): string {
  return e instanceof SaveStorageFullError ? S.storage.saveFull : S.storage.saveFailed(e.message);
}

/**
 * The message for the player's own stored save that does not load: that it is as it was, and what to do. Errors that are
 * not about the save are rethrown.
 */
export function savedGameMessage(e: unknown, known?: ReadonlyMap<string, string>): string {
  // HeartGold's ROM is the one add-on, and Johto what opens it.
  if (e instanceof PackMismatchError) return e.closed ? S.johtoSave.saved(e.closed.place) : saveImportMessage(e, known);
  if (e instanceof NewerSaveError) return S.saveErrors.savedNewer;
  if (e instanceof SaveError) return S.saveErrors.savedUnreadable;
  throw e;
}

/**
 * The message for an error `game.load` or `saveFromJson` threw for a save file. Errors that are not about the file are
 * rethrown. A mod is named as `known` names it, else as the save does, else by its id (an older save's).
 */
export function saveImportMessage(e: unknown, known: ReadonlyMap<string, string> = new Map()): string {
  if (e instanceof NotASaveError) return S.saveErrors.notASave;
  if (e instanceof NewerSaveError) return S.saveErrors.newer;
  if (e instanceof PackMismatchError && e.closed) return S.johtoSave.file(e.closed.place);
  if (e instanceof PackMismatchError) {
    const extraIds = new Set(e.extra.map(idOf));
    const neededIds = new Set(e.needed.map(idOf));
    const otherVersion = e.needed.filter((p) => extraIds.has(idOf(p)));
    const missing = e.needed.filter((p) => !extraIds.has(idOf(p)));
    const without = e.extra.filter((p) => !neededIds.has(idOf(p)));
    const name = (id: string) => (id === HEARTGOLD ? 'HeartGold' : (known.get(id) ?? e.names[id] ?? id));
    const list = (packs: readonly string[]) => S.mods.list(packs.map((p) => (idOf(p) === HEARTGOLD ? 'HeartGold' : `${name(idOf(p))} ${p.slice(p.lastIndexOf('@') + 1)}`)));
    const parts = [S.saveErrors.otherPacks];
    // HeartGold is a ROM to add, and what plays on it (Johto) comes on with it.
    const rom = missing.some((p) => idOf(p) === HEARTGOLD);
    if (e.uses.length) parts.push((rom ? S.saveErrors.inUseRom : S.saveErrors.inUse)(list(missing), whereUsed(e.uses, e.pokemon)));
    else if (missing.length) parts.push(rom ? S.saveErrors.needsRom(list(missing)) : S.saveErrors.needs(list(missing), missing.length > 1));
    if (otherVersion.length) parts.push(S.saveErrors.otherVersion(S.mods.list(otherVersion.map((p) => name(idOf(p)))), list(otherVersion)));
    if (without.length) parts.push(S.saveErrors.without(list(without), without.length > 1));
    return parts.join(' ');
  }
  if (e instanceof SaveError) return S.saveErrors.damaged(e.message.replace(/^invalid save: /, ''));
  throw e;
}
