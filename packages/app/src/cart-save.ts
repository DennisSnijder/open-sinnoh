/** A Platinum cartridge save at Options › Data: one the player picked, read into a save of ours, and theirs written as one; with what they see on a sheet first. */
import { newGameRecord, PLATINUM_BADGES, type GameState, type SaveEnvelope } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import type { CartExport, CartImport, CartUpdate, CartUpdateRefusal } from '@opensinnoh/cart-save';
import { checkSave, newGameState, SaveError, saveFromJson, type Game } from '@opensinnoh/game';
import { loadChunk } from './chunk.ts';
import type { SheetFacts } from './ui/settings.ts';
import { S } from './strings/index.ts';

const cartSave = () => loadChunk(() => import('@opensinnoh/cart-save'));
const envelope = (state: GameState): SaveEnvelope => ({ format: 'lantern-nds-save', version: 1, savedAt: new Date().toISOString(), state });

/** Whether a picked file is a cartridge's memory and not text: such a dump has 0x00 or 0xff bytes, UTF-8 text neither. */
export const isCartFile = (bytes: Uint8Array): boolean => bytes.some((b) => b === 0 || b === 0xff);

interface Reviewed {
  save: SaveEnvelope;
  facts: SheetFacts;
}
export interface PickedCart extends Reviewed {
  /** The same file taken into the player's save, or why it cannot be; null when there is no save it could be of. */
  update: Reviewed | Exclude<CartUpdateRefusal, 'other'> | null;
}

/** Reads the file on the loaded game's records, and into `mine`, the save here, when it is that one's. Throws the player's line for a file that cannot be brought over. */
export async function readCartSave(bytes: Uint8Array, game: Game, seed: number, mine: string | undefined): Promise<PickedCart> {
  const { importCartSave, updateFromCart, CartSaveError } = await cartSave();
  const { registries } = game;
  const base = newGameState(newGameRecord(registries), registries, game.state.packs, seed);
  const speciesName = (species: Id) => registries.species.get(species)!.name;
  try {
    const result = importCartSave(bytes, registries, base);
    const now = mine === undefined ? null : stateIn(mine, game);
    const update = now && updateFromCart(now, result.state, registries, base);
    return {
      save: envelope(result.state),
      facts: cartFacts(result, speciesName),
      update: update === null || update === 'other' ? null : typeof update === 'string' ? update : { save: envelope(update.state), facts: cartFacts(result, speciesName, update) },
    };
  } catch (e) {
    if (e instanceof CartSaveError) throw new Error(S.cartSave.refused[e.code], { cause: e });
    throw e;
  }
}

/** The state of a save here, null for one that does not load whole with the mods that are on. */
function stateIn(json: string, game: Game): GameState | null {
  try {
    const { env, change } = checkSave(saveFromJson(json), game.registries, game.loadOrder, game.labels);
    return change.dropped ? null : env.state;
  } catch (e) {
    if (e instanceof SaveError) return null;
    throw e;
  }
}

/** `json`, a save here, as a cartridge file, with what does not go along. Throws `SaveError` for one that does not load, else the player's line. */
export async function writeCart(json: string, game: Game): Promise<{ file: Uint8Array<ArrayBuffer>; facts: SheetFacts }> {
  const { exportCartSave, CartExportError } = await cartSave();
  const { state } = checkSave(saveFromJson(json), game.registries, game.loadOrder, game.labels).env;
  try {
    const out = exportCartSave(state, game.registries);
    return { file: new Uint8Array(out.file), facts: exportFacts(state, out, game.registries.zones.get(out.zone)!.name) };
  } catch (e) {
    if (e instanceof CartExportError) throw new Error(S.cartExport.refused[e.code], { cause: e });
    throw e;
  }
}

const time = ({ hours, minutes }: GameState['playTime']) => `${hours}:${String(minutes).padStart(2, '0')}`;

/** What a file has of the save: how far it is, where it goes on, and what stays here. */
export const exportFacts = (state: Pick<GameState, 'names' | 'badges' | 'playTime'>, { left }: Pick<CartExport, 'left'>, zone: string): SheetFacts => ({
  rows: [
    [S.cartSave.name, state.names.player],
    [S.cartSave.badges, String(state.badges.filter((b) => PLATINUM_BADGES.includes(b)).length)],
    [S.cartSave.playTime, time(state.playTime)],
    [S.cartExport.goesOn, zone],
  ],
  lists: [{ title: S.cartExport.stays, items: left.map((l) => S.cartExport.left[l.code](l.count)) }],
});

/** The summary: who, how far, the party, and what stays behind; with `update`, what the save here keeps too. */
export function cartFacts({ summary: s, dropped }: CartImport, speciesName: (id: Id) => string, update?: Pick<CartUpdate, 'kept' | 'noRoom'>): SheetFacts {
  const mon = (m: (typeof s.party)[number]) => {
    if (m.isEgg) return S.cartSave.egg;
    const species = speciesName(m.species);
    return S.cartSave.mon(m.nickname === null ? species : `${m.nickname} (${species})`, m.level);
  };
  const kept = update?.kept.map((l) => S.cartExport.left[l.code](l.count)) ?? [];
  return {
    rows: [
      [S.cartSave.name, s.name],
      [S.cartSave.badges, String(s.badges)],
      [S.cartSave.playTime, time(s.playTime)],
      [S.cartSave.party, s.party.length ? s.party.map(mon) : S.cartSave.none],
      [S.cartSave.boxes, S.cartSave.boxed(s.boxed)],
    ],
    lists: [
      ...(kept.length ? [{ title: S.cartUpdate.kept, items: kept }] : []),
      { title: S.cartSave.notBrought, items: [...dropped.map((d) => S.cartSave.dropped[d.code](d.count)), ...(update?.noRoom ? [S.cartUpdate.noRoom(update.noRoom)] : [])] },
    ],
  };
}
