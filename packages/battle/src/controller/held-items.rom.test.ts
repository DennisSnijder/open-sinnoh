/**
 * Every item is held, also one without an effect in battle, and what happens to it is the DS's: Thief, Covet, Trick,
 * Switcheroo, Knock Off, Fling, Natural Gift, Embargo, Frisk, Unburden, Pickup, Mail and the Griseous Orb, and what a
 * Pokémon has after the battle (OPENSINNOH_NDS_ROM; decomp BtlCmd_TryStealItem, BtlCmd_TrySwapItems, BtlCmd_TryKnockOff,
 * BattleSystem_FlingItem, BtlIOCmd_UpdatePartyMon).
 */
import { describe, expect, it } from 'vitest';
import type { Pokemon as SimMon } from '@pkmn/sim';
import type { Item, Registries } from '@opensinnoh/contracts';
import { ROM } from '../../../../tests/rom.ts';
import { pages, type Who, type WhoPair } from '../messages.ts';
import { P, romBattle, romMon, romRecords, romWith, tell, type RomBattle, type RomMon } from './rom-battle.ts';

type Options = NonNullable<Parameters<typeof romBattle>[2]>;
const m = (slot = 0) => ({ kind: 'move', slot }) as const;
const foeOf = (b: RomBattle) => b.sim.p2.active[0]!;
const ownOf = (b: RomBattle) => b.sim.p1.active[0]!;
const line = (name: string, vars: string[], who?: Who | WhoPair) => pages(romRecords().text.get(name, vars.map((v) => (v.includes('_') ? (romRecords().reg.items.get(P(v)) ?? romRecords().reg.moves.get(P(v)) ?? romRecords().reg.abilities.get(P(v)))!.name : romRecords().reg.species.get(P(`SPECIES_${v}`))!.name)), who), [])[0]!;

/** `own` (its first moves first) and `foe` for `turns` turns of the first slot; what the last one said. */
function fight(own: RomMon | RomMon[], foe: RomMon | RomMon[], o: Options & { turns?: number; prep?: (b: RomBattle) => void } = {}) {
  const { turns = 1, prep, ...rest } = o;
  const b = romBattle([own].flat(), [foe].flat(), rest);
  const start = tell(b);
  prep?.(b);
  let said = start;
  for (let i = 0; i < turns; i++) said = tell(b, m());
  return { b, said, start };
}
/** Runs from a wild battle: the party as it is afterwards. */
const after = (b: RomBattle) => {
  for (let i = 0; i < 20 && !b.done(); i++) tell(b, { kind: 'run' });
  return b.done()!.party.map((p) => p.heldItem);
};
const SNEASEL = { species: 'SNEASEL' };
/** With no item of its own in the wild. */
const FOE = { species: 'RHYHORN', level: 60 };

