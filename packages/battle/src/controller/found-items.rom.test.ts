/** After a won battle (OPENSINNOH_NDS_ROM; decomp subscript_battle_won): Natural Cure, Pickup and Honey Gather, Pay Day. */
import { describe, expect, it } from 'vitest';
import { ROM } from '../../../../tests/rom.ts';
import { plainText } from '../messages.ts';
import { foundItem } from './found-items.ts';
import { P, romBattle, romRecords, tell } from './rom-battle.ts';

/** Draws the numbers in turn; one too many throws. */
const draws = (...n: number[]) => () => {
  if (!n.length) throw new Error('one draw too many');
  return n.shift()!;
};

describe('Pickup and Honey Gather', () => {
  it.each([
    [1, 0, 'POTION'], [1, 97, 'ULTRA_BALL'], [1, 98, 'NUGGET'], [1, 99, 'HYPER_POTION'],
    [10, 30, 'ANTIDOTE'], [11, 0, 'ANTIDOTE'], [100, 0, 'REVIVE'], [100, 97, 'MAX_ELIXIR'], [100, 98, 'TM26'], [100, 99, 'LEFTOVERS'],
  ])('Pickup at level %i, roll %i: %s', (level, roll, item) => expect(foundItem('ABILITY_PICKUP', level, draws(10, roll))).toBe(`ITEM_${item}`));

  it('nothing nine times in ten; Honey at 5% more per ten levels; no draw for another ability', () => {
    expect(foundItem('ABILITY_PICKUP', 5, draws(11))).toBeNull();
    expect([[10, 4], [10, 5], [11, 9], [100, 49], [100, 50]].map(([level, roll]) => foundItem('ABILITY_HONEY_GATHER', level!, draws(roll!)))).toEqual(['ITEM_HONEY', null, 'ITEM_HONEY', 'ITEM_HONEY', null]);
    expect(foundItem('ABILITY_BLAZE', 5, draws())).toBeNull();
  });
});

describe.skipIf(!ROM)('after a won battle (OPENSINNOH_NDS_ROM)', () => {
  const finish = (b: ReturnType<typeof romBattle>) => {
    tell(b);
    return tell(b, { kind: 'move', slot: 0 });
  };

  it('every item Pickup can find exists', () => {
    const { reg } = romRecords();
    for (let level = 1; level <= 100; level += 10) for (let roll = 0; roll < 100; roll++) expect(reg.items.has(P(foundItem('ABILITY_PICKUP', level, draws(0, roll))!))).toBe(true);
  });

  it("the party's empty-handed Pickup and Honey Gather Pokémon hold what they found", () => {
    const found = new Set<string | null>();
    for (let seed = 0; seed < 40 && found.size < 3; seed++) {
      const b = romBattle([{ species: 'STARAPTOR', moves: ['AERIAL_ACE'], level: 80, ability: 'PICKUP' }, { species: 'COMBEE', level: 100, ability: 'HONEY_GATHER' }, { species: 'MEOWTH', ability: 'PICKUP', item: 'ORAN_BERRY' }], [{ species: 'BIDOOF', level: 2 }], { wild: true, deps: { seed } });
      finish(b);
      const items = b.done()!.party.map((m) => m.heldItem);
      expect(items[2]).toBe(P('ITEM_ORAN_BERRY'));
      expect([null, P('ITEM_HONEY')]).toContain(items[1]);
      for (const i of items.slice(0, 2)) found.add(i);
    }
    expect(found.size).toBe(3);
  });

  it.each([[undefined, 200], ['AMULET_COIN', 400]])("Pay Day's coins with %s: 5 per level each time", (item, coins) => {
    const { text } = romRecords();
    const b = romBattle([{ species: 'MEOWTH', moves: ['PAY_DAY'], level: 40, ...(item ? { item } : {}) }], [{ species: 'BIDOOF', level: 2 }], { wild: true });
    expect(finish(b).at(-1)).toBe(plainText(text.get('PlayerPickedUpMoney', ['Lucas', String(coins)])));
    expect(b.done()!.money).toBe(coins);
  });

  it('Natural Cure heals the Pokémon still out', () => {
    for (const [ability, status] of [['NATURAL_CURE', 'none'], ['SERENE_GRACE', 'burn']] as const) {
      const b = romBattle([{ species: 'BLISSEY', moves: ['FLAMETHROWER'], status: 'burn', ability }], [{ species: 'BIDOOF', level: 2 }], { wild: true });
      finish(b);
      expect(b.done()!.party[0]!.status, ability).toBe(status);
    }
  });
});
