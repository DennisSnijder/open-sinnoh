/** Mods' records in battles on the fixture pack (no ROM). Against the ROM's own moves: mods.rom.test.ts. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseRecord, createPokemon, readPackFolder, type Id, type PackData } from '@opensinnoh/core';
import { dexOf, type Registries } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { createBattle } from '../controller.ts';
import { tell } from '../controller/rom-battle.ts';
import { battleGaps, simData } from './dex.ts';

const root = join(import.meta.dirname, '../../../../packs/fixture');
const fixture = readPackFolder((p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined), 'packs/fixture');
const f = (s: string) => `fixture:${s}` as Id;
const base = loadGamePacks([fixture]).registries;
const without = (record: object) => Object.fromEntries(Object.entries(record).filter(([key]) => key !== 'sourceIndex'));

const mod = (id: string, data: Partial<PackData>): PackData => ({
  manifest: { id, name: id, version: '1.0.0', engine: '^1.0.0', base: 'fixture', dependencies: { fixture: '*' }, loadAfter: [] },
  registries: {}, scripts: { labels: {} }, patches: [], remove: [], provenance: 'original', ...data,
});
const move = { ...without(base.moves.get(f('MOVE_BOP'))!), category: 'special' };

/** A species, move, ability, item and type of its own, all called GLINT, on a trainer. */
const glint = (id: string, name: string, ability: object = {}): PackData => {
  const own = (kind: string) => `${id}:${kind}_GLINT` as Id;
  const mon = { ...without(base.species.get(f('SPECIES_MOSSLET'))!), id: own('SPECIES'), name: `${name}mon`, eggSpecies: own('SPECIES'), types: [own('TYPE'), own('TYPE')], abilities: [own('ABILITY'), null], learnset: [{ level: 1, move: own('MOVE') }], evolutions: [] };
  const trainer = base.trainers.get(f('TRAINER_HIKER'))!;
  return mod(id, {
    registries: {
      types: [{ id: own('TYPE'), name, matchups: [{ type: f('TYPE_GRASS'), multiplier: 20, foresight: false }] }],
      moves: [{ ...move, id: own('MOVE'), name: `${name} Beam`, type: own('TYPE') }],
      abilities: [{ id: own('ABILITY'), name: `${name} Aura`, description: f('Text_MoveDesc_BOP'), ...ability }],
      items: [{ ...without(base.items.get(f('ITEM_LAMP_OIL'))!), id: own('ITEM'), name: `${name} Shard` }],
      species: [mon],
      pokemonSprites: [{ ...without(base.pokemonSprites.get(f('SPECIES_MOSSLET'))!), id: own('SPECIES') }],
      trainers: [{ ...without(trainer), id: own('TRAINER'), party: [{ ...trainer.party[0]!, species: own('SPECIES'), level: 20, moves: [own('MOVE')], item: own('ITEM') }] }],
    } as never,
  });
};

const load = (...mods: PackData[]) => loadGamePacks([fixture, ...mods]).registries;
function turn(reg: Registries, species: Id, moves: Id[], trainer: Id): string {
  const lead = createPokemon(dexOf(reg), { species, level: 20, pid: 0, ivs: 31, otId: 1, otName: 'Ari', otGender: 'female', ball: f('ITEM_CAPTURE_ORB'), moves });
  const b = createBattle(
    { kind: 'trainer', trainers: [trainer], wild: [], background: null, terrain: null, time: 'day' },
    { registries: reg, party: [lead], bag: {}, pc: { current: { box: 0, name: 'BOX 1' }, free: { box: 0, name: 'BOX 1' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Ari', gender: 'female', trainerId: 1, rival: 'Bo' }, money: 0, badges: 8, caught: [], seed: 5, textSpeed: 4, log: new CountingStubLog(() => {}) },
  );
  return [...tell(b), ...tell(b, { kind: 'move', slot: 0 })].join(' ').replaceAll('\n', ' ');
}

describe("a mod's records in battle (fixture)", () => {
  it('two mods whose records share their names battle each other', () => {
    const reg = load(glint('one', 'One'), glint('two', 'Two'));
    const text = turn(reg, 'one:SPECIES_GLINT' as Id, ['one:MOVE_GLINT' as Id], 'two:TRAINER_GLINT' as Id);
    expect(text).toContain('Onemon tries One Beam!');
    expect(text).toContain('Twomon tries Two Beam!');
  });

  it("a type's rows come from its record, and the game's chart stays the sim's without a mod", () => {
    const grass = (reg: Registries, type: string) => {
      const { dex } = simData(reg, new CountingStubLog(() => {})).createBattle('wild', 'singles', {});
      return [dex.getEffectiveness(type, 'Grass'), dex.getImmunity(type, 'Grass')];
    };
    expect(grass(load(glint('one', 'One')), 'Onetypeglint')).toEqual([1, true]);
    const immune = load(mod('chart', { patches: [{ registry: 'types', id: f('TYPE_FIRE'), operations: [{ op: 'replace', path: '/matchups', value: [{ type: f('TYPE_GRASS'), multiplier: 0, foresight: false }] }] }] }));
    expect(grass(base, 'Fire')).toEqual([1, true]);
    expect(grass(immune, 'Fire')[1]).toBe(false);
  });

  it("a change to a move's fields reaches the sim, and baseRecord keeps the game's own", () => {
    const patch = (field: string, value: never) => ({ registry: 'moves', id: f('MOVE_SURF'), operations: [{ op: 'replace' as const, path: `/${field}`, value }] });
    const reg = load(mod('surf', { patches: [patch('category', 'physical' as never), patch('target', 'USER_SIDE' as never), patch('flags', ['MAKES_CONTACT'] as never)] }));
    const sim = simData(reg, new CountingStubLog(() => {})).createBattle('wild', 'singles', {}).dex.moves.get('surf');
    expect(sim).toMatchObject({ category: 'Physical', target: 'allySide' });
    expect([sim.flags.contact, sim.flags.protect]).toEqual([1, undefined]);
    expect(baseRecord(reg.moves, f('MOVE_SURF'))).toBe(base.moves.get(f('MOVE_SURF')));
  });

  it('what a battle cannot do is listed, each once', () => {
    const reg = load(mod('odd', { registries: { moves: [{ ...move, id: 'odd:MOVE_ODD', name: 'Odd', effect: 'odd:BATTLE_EFFECT_ODD', target: 'NOBODY', flags: ['CAN_SING'] }] } as never }));
    expect(battleGaps(reg).filter((g) => g.id.startsWith('odd:')).map((g) => g.message)).toEqual([
      'no move of the game has the effect odd:BATTLE_EFFECT_ODD: this one only deals damage',
      'the battle has no move flag CAN_SING',
      'the battle has no target NOBODY: it is aimed at one Pokémon',
    ]);
  });

  it('`like` names an ability without a `like` of its own', () => {
    expect(() => load(glint('one', 'One'), glint('two', 'Two', { like: 'one:ABILITY_GLINT' }))).not.toThrow();
    expect(() => load(glint('one', 'One', { like: f('ABILITY_SPROUT') }), glint('two', 'Two', { like: 'one:ABILITY_GLINT' }))).toThrow('abilities two:ABILITY_GLINT: like names one:ABILITY_GLINT, which has a like of its own');
  });
});
