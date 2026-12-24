/** Obedience of the player's traded Pokémon (OPENSINNOH_NDS_ROM; decomp BattleControllerPlayer_CheckObedience). */
import { describe, expect, it } from 'vitest';
import { ROM } from '../../../../tests/rom.ts';
import { plainText } from '../messages.ts';
import { DISOBEY_STRINGS, obeyLevel } from './obedience.ts';
import { romBattle, romRecords, tell, type RomMon } from './rom-battle.ts';

it('the badges set the level that obeys', () => {
  expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map(obeyLevel)).toEqual([10, 10, 30, 30, 50, 50, 70, 70, 100]);
});

describe.skipIf(!ROM)('obedience (OPENSINNOH_NDS_ROM)', () => {
  /** What the player's Snorlax did when told to use its first move, for each of `seeds` battles. */
  const turns = (mon: Partial<RomMon>, badges: number, seeds: number) => {
    const { text } = romRecords();
    return Array.from({ length: seeds }, (_, seed) => {
      const b = romBattle([{ species: 'SNORLAX', moves: ['SWORDS_DANCE', 'AERIAL_ACE', 'DIG'], otId: 99, ...mon }], [{ species: 'SHUCKLE' }], { deps: { badges, seed } });
      tell(b);
      const said = tell(b, { kind: 'move', slot: 0 });
      const did = DISOBEY_STRINGS.find((s) => said.includes(plainText(text.get(s, [b.view().battlers[0]!.name])))) ?? 'obeys';
      const me = b.sim.p1.active[0]!;
      return { did, said, status: me.status, hurt: me.hp < me.maxhp, spent: me.moveSlots.map((m) => m.maxpp - m.pp), boost: me.boosts.atk, foeHurt: b.sim.p2.active[0]!.hp < b.sim.p2.active[0]!.maxhp };
    });
  };

  it('above the level: it does what it likes, each in its own way', () => {
    const all = turns({}, 0, 80);
    expect(new Set(all.map((t) => t.did))).toEqual(new Set([...DISOBEY_STRINGS.filter((s) => s !== 'PokemonIgnoredOrdersWhileAsleep'), 'obeys']));
    for (const t of all) {
      const own = t.did === 'obeys' ? 1 : 0;
      expect([t.spent[0], t.boost]).toEqual([own, 2 * own]);
      // Another of its moves, at its own target, for that move's PP (Dig goes on to its second turn, with no command).
      expect(t.spent[1]! + t.spent[2]!).toBe(t.did === 'PokemonIgnoredOrders' ? 1 : 0);
      expect(t.foeHurt).toBe(t.did === 'PokemonIgnoredOrders');
      expect(t.status).toBe(t.did === 'PokemonBeganToNap' ? 'slp' : '');
      if (t.hurt) expect(t.did).toBe('PokemonWontObey');
    }
    expect(all.some((t) => t.hurt)).toBe(true);
    expect(all.some((t) => t.spent[2])).toBe(true);
  });

  it.each([
    ['its own trainer', { otId: 1 }, 0],
    ['at the level the badges allow', {}, 4],
    ['with every badge', { level: 100 }, 8],
  ])('obeys: %s', (_, mon, badges) => {
    for (const t of turns(mon, badges, 12)) expect(t.did).toBe('obeys');
  });

  it('asleep, it ignores Sleep Talk; burned, it never naps', () => {
    const asleep = turns({ moves: ['SLEEP_TALK', 'TACKLE'], status: 'sleep' }, 0, 20).map((t) => t.did);
    expect(new Set(asleep)).toEqual(new Set(['obeys', 'PokemonIgnoredOrdersWhileAsleep']));
    expect(turns({ status: 'burn' }, 0, 40).map((t) => t.did)).not.toContain('PokemonBeganToNap');
  });
});