describe.skipIf(!ROM)('held items in battle and after it (OPENSINNOH_NDS_ROM)', () => {
  it.each(['THIEF', 'COVET'])('%s takes an item without an effect in battle, for good', (move) => {
    const { b, said } = fight({ ...SNEASEL, moves: [move] }, { ...FOE, item: 'PEARL' }, { wild: true });
    expect(said).toContain(line('PokemonStolePokemonsItem', ['SNEASEL', 'RHYHORN', 'ITEM_PEARL'], 'AllyWild'));
    expect([ownOf(b).item, foeOf(b).item]).toEqual(['pearl', '']);
    expect(after(b)).toEqual([P('ITEM_PEARL')]);
  });

  it.each(['AMULET_COIN', 'EXP_SHARE', 'LUCKY_EGG', 'EVERSTONE', 'SOOTHE_BELL', 'PEARL', 'GRASS_MAIL', 'LEFTOVERS'])('Thief takes nothing for a Pokémon with its own %s, which it keeps', (item) => {
    const { b } = fight({ ...SNEASEL, moves: ['THIEF'], item }, { ...FOE, item: 'ORAN_BERRY' }, { wild: true });
    expect(foeOf(b).item).toBe('oranberry');
    expect(after(b)).toEqual([P(`ITEM_${item}`)]);
  });

  it('Thief takes from the one it knocks out', () => {
    const { b } = fight({ ...SNEASEL, moves: ['THIEF'], level: 100 }, { species: 'SHELLDER', level: 5, item: 'PEARL' }, { wild: true });
    expect(b.party[0]!.heldItem).toBe(P('ITEM_PEARL'));
  });

  it('Sticky Hold keeps its item from a thief that holds one too, and from Mold Breaker not', () => {
    const muk = { species: 'MUK', item: 'NUGGET' };
    const sticky = (b: RomBattle) => void foeOf(b).setAbility('stickyhold');
    const held = fight({ ...SNEASEL, moves: ['THIEF'], item: 'PEARL' }, muk, { wild: true, prep: sticky });
    expect(held.said).toContain(line('PokemonsAbilityMadeMoveIneffective', ['MUK', 'ABILITY_STICKY_HOLD', 'MOVE_THIEF'], 'Wild'));
    expect(foeOf(held.b).item).toBe('nugget');
    const broken = fight({ ...SNEASEL, moves: ['THIEF'], ability: 'MOLD_BREAKER' }, muk, { wild: true, prep: sticky });
    expect(ownOf(broken.b).item).toBe('nugget');
  });

  it.each(['TRICK', 'SWITCHEROO'])('%s swaps items without an effect, and both stay swapped', (move) => {
    const { b, said } = fight({ ...SNEASEL, moves: [move], item: 'EVERSTONE' }, { ...FOE, item: 'NUGGET' }, { wild: true });
    expect(said).toEqual(expect.arrayContaining([line('PokemonObtainedOneItem', ['SNEASEL', 'ITEM_NUGGET'], 'Ally'), line('PokemonObtainedOneItem', ['RHYHORN', 'ITEM_EVERSTONE'], 'Wild')]));
    expect(foeOf(b).item).toBe('everstone');
    expect(after(b)).toEqual([P('ITEM_NUGGET')]);
  });

  it.each<[string, { item?: string }, { item?: string }]>([
    ['Mail', { item: 'GRASS_MAIL' }, { item: 'PEARL' }],
    ['Mail of the target’s', { item: 'PEARL' }, { item: 'STEEL_MAIL' }],
    ['a Griseous Orb', { item: 'GRISEOUS_ORB' }, { item: 'PEARL' }],
    ['a Griseous Orb of the target’s', { item: 'PEARL' }, { item: 'GRISEOUS_ORB' }],
    ['nothing on both sides', {}, {}],
  ])('Trick fails on %s', (_, own, foe) => {
    const { b, said } = fight({ ...SNEASEL, moves: ['TRICK'], ...own }, { ...FOE, ...foe }, { wild: true });
    expect(said).toContain(line('ButItFailed', []));
    expect(after(b)).toEqual([own.item ? P(`ITEM_${own.item}`) : null]);
  });

  it('Thief takes no Mail and no Griseous Orb; Knock Off knocks off the Mail only', () => {
    for (const item of ['GRASS_MAIL', 'GRISEOUS_ORB']) expect(ownOf(fight({ ...SNEASEL, moves: ['THIEF'] }, { ...FOE, item }, { wild: true }).b).item).toBe('');
    const mail = fight({ ...SNEASEL, moves: ['KNOCK_OFF'] }, { ...FOE, item: 'AIR_MAIL' }, { wild: true });
    expect(mail.said).toContain(line('PokemonKnockedOffPokemonsItem', ['SNEASEL', 'RHYHORN', 'ITEM_AIR_MAIL'], 'AllyWild'));
    expect(foeOf(fight({ ...SNEASEL, moves: ['KNOCK_OFF'] }, { ...FOE, item: 'GRISEOUS_ORB' }, { wild: true }).b).item).toBe('griseousorb');
  });

  it('Knock Off takes an item without an effect away until the battle is over', () => {
    const { b, said } = fight({ ...SNEASEL, item: 'LUCKY_EGG' }, { ...FOE, moves: ['KNOCK_OFF'] }, { wild: true });
    expect(said).toContain(line('PokemonKnockedOffPokemonsItem', ['RHYHORN', 'SNEASEL', 'ITEM_LUCKY_EGG'], 'WildAlly'));
    expect(ownOf(b).item).toBe('');
    expect(after(b)).toEqual([P('ITEM_LUCKY_EGG')]);
  });

  it('an item got in the battle and then knocked off is the one it has afterwards', () => {
    const { b } = fight({ species: 'SNORLAX', moves: ['TRICK', 'SPLASH'], item: 'IRON_BALL' }, { ...FOE, item: 'NUGGET', moves: ['SPLASH', 'KNOCK_OFF'] }, { wild: true, turns: 0 });
    for (let i = 0; i < 60 && !ownOf(b).itemKnockedOff; i++) tell(b, m(ownOf(b).item === 'ironball' ? 0 : 1));
    expect(ownOf(b).itemKnockedOff).toBe(true);
    expect(after(b)).toEqual([P('ITEM_NUGGET')]);
  });

  it.each([['NUGGET', 30], ['PEARL', 30], ['EVERSTONE', 30], ['EXP_SHARE', 30], ['IRON_BALL', 130]])('Fling throws a %s with a power of %i, and it is gone', (item, power) => {
    const powers: number[] = [];
    const { b, said } = fight({ ...SNEASEL, moves: ['FLING'], item }, FOE, {
      wild: true,
      prep: ({ sim }) => {
        const run = sim.runEvent.bind(sim);
        sim.runEvent = ((id: string, ...a: unknown[]) => {
          if (id === 'BasePower') powers.push(a[3] as number);
          return (run as (...x: unknown[]) => unknown)(id, ...a);
        }) as never;
      },
    });
    expect(powers).toEqual([power]);
    // Told before the hit.
    expect(said.slice(0, 2)[1]).toBe(line('PokemonFlungItsItem', ['SNEASEL', `ITEM_${item}`], 'Ally'));
    expect(after(b)).toEqual([null]);
  });

  it.each([['a TM', { item: 'TM46' }], ['Mail', { item: 'GRASS_MAIL' }], ['a Griseous Orb', { item: 'GRISEOUS_ORB' }], ['nothing', {}], ['Multitype', { item: 'NUGGET', ability: 'MULTITYPE' }]])('Fling fails with %s', (_, own) => {
    const { b, said } = fight({ ...SNEASEL, moves: ['FLING'], ...own }, FOE, { wild: true });
    expect(said).toContain(line('ButItFailed', []));
    expect(after(b)).toEqual(['item' in own ? P(`ITEM_${own.item}`) : null]);
  });

  it('a berry that Bug Bite eats names what it cures', () => {
    const { b, said } = fight({ species: 'ARIADOS', moves: ['BUG_BITE'] }, { species: 'REGICE', item: 'RAWST_BERRY' }, { prep: (b) => void ownOf(b).setStatus('brn') });
    expect(said).toContain(line('PokemonStoleAndAteItsFoesItem', ['ARIADOS', 'ITEM_RAWST_BERRY'], 'Ally'));
    expect(said).toContain(line('PokemonsItemCuredItsBurn', ['ARIADOS', 'ITEM_RAWST_BERRY'], 'Ally'));
    expect(ownOf(b).status).toBe('');
  });

  it.each([
    ['RAWST_BERRY', 'PokemonsItemCuredItsBurn', false],
    ['PERSIM_BERRY', 'PokemonsItemSnappedItOutOfConfusion', true],
    ['LUM_BERRY', 'PokemonNormalizedItsStatusUsingItsItem', true],
  ])('a flung %s names what it cures, after the throw', (item, name, confused) => {
    const { said } = fight({ species: 'PERSIAN', moves: ['FLING'], item }, { species: 'REGICE' }, { prep: (b) => {
      foeOf(b).setStatus('brn');
      if (confused) foeOf(b).addVolatile('confusion');
    } });
    const thrown = said.indexOf(line('PokemonFlungItsItem', ['PERSIAN', `ITEM_${item}`], 'Ally'));
    expect(thrown).toBeGreaterThan(0);
    expect(said[thrown + 1]).toBe(line(name, ['REGICE', `ITEM_${item}`], 'Foe'));
  });

  it('Embargo stops Fling and Natural Gift, Klutz Natural Gift only', () => {
    const embargoed = (b: RomBattle) => void ownOf(b).addVolatile('embargo');
    const run = (move: string, item: string, o: { ability?: string; prep?: (b: RomBattle) => void }) => fight({ ...SNEASEL, moves: [move], item, ...(o.ability ? { ability: o.ability } : {}) }, FOE, { wild: true, ...(o.prep ? { prep: o.prep } : {}) }).said.includes(line('ButItFailed', []));
    expect([run('FLING', 'NUGGET', { prep: embargoed }), run('NATURAL_GIFT', 'ORAN_BERRY', { prep: embargoed })]).toEqual([true, true]);
    expect([run('FLING', 'NUGGET', { ability: 'KLUTZ' }), run('NATURAL_GIFT', 'ORAN_BERRY', { ability: 'KLUTZ' }), run('NATURAL_GIFT', 'PEARL', {})]).toEqual([false, true, true]);
  });

  it('a flung item does nothing to a target under Embargo but hurt it', () => {
    const burned = (prep?: (b: RomBattle) => void) => foeOf(fight({ ...SNEASEL, moves: ['FLING'], item: 'FLAME_ORB' }, FOE, { wild: true, ...(prep ? { prep } : {}) }).b).status;
    expect([burned(), burned((b) => void foeOf(b).addVolatile('embargo'))]).toEqual(['brn', '']);
  });

  it('Frisk finds an item without an effect; of two foes, the one that holds something', () => {
    const banette = { species: 'BANETTE', ability: 'FRISK' };
    const found = line('PokemonFriskedItsFoeAndFoundOneItem', ['BANETTE', 'ITEM_STARDUST'], 'Ally');
    expect(fight(banette, { ...FOE, item: 'STARDUST' }, { wild: true, turns: 0 }).start).toContain(found);
    for (const foes of [[FOE, { ...FOE, item: 'STARDUST' }], [{ ...FOE, item: 'STARDUST' }, FOE]])
      for (let seed = 1; seed <= 4; seed++) expect(fight([banette, FOE], foes, { double: true, turns: 0, deps: { seed } }).start).toContain(found);
  });

  it('Unburden doubles the Speed of one that threw an item without an effect', () => {
    const { b } = fight({ species: 'DRIFBLIM', ability: 'UNBURDEN', moves: ['FLING'], item: 'NUGGET' }, FOE, { wild: true });
    expect(ownOf(b).getStat('spe')).toBe(ownOf(b).storedStats.spe * 2);
  });

  it('a Sticky Barb comes along with a hit, and not with Knock Off', () => {
    const own = (move: string) => ownOf(fight({ ...SNEASEL, moves: [move] }, { ...FOE, item: 'STICKY_BARB' }, { wild: true }).b).item;
    expect([own('FAINT_ATTACK'), own('KNOCK_OFF')]).toEqual(['stickybarb', '']);
  });

  it('Pickup finds nothing for a Pokémon whose own item was knocked off or has no effect', () => {
    for (const [item, move] of [['PEARL', 'SPLASH'], ['PEARL', 'KNOCK_OFF']] as const) {
      const b = romBattle([{ species: 'MEOWTH', ability: 'PICKUP', level: 90, item, moves: ['SPLASH', 'SLASH'] }], [{ species: 'BIDOOF', level: 5, moves: [move] }], { wild: true });
      tell(b);
      tell(b, m());
      while (!b.done()) tell(b, m(1));
      expect(b.done()!.party[0]!.heldItem).toBe(P('ITEM_PEARL'));
    }
  });

  it('a caught Pokémon keeps what it still holds: not what was stolen, but what was knocked off', () => {
    const caught = (move: string) => {
      const b = romBattle([{ ...SNEASEL, moves: [move] }], [{ species: 'MAGIKARP', level: 60, item: 'PEARL' }], { wild: true, deps: { caught: [P('SPECIES_MAGIKARP')], bag: { balls: [{ item: P('ITEM_MASTER_BALL'), count: 1 }] } } });
      tell(b);
      tell(b, m());
      tell(b, { kind: 'item', item: P('ITEM_MASTER_BALL') });
      for (let i = 0; i < 5 && !b.done(); i++) tell(b, b.view().prompt?.kind === 'nickname' ? { kind: 'nickname', give: false } : undefined);
      return b.done()!.caught!.mon.heldItem;
    };
    expect([caught('THIEF'), caught('KNOCK_OFF')]).toEqual([null, P('ITEM_PEARL')]);
  });

  it('a trainer’s Pokémon takes nothing outside the Battle Frontier, and does there', () => {
    const run = (frontier: boolean, move: string) => {
      const own = { ...SNEASEL, item: 'LEFTOVERS' };
      const theirs = { ...FOE, moves: [move] };
      const { class: id, className } = romRecords().reg.trainers.get(P('TRAINER_ELITE_FOUR_AARON'))!;
      const setup = { trainers: [], frontier: { facility: 'tower' as const, party: [romMon(own)], trainers: [{ id: 1, name: 'Rae', class: id, className, party: [romMon(theirs)] }] } };
      const { b } = fight(own, theirs, frontier ? { setup } : {});
      return [ownOf(b).item, foeOf(b).item];
    };
    for (const move of ['THIEF', 'TRICK']) expect([run(false, move), run(true, move)]).toEqual([['leftovers', ''], ['', 'leftovers']]);
  });

  it('items that mods add are held, stolen, thrown and kept like the game’s own', () => {
    const { reg } = romRecords();
    const pearl = { ...reg.items.get(P('ITEM_PEARL'))!, sourceIndex: undefined };
    const own = (id: string, change: Partial<Item> = {}) => ({ ...pearl, id: `glint:ITEM_${id}`, name: `Glint ${id}`, ...change }) as Item;
    const mod: Registries = romWith({ id: 'glint', registries: { items: [own('GEM', { fling: { effect: 0, power: 90 } }), own('PEARL')] } as never });
    for (const item of ['GEM', 'PEARL']) {
      const { b, said } = fight({ ...SNEASEL, moves: ['THIEF', 'FLING'] }, { ...FOE, item: `glint:ITEM_${item}` }, { wild: true, reg: mod });
      expect(said.some((x) => x.includes(`Glint ${item}`))).toBe(true);
      expect((ownOf(b) as SimMon).getItem().fling).toMatchObject({ basePower: item === 'GEM' ? 90 : 30 });
      expect(after(b)).toEqual([`glint:ITEM_${item}`]);
    }
    expect(fight({ ...SNEASEL, moves: ['THIEF'], item: 'glint:ITEM_GEM' }, { ...FOE, item: 'PEARL' }, { wild: true, reg: mod }).b.sim.p2.active[0]!.item).toBe('pearl');
  });
});
