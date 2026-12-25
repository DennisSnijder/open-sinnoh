/**
 * Teleport, Roar and Whirlwind on the real ROM's records (OPENSINNOH_NDS_ROM; decomp subscript_teleport,
 * subscript_force_target_to_switch_or_flee): they end a single wild battle at once as if the player had run.
 */
import { describe, expect, it } from 'vitest';
import type { Pokemon as SimPokemon } from '@pkmn/sim';
import type { BattleKind } from '@opensinnoh/contracts';
import { ROM } from '../../../../tests/rom.ts';
import { pages } from '../messages.ts';
import { P, romBattle, romMon, romRecords, tell, type RomBattle, type RomMon } from './rom-battle.ts';

const MOVE = { kind: 'move', slot: 0 } as const;
const IVS = { hp: 10, attack: 11, defense: 12, speed: 31, spAttack: 14, spDefense: 15 };
type Options = Parameters<typeof romBattle>[2] & { before?: (me: SimPokemon, foe: SimPokemon) => void };

/** One turn of `own` against `foe`: how it ended (null: it goes on) and what was told. */
function turn(own: RomMon, foe: RomMon, { before, ...o }: Options = {}): { b: RomBattle; outcome: string | null; said: string[] } {
  const b = romBattle([own, { species: 'BIDOOF' }], [foe], { wild: true, ...o });
  tell(b);
  before?.(b.sim.p1.active[0]!, b.sim.p2.active[0]!);
  const said = tell(b, MOVE);
  return { b, outcome: b.done()?.outcome ?? null, said };
}
const line = (name: string, species: string, who: 'Ally' | 'Wild' | 'Foe', ...more: string[]) => pages(romRecords().text.get(name, [romRecords().reg.species.get(P(`SPECIES_${species}`))!.name, ...more], who), [])[0]!;
const failed = () => pages(romRecords().text.get('ButItFailed'), [])[0]!;

const fish: RomMon = { species: 'MAGIKARP' };
const abra: RomMon = { species: 'ABRA', moves: ['TELEPORT'] };
const lion: RomMon = { species: 'LUXRAY', moves: ['ROAR'] };
const bird: RomMon = { species: 'STARAPTOR', moves: ['WHIRLWIND'] };

