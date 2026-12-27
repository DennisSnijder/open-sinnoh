/** The PC's move and swap (decomp box_app_manager.c) on the fixture pack. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readPackFolder, type Id } from '@opensinnoh/core';
import { setupPokemon, type GameState } from '@opensinnoh/contracts';
import { loadGamePacks, newGameState } from '@opensinnoh/game';
import { moveMon } from './index.ts';

const root = join(import.meta.dirname, '../../../packs/fixture');
const { registries, loaded } = loadGamePacks([readPackFolder((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined), 'packs/fixture')]);
const record = [...registries.newGame.values()][0]!;
const NAMES = ['MOSSLET', 'EMBERKIT', 'DRIPLING'];
/** A party of three (named in order) and box 1 with an Egg, a fainted and a healthy Pokémon. */
function fresh(): GameState {
  const s = newGameState(record, registries, loaded.order, 1);
  const make = (name: string) => setupPokemon(s, registries, 0, `fixture:SPECIES_${name}` as Id, 5);
  s.party = NAMES.map(make);
  s.boxes[0]!.slots[0] = { ...make('SKYLET'), isEgg: true };
  s.boxes[0]!.slots[1] = { ...make('SKYLET'), hp: 0 };
  s.boxes[0]!.slots[2] = make('SKYLET');
  return s;
}
const names = (s: GameState) => s.party.map((m) => m.species.split('SPECIES_')[1]);
const party = (slot: number) => ({ area: 'party' as const, slot });
const box = (slot: number) => ({ area: 'box' as const, box: 0, slot });

describe('moving Pokémon in the PC', () => {
  it('the last usable Pokémon is not swapped for an Egg, whichever of the two is moved', () => {
    for (const [from, to] of [[party(0), box(0)], [box(0), party(0)]] as const) {
      const s = fresh();
      s.party[1]!.hp = 0;
      s.party[2]!.isEgg = true;
      expect(moveMon(s, registries, from, to)).toBe('last-mon');
      expect([names(s), s.boxes[0]!.slots[0]!.isEgg]).toEqual([NAMES, true]);
      // With another that can battle it goes.
      s.party[1]!.hp = 1;
      expect(moveMon(s, registries, from, to)).toBeNull();
      expect(s.party[0]!.isEgg).toBe(true);
    }
  });

  it('the last usable Pokémon swaps with a Pokémon, and is not put away', () => {
    const s = fresh();
    s.party.length = 1;
    expect(moveMon(s, registries, party(0), box(5))).toBe('last-mon');
    expect(moveMon(s, registries, party(0), box(2))).toBeNull();
    expect(names(s)).toEqual(['SKYLET']);
  });

  it('put down past the end of the party it becomes the last, and the others keep their order (Party_AddPokemon)', () => {
    const s = fresh();
    expect(moveMon(s, registries, party(0), party(4))).toBeNull();
    expect(names(s)).toEqual(['EMBERKIT', 'DRIPLING', 'MOSSLET']);
    moveMon(s, registries, party(0), party(2));
    expect(names(s)).toEqual(['MOSSLET', 'DRIPLING', 'EMBERKIT']);
  });
});
