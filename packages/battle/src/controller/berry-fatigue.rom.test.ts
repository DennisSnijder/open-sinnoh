/**
 * Outrage ends in the turn its user eats a berry (OPENSINNOH_NDS_ROM): the confusion is the fatigue's. It was taken for a
 * disliked berry's, and with a berry that confuses nobody the game stopped (found by random presses, tests/random-battle.ts).
 */
import { describe, expect, it } from 'vitest';
import { ROM } from '../../../../tests/rom.ts';
import { pages } from '../messages.ts';
import { P, romBattle, romRecords, tell } from './rom-battle.ts';

describe.skipIf(!ROM)('confused by fatigue after a berry', () => {
  it('only "became confused due to fatigue"', () => {
    const { reg, text } = romRecords();
    const name = reg.species.get(P('SPECIES_SNORLAX'))!.name;
    const b = romBattle([{ species: 'SNORLAX', moves: ['OUTRAGE'], item: 'SALAC_BERRY', ability: 'THICK_FAT' }], [{ species: 'STEELIX', level: 40, moves: ['TACKLE'] }]);
    tell(b);
    const me = b.sim.p1.active[0]!;
    // The seed's Outrage lasts two turns: in the second, a hit brings it to a quarter.
    const said = tell(b, { kind: 'move', slot: 0 }, () => {
      if (b.sim.turn === 2 && me.item) me.hp = Math.floor(me.maxhp / 4) + 1;
    });
    expect(me.item).toBe('');
    expect(said).toEqual(expect.arrayContaining(pages(text.get('PokemonBecameConfusedDueToFatigue', [name], 'Ally'), [])));
  }, 60_000);
});