describe.skipIf(!ROM)('moves that end a wild battle', () => {
  it.each(['wild', 'static', 'legendary'] as BattleKind[])("Teleport ends a %s battle, the player's and the foe's, before the turn's end effects", (kind) => {
    const mine = turn({ ...abra, status: 'poison' }, fish, { setup: { kind } });
    expect([mine.outcome, mine.said.at(-1)]).toEqual(['fled', line('PokemonFledFromBattle', 'ABRA', 'Ally')]);
    const { party } = mine.b.done()!;
    expect([party[0]!.hp, party[0]!.status]).toEqual([party[0]!.stats.hp, 'poison']);
    const theirs = turn(fish, abra, { setup: { kind } });
    expect([theirs.outcome, theirs.said.at(-1)]).toEqual(['fled', line('PokemonFledFromBattle', 'ABRA', 'Wild')]);
  });

  it.each([
    ['Shadow Tag', { ...abra }, (_: SimPokemon, foe: SimPokemon) => void foe.setAbility('shadowtag')],
    ['Arena Trap', { ...abra }, (_: SimPokemon, foe: SimPokemon) => void foe.setAbility('arenatrap')],
    ['Magnet Pull on Steel', { ...abra, species: 'MAGNEMITE' }, (_: SimPokemon, foe: SimPokemon) => void foe.setAbility('magnetpull')],
    ['Mean Look', { ...abra }, (me: SimPokemon, foe: SimPokemon) => void me.addVolatile('trapped', foe)],
    ['Wrap', { ...abra }, (me: SimPokemon, foe: SimPokemon) => void me.addVolatile('partiallytrapped', foe)],
    ['Ingrain', { ...abra }, (me: SimPokemon) => void me.addVolatile('ingrain')],
    ['a Shed Shell, no help', { ...abra, item: 'SHED_SHELL' }, (me: SimPokemon, foe: SimPokemon) => void me.addVolatile('trapped', foe)],
  ] as [string, RomMon, (me: SimPokemon, foe: SimPokemon) => void][])('Teleport fails under %s', (_, own, before) => {
    const { outcome, said } = turn(own, { species: 'SNORLAX' }, { before });
    expect(outcome).toBeNull();
    expect(said).toContain(failed());
  });

  it.each([
    ['a Smoke Ball', { ...abra, item: 'SMOKE_BALL' }],
    ['Run Away', { ...abra, ability: 'RUN_AWAY' }],
  ])('%s teleports out of a trap', (_, own) => {
    expect(turn(own, fish, { before: (me, foe) => void me.addVolatile('trapped', foe) }).outcome).toBe('fled');
  });

  it('Teleport fails against a trainer', () => {
    const { outcome, said } = turn(abra, fish, { wild: false });
    expect(outcome).toBeNull();
    expect(said).toContain(failed());
  });

  it.each([['Roar', lion], ['Whirlwind', bird]] as const)('%s ends the battle both ways round, trapped or not, with no line of its own', (_, driver) => {
    const before = (me: SimPokemon, foe: SimPokemon) => {
      me.addVolatile('trapped', foe);
      foe.addVolatile('trapped', me);
    };
    for (const [own, foe] of [[driver, fish], [fish, driver]]) {
      const { b, outcome, said } = turn(own!, foe!, { before });
      expect(outcome).toBe('fled');
      expect(said).not.toContain(failed());
      expect(b.view().battlers.find((x) => x.side === (own === driver ? 'enemy' : 'player'))!.visible).toBe(false);
    }
  });

  it('Suction Cups and Ingrain hold, and say so; Soundproof stops Roar alone', () => {
    const { reg } = romRecords();
    const ability = (id: string) => reg.abilities.get(P(`ABILITY_${id}`))!.name;
    const cups = turn(lion, { species: 'OCTILLERY' }, { before: (_, foe) => void foe.setAbility('suctioncups') });
    expect([cups.outcome, cups.said.includes(line('PokemonAnchorsItselfWithAbility', 'OCTILLERY', 'Wild', ability('SUCTION_CUPS')))]).toEqual([null, true]);
    const rooted = turn(lion, { species: 'ROSERADE' }, { before: (_, foe) => void foe.addVolatile('ingrain') });
    expect([rooted.outcome, rooted.said.includes(line('PokemonAnchoredItselfWithItsRoots', 'ROSERADE', 'Wild'))]).toEqual([null, true]);
    const deaf = { before: (_: SimPokemon, foe: SimPokemon) => void foe.setAbility('soundproof') };
    expect(turn(lion, { species: 'MR_MIME' }, deaf).outcome).toBeNull();
    expect(turn(bird, { species: 'MR_MIME' }, deaf).outcome).toBe('fled');
  });

  it('a wild double beside a partner goes on, whatever the move', () => {
    const { reg } = romRecords();
    const partner = [...reg.trainers.values()].find((t) => t.party.length && !t.double)!.id;
    for (const own of [abra, lion]) {
      const b = romBattle([own], [fish, fish], { wild: true, setup: { topology: 'ai-partner', partner } });
      tell(b);
      const said = tell(b, { ...MOVE, ...(own === lion ? { target: 1 } : {}) });
      expect(b.done()?.outcome ?? null).toBeNull();
      expect(said).toContain(failed());
    }
  });

  it('Natural Cure heals the one driven off and the one that runs, not the one that teleports', () => {
    const sick: RomMon = { species: 'STARMIE', ability: 'NATURAL_CURE', status: 'burn' };
    expect(turn(sick, lion).b.done()!.party[0]!.status).toBe('none');
    expect(turn({ ...sick, moves: ['TELEPORT'] }, fish).b.done()!.party[0]!.status).toBe('burn');
    const b = romBattle([{ ...sick, level: 100 }], [{ ...fish, level: 5 }], { wild: true });
    tell(b);
    tell(b, { kind: 'run' });
    expect([b.done()!.outcome, b.done()!.party[0]!.status]).toEqual(['fled', 'none']);
  });

  it('a roamer driven off keeps its HP and status', () => {
    const { b, outcome } = turn({ species: 'LUXRAY', moves: ['ROAR'], level: 60 }, fish, { setup: { wild: [{ species: P('SPECIES_CRESSELIA'), level: 50, roamer: { pid: 7919, ivs: IVS, hp: 77, status: 'paralysis' } }] } });
    expect([outcome, b.done()!.roamer]).toEqual(['fled', { hp: 77, status: 'paralysis' }]);
  });

  it('against a trainer a lower level may fail to force the switch, and nothing is drawn when it does not', () => {
    const forced = (level: number, seed: number) => {
      const b = romBattle([{ ...lion, level }], [fish, { species: 'BIDOOF' }], { deps: { seed, party: [romMon({ ...lion, level })] } });
      tell(b);
      tell(b, MOVE);
      return b.sim.p2.active[0]!.species.id === 'bidoof';
    };
    const count = (level: number) => Array.from({ length: 60 }, (_, seed) => forced(level, seed + 1)).filter(Boolean).length;
    expect(count(50)).toBe(60);
    // ((0–255 × 60) >> 8) + 1 > 12: 204 of 256.
    const low = count(10);
    expect(low).toBeGreaterThan(38);
    expect(low).toBeLessThan(58);
  }, 60_000);
});
