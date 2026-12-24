/** What a double shows of a move with several targets (OPENSINNOH_NDS_ROM). */
import { describe, expect, it } from 'vitest';
import { ROM } from '../../../../tests/rom.ts';
import { romBattle, romRecords, tell, P, type RomMon } from './rom-battle.ts';

describe.skipIf(!ROM)("a double's playback (OPENSINNOH_NDS_ROM)", () => {
  /** A turn: battler 0's first move, its ally's Splash. How the turn went, with `*` where an animation started. */
  const turn = (own: RomMon[], foe: RomMon[]) => {
    const b = romBattle(own, foe, { double: true });
    tell(b);
    tell(b, { kind: 'move', slot: 0 });
    let playing = false;
    const said: string[] = [];
    let last = '';
    tell(b, { kind: 'move', slot: 0 }, () => {
      const view = b.view();
      if (view.anim && !playing) said.push('*');
      playing = !!view.anim;
      if (view.message?.done && view.message.text !== last) said.push((last = view.message.text));
    });
    return { b, said };
  };

  it('Earthquake plays its animation at the target it hits, after the ones it does not affect', () => {
    const { text, reg } = romRecords();
    const { said } = turn([{ species: 'GARCHOMP', moves: ['EARTHQUAKE'], level: 100 }, { species: 'PIDGEOT' }], [{ species: 'STARLY' }, { species: 'SHUCKLE' }]);
    const name = (s: string) => reg.species.get(P(`SPECIES_${s}`))!.name;
    expect(said.slice(1, 4)).toEqual([text.get('ItDoesntAffectPokemon', [name('PIDGEOT')], 'Ally'), text.get('ItDoesntAffectPokemon', [name('STARLY')], 'Foe'), '*']);
  });

  it('Earthquake with nobody to hit plays none', () => {
    const { said } = turn([{ species: 'GARCHOMP', moves: ['EARTHQUAKE'], level: 100 }, { species: 'PIDGEOT' }], [{ species: 'STARLY' }, { species: 'PIDGEY' }]);
    // Then the ally's Splash.
    expect(said.slice(0, 6).indexOf('*')).toBe(5);
  });

  it.each(['AROMATHERAPY', 'HEAL_BELL'])("%s clears the ally's status too", (move) => {
    const { b } = turn([{ species: 'BLISSEY', moves: [move], status: 'poison' }, { species: 'PIDGEOT', status: 'burn' }], [{ species: 'STARLY' }, { species: 'SHUCKLE' }]);
    expect(b.view().battlers.map((x) => x.status)).toEqual(['none', 'none', 'none', 'none']);
  });
});
