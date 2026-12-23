/** An expansion's level bands (docs/research/johto-expansion.md decision 5): trainers swapped and raised, wild tables raised. */
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import { levelBand, levelledTable, levelledTrainer, levelledTrainers } from './level-rules.ts';
import type { EncounterTable, LevelRules, Trainer } from './records.ts';

const id = (s: string) => s as Id;
const mon = (species: string, level: number, moves?: string[]) => ({ species: id(`base:${species}`), level, ivs: 0, pid: 1, otId: 1, ballSeal: 0, ...(moves ? { moves: moves.map(id) } : {}), item: id('base:ITEM_BERRY') });
const trainer = (name: string, party: Trainer['party']): Trainer => ({ id: id(`game:${name}`), name, class: id('game:CLASS'), gender: 'male', double: false, party, items: [], ai: 0, classPrize: 4, className: id('game:CLASS_NAME'), messages: {} });
const rules: LevelRules = { id: id('mod:LEVELS'), ns: 'game', badges: [id('game:BADGE_A'), id('game:BADGE_B')], bands: [45, 47, 49], wildBelow: 5, swaps: { [id('game:JOEY')]: id('game:JOEY_2') } };
const trainers = new Map<Id, Trainer>([
  [id('game:MIKEY'), trainer('MIKEY', [mon('PIDGEY', 2), mon('RATTATA', 4, ['base:MOVE_TACKLE'])])],
  [id('game:JOEY'), trainer('JOEY', [mon('RATTATA', 4)])],
  [id('game:JOEY_2'), trainer('JOEY_2', [mon('RATICATE', 46)])],
  [id('other:ACE'), { ...trainer('ACE', [mon('PIDGEY', 2)]), id: id('other:ACE') }],
]);
const registries = { levelRules: new Map([[rules.id, rules]]), trainers };

describe('level rules', () => {
  it('the band follows the badges counted, the last band beyond the list', () => {
    expect(levelBand(rules, [])).toBe(45);
    expect(levelBand(rules, [id('game:BADGE_B'), id('platinum:BADGE_ID_COAL')])).toBe(47);
    expect(levelBand({ ...rules, bands: [45, 47] }, [id('game:BADGE_A'), id('game:BADGE_B')])).toBe(47);
  });

  it('raises a party so its best stands at the band, keeping the spread, species, held items and set moves', () => {
    const mikey = levelledTrainer(registries, [], trainers.get(id('game:MIKEY'))!);
    expect(mikey.party.map((m) => [m.species, m.level, m.item, m.moves])).toEqual([
      ['base:PIDGEY', 43, 'base:ITEM_BERRY', undefined],
      ['base:RATTATA', 45, 'base:ITEM_BERRY', ['base:MOVE_TACKLE']],
    ]);
    // One badge: the next band.
    expect(levelledTrainer(registries, [id('game:BADGE_A')], trainers.get(id('game:MIKEY'))!).party.map((m) => m.level)).toEqual([45, 47]);
  });

  it('swaps a trainer to its variant first, whose best comes down to the band too', () => {
    expect(levelledTrainer(registries, [], trainers.get(id('game:JOEY'))!).party.map((m) => [m.species, m.level])).toEqual([['base:RATICATE', 45]]);
  });

  it('a trainer listed in `above` (a Gym Leader) stands that many levels above the band', () => {
    const led = { ...registries, levelRules: new Map([[rules.id, { ...rules, above: { [id('game:MIKEY')]: 5 } }]]) };
    expect(levelledTrainer(led, [], trainers.get(id('game:MIKEY'))!).party.map((m) => m.level)).toEqual([48, 50]);
    expect(levelledTrainer(led, [id('game:BADGE_A')], trainers.get(id('game:JOEY'))!).party.map((m) => m.level)).toEqual([47]);
  });

  it("leaves other games' trainers and the registries alone; without rules the map is the registries' own", () => {
    expect(levelledTrainer(registries, [], trainers.get(id('other:ACE'))!)).toBe(trainers.get(id('other:ACE')));
    const all = levelledTrainers(registries, []);
    expect(all.get(id('game:MIKEY'))!.party.map((m) => m.level)).toEqual([43, 45]);
    expect(trainers.get(id('game:MIKEY'))!.party.map((m) => m.level)).toEqual([2, 4]);
    expect(levelledTrainers({ levelRules: new Map(), trainers }, [])).toBe(trainers);
  });

  it("raises a wild table's kinds from band − wildBelow, each keeping its spread; another game's table is kept", () => {
    const slot = (min: number, max = min) => ({ species: id('base:PIDGEY'), minLevel: min, maxLevel: max });
    const table: EncounterTable = { id: id('game:encounters_r29'), landRate: 25, land: [slot(2), slot(3), slot(4)], surfRate: 0, surf: [], oldRod: { rate: 25, slots: [slot(10), slot(15, 20)] }, goodRod: { rate: 0, slots: [] }, superRod: { rate: 0, slots: [] }, variants: {} };
    const raised = levelledTable(registries, [], table);
    expect(raised.land.map((s) => s.minLevel)).toEqual([40, 41, 42]);
    expect(raised.oldRod.slots.map((s) => [s.minLevel, s.maxLevel])).toEqual([[40, 40], [45, 50]]);
    expect(levelledTable(registries, [], { ...table, id: id('other:encounters') })).toEqual({ ...table, id: 'other:encounters' });
  });
});
