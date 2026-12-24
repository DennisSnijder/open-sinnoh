/** Friendship in battle (OPENSINNOH_NDS_ROM; decomp BattleScript_UpdateFriendship, battle_main.c's Leader check). */
import { describe, expect, it } from 'vitest';
import { ROM } from '../../../../tests/rom.ts';
import { P, romBattle, romRecords, tell } from './rom-battle.ts';

describe.skipIf(!ROM)('friendship in battle (OPENSINNOH_NDS_ROM)', () => {
  it.each([
    ['a level 50 foe', 50, 1],
    ['a level 49 foe', 49, 1],
    ['a foe 30 levels above', 80, 10],
  ])('fainting to %s', (_, level, lost) => {
    const b = romBattle([{ species: 'BIDOOF', hp: 1 }, { species: 'BIDOOF' }], [{ species: 'SHUCKLE', level, moves: ['SWIFT'] }], { wild: true });
    for (const m of b.party) m.friendship = 200;
    tell(b);
    tell(b, { kind: 'move', slot: 0 });
    expect(b.party.map((m) => m.friendship)).toEqual([200 - lost, 200]);
  });

  it('meeting a Leader, an Elite Four member or the Champion brings the whole party closer', () => {
    const { reg } = romRecords();
    for (const id of ['TRAINER_LEADER_ROARK', 'TRAINER_ELITE_FOUR_AARON', 'TRAINER_CHAMPION_CYNTHIA', 'TRAINER_TWINS_LIV_AND_LIZ']) {
      const trainer = reg.trainers.get(P(id));
      if (!trainer) throw new Error(id);
      const b = romBattle([{ species: 'BIDOOF' }, { species: 'SHUCKLE' }], [{ species: 'STARLY' }], { trainer: { class: trainer.class } });
      const base = ['BIDOOF', 'SHUCKLE'].map((s) => reg.species.get(P(`SPECIES_${s}`))!.baseFriendship);
      expect(b.party.map((m, i) => m.friendship - base[i]!), id).toEqual(id.includes('TWINS') ? [0, 0] : [3, 3]);
    }
  });
});
