/**
 * Future Sight and Doom Desire land at the turn's end (OPENSINNOH_NDS_ROM; decomp subscript_future_sight_damage). A miss in
 * a turn where nobody could move ended the game (found by random presses, tests/random-battle.ts), and after a move it was
 * told as that move's.
 */
import { describe, expect, it } from 'vitest';
import { ROM } from '../../../../tests/rom.ts';
import { pages } from '../messages.ts';
import { P, romBattle, romRecords, tell } from './rom-battle.ts';

describe.skipIf(!ROM)('a delayed attack that misses', () => {
  it.each(['FUTURE_SIGHT', 'DOOM_DESIRE'])('%s: "But it failed!", whether or not a move was used in that turn', (move) => {
    const failed = pages(romRecords().text.get('ButItFailed', []), [])[0]!;
    for (const frozen of [true, false]) {
      const b = romBattle([{ species: 'JIRACHI', moves: [move, 'SPLASH'] }], [{ species: 'SHUCKLE' }]);
      tell(b);
      tell(b, { kind: 'move', slot: 0 });
      tell(b, { kind: 'move', slot: 1 });
      if (frozen) for (const side of b.sim.sides) side.active[0]!.setStatus('frz');
      b.sim.randomChance = () => false;
      const said = tell(b, { kind: 'move', slot: 1 });
      const name = romRecords().reg.moves.get(P(`MOVE_${move}`))!.name;
      const landing = said.findIndex((m) => m.includes(name));
      expect(landing, said.join(' / ')).toBeGreaterThan(0);
      expect(said[landing + 1]).toBe(failed);
    }
  }, 60_000);
});
