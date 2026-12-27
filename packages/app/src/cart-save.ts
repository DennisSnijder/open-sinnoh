/** A Platinum cartridge save picked at Options › Data › Import save: read into a save of ours, with the summary the player sees first. */
import { newGameRecord, type SaveEnvelope } from '@opensinnoh/contracts';
import type { CartImport } from '@opensinnoh/cart-save';
import { newGameState, type Game } from '@opensinnoh/game';
import { loadChunk } from './chunk.ts';
import type { SheetFacts } from './ui/settings.ts';
import { S } from './strings/index.ts';

/** Whether a picked file is a cartridge's memory and not text: such a dump has 0x00 or 0xff bytes, UTF-8 text neither. */
export const isCartFile = (bytes: Uint8Array): boolean => bytes.some((b) => b === 0 || b === 0xff);

/** Reads the file on the loaded game's records. Throws the player's line for a file that cannot be brought over. */
export async function readCartSave(bytes: Uint8Array, game: Game, seed: number): Promise<{ save: SaveEnvelope; facts: SheetFacts }> {
  const { importCartSave, CartSaveError } = await loadChunk(() => import('@opensinnoh/cart-save'));
  const { registries } = game;
  const base = newGameState(newGameRecord(registries), registries, game.state.packs, seed);
  try {
    const result = importCartSave(bytes, registries, base);
    const save: SaveEnvelope = { format: 'lantern-nds-save', version: 1, savedAt: new Date().toISOString(), state: result.state };
    return { save, facts: cartFacts(result, (species) => registries.species.get(species)!.name) };
  } catch (e) {
    if (e instanceof CartSaveError) throw new Error(S.cartSave.refused[e.code], { cause: e });
    throw e;
  }
}

/** The summary: who, how far, the party, and what stays behind. */
export function cartFacts({ summary: s, dropped }: CartImport, speciesName: (id: CartImport['summary']['party'][number]['species']) => string): SheetFacts {
  const mon = (m: (typeof s.party)[number]) => {
    if (m.isEgg) return S.cartSave.egg;
    const species = speciesName(m.species);
    return S.cartSave.mon(m.nickname === null ? species : `${m.nickname} (${species})`, m.level);
  };
  return {
    rows: [
      [S.cartSave.name, s.name],
      [S.cartSave.badges, String(s.badges)],
      [S.cartSave.playTime, `${s.playTime.hours}:${String(s.playTime.minutes).padStart(2, '0')}`],
      [S.cartSave.party, s.party.length ? s.party.map(mon) : S.cartSave.none],
      [S.cartSave.boxes, S.cartSave.boxed(s.boxed)],
    ],
    listTitle: S.cartSave.notBrought,
    list: dropped.map((d) => S.cartSave.dropped[d.code](d.count)),
  };
}
