/** What a trainer's items do and say (OPENSINNOH_NDS_ROM; decomp BattleControllerPlayer_ItemCommand and the subscript_use_* scripts). */
import { describe, expect, it } from 'vitest';
import type { Pokemon as SimPokemon } from '@pkmn/sim';
import { ROM } from '../../../../tests/rom.ts';
import { pages } from '../messages.ts';
import { line as lineOf, nameOf, P, romBattle, romRecords, tell } from './rom-battle.ts';

/** SNORLAX (Splash) against a trainer's STARLY with `item`: the line after "used one", STARLY after the turn. */
function used(item: string, before: (mon: SimPokemon) => void = () => {}) {
  const { reg, text } = romRecords();
  const name = reg.items.get(P(`ITEM_${item}`))!.name;
  const b = romBattle([{ species: 'SNORLAX' }], [{ species: 'STARLY' }], { trainer: { items: [P(`ITEM_${item}`)] } });
  tell(b);
  const mon = b.sim.p2.active[0]!;
  before(mon);
  const said = tell(b, { kind: 'move', slot: 0 });
  const at = said.findIndex((m) => m.includes(name));
  const foe = b.view().battlers[1]!;
  return { b, mon, foe, line: said[at + 1], told: (key: string, ...more: string[]) => pages(text.get(key, [foe.name, name, ...more], 'Foe'), [])[0], text };
}

describe.skipIf(!ROM)("a trainer's items", () => {
  it.each([
    ['X_ATTACK', 'atk'],
    ['X_DEFENSE', 'def'],
    ['X_SPEED', 'spe'],
    ['X_SPECIAL', 'spa'],
    ['X_SP_DEF', 'spd'],
    ['X_ACCURACY', 'accuracy'],
  ] as const)('%s raises the stat by one, and says so at the maximum too', (item, stat) => {
    const one = used(item);
    expect([one.mon.boosts[stat], one.line]).toEqual([1, one.told('TheItemRaisedPokemonsStat', one.text.stat(stat))]);
    const most = used(item, (mon) => (mon.boosts[stat] = 6));
    expect([most.mon.boosts[stat], most.line]).toEqual([6, most.told('TheItemRaisedPokemonsStat', most.text.stat(stat))]);
  });

  it('Guard Spec. puts up Mist for five turns, told once', () => {
    const { mon, line, text } = used('GUARD_SPEC');
    expect([mon.side.sideConditions['mist']?.duration, line]).toEqual([4, pages(text.get('TheFoesTeamBecameShroudedInMist'), [])[0]]);
  });

  it.each([
    ['PARLYZ_HEAL', 'par', 'PokemonsItemCuredItsParalysis'],
    ['ICE_HEAL', 'frz', 'PokemonsItemDefrostedIt'],
    ['BURN_HEAL', 'brn', 'PokemonsItemCuredItsBurn'],
    ['ANTIDOTE', 'psn', 'PokemonsItemCuredItsPoison'],
    ['AWAKENING', 'slp', 'PokemonsItemWokeItUp'],
    ['FULL_HEAL', 'slp', 'PokemonsItemWokeItUp'],
  ])('%s against %s tells what it cured', (item, status, key) => {
    const { mon, foe, line, told } = used(item, (m) => (m.status = status as never));
    expect([mon.status, foe.status, line]).toEqual(['', 'none', told(key)]);
  });

  it('a Yellow Flute ends confusion', () => {
    const { mon, line, told } = used('YELLOW_FLUTE', (m) => void m.addVolatile('confusion'));
    expect([!!mon.volatiles['confusion'], line]).toEqual([false, told('PokemonsItemSnappedItOutOfConfusion')]);
  });

  it('a Full Restore below a quarter of the HP cures everything and fills the bar', () => {
    const { mon } = used('FULL_RESTORE', (m) => {
      m.status = 'brn' as never;
      m.addVolatile('confusion');
      m.hp = 5;
    });
    expect([mon.hp, mon.status, !!mon.volatiles['confusion']]).toEqual([mon.maxhp, '', false]);
  });
});

describe.skipIf(!ROM)("a trainer's item among switches (decomp CalcTurnOrder)", () => {
  /** A double: battler 1 and 3 do `foes`, the player switches battler 0 or not: what is told, by who switches or uses an item. */
  function order(foes: [object, object], own: 'switch' | 'move', speeds: [number, number, number, number]) {
    const potion = lineOf('TrUsedOneItem', undefined, [undefined, undefined, romRecords().reg.items.get(P('ITEM_POTION'))!.name]);
    const [sent, foeSent] = [lineOf('GoPokemon', undefined, [nameOf('BIDOOF')]), lineOf('TrSentOutPokemon', undefined, [undefined, undefined, nameOf('KRICKETOT')])];
    const foe = (species: string) => ({ species, moves: ['SPLASH'] });
    const b = romBattle([{ species: 'SNORLAX' }, { species: 'CHANSEY' }, { species: 'BIDOOF' }], [foe('STARLY'), foe('SHINX'), foe('KRICKETOT')], { double: true });
    tell(b);
    b.sim.getAllActive().forEach((p) => (p.storedStats.spe = speeds[p.side.n + 2 * p.position]!));
    b.sim.p2.active.forEach((p) => (p!.hp = 1));
    (b as unknown as { aiActions(): unknown[] }).aiActions = () => [null, foes[0], null, foes[1]];
    b.choose(own === 'switch' ? { kind: 'switch', slot: 2 } : { kind: 'move', slot: 0 });
    tell(b);
    const said = tell(b, { kind: 'move', slot: 0 });
    return said.flatMap((m) => (potion.test(m) ? ['item'] : sent.test(m) ? ['own'] : foeSent.test(m) ? ['foe'] : []));
  }
  const item = { kind: 'item', item: 17, category: 1, condition: 0 };
  const change = { kind: 'switch', slot: 2 };
  const rest = { kind: 'move', slot: 0 };

  it('comes after the switches of the battlers before it, by number', () => {
    expect(order([item, rest], 'switch', [100, 90, 80, 70])).toEqual(['own', 'item']);
    expect(order([item, change], 'move', [100, 90, 80, 70])).toEqual(['item', 'foe']);
    expect(order([change, item], 'move', [100, 90, 80, 70])).toEqual(['foe', 'item']);
    expect(order([item, change], 'switch', [100, 90, 80, 70])).toEqual(['own', 'item', 'foe']);
  });

  it('two switches go by speed, the item staying where its battler comes', () => {
    expect(order([item, change], 'switch', [50, 90, 80, 100])).toEqual(['foe', 'item', 'own']);
  });
});
