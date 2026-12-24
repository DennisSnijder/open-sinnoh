import { describe, expect, it } from 'vitest';
import { genderOf, isShiny, monGender, natureIndex, type Dex, type Id, type Pokemon, type Rng } from './index.ts';
import { Prng } from './prng.ts';
import { leadAbility, leadPid } from './wild-lead.ts';

const id = (s: string) => `fixture:${s}` as Id;
const ratios: Record<string, number> = { [id('EVEN')]: 127, [id('SEVEN_TO_ONE')]: 31, [id('GENDERLESS')]: 255, [id('MALE')]: 0 };
const dex = { form: (species: Id) => ({ genderRatio: ratios[species]! }), data: { natures: { size: 25 } } } as unknown as Dex;
const lead = (ability: string | null, over: Partial<Pokemon> = {}) => [{ species: id('EVEN'), form: 0, pid: 3, isEgg: false, ability: ability && id(`ABILITY_${ability}`), ...over } as Pokemon];

/** A counting stream. */
const counted = (seed: number): Rng & { draws: number } => {
  const prng = new Prng(seed);
  const r = { draws: 0, next: () => (r.draws++, prng.next()), below: (n: number) => (r.draws++, prng.below(n)) };
  return r;
};
const pids = (party: Pokemon[], species: string, shinyFor?: number) => Array.from({ length: 300 }, (_, i) => leadPid(dex, party, { species: id(species) }, counted(i + 1), shinyFor));

describe('the lead of a wild encounter (wild_encounters.c InitEncounterFieldParams)', () => {
  it('counts fainted, not as an egg', () => {
    expect(leadAbility(lead('STATIC', { hp: 0 } as Partial<Pokemon>))).toBe('STATIC');
    expect(leadAbility(lead('STATIC', { isEgg: true }))).toBeNull();
    expect(leadAbility([])).toBeNull();
  });

  it('draws nothing and has no say without the ability', () => {
    const rng = counted(1);
    expect(leadPid(dex, lead('OVERGROW'), { species: id('EVEN') }, rng)).toBeUndefined();
    expect(leadPid(dex, lead('CUTE_CHARM'), { species: id('GENDERLESS') }, rng)).toBeUndefined();
    expect(leadPid(dex, lead('CUTE_CHARM'), { species: id('MALE') }, rng)).toBeUndefined();
    expect(rng.draws).toBe(0);
  });

  it('Synchronize gives half of them its nature', () => {
    const party = lead('SYNCHRONIZE');
    const given = pids(party, 'EVEN').filter((p) => p !== undefined);
    expect(given.length).toBeGreaterThan(120);
    expect(given.length).toBeLessThan(180);
    expect(given.every((p) => natureIndex(dex, p) === natureIndex(dex, 3))).toBe(true);
  });

  it('Cute Charm makes two in three the other gender, with the lowest PIDs of the ratio', () => {
    for (const [pid, species, low] of [[3, 'EVEN', 150], [3, 'SEVEN_TO_ONE', 50], [200, 'EVEN', 0]] as const) {
      const party = lead('CUTE_CHARM', { pid });
      const other = monGender(dex, party[0]!) === 'female' ? 'male' : 'female';
      const given = pids(party, species).filter((p) => p !== undefined);
      expect(given.length).toBeGreaterThan(170);
      expect(given.length).toBeLessThan(230);
      expect(given.every((p) => p >= low && p < low + 25 && genderOf(ratios[id(species)]!, p) === other)).toBe(true);
      expect(new Set(given).size).toBe(25);
    }
  });

  it('a shiny patch stays shiny with either', () => {
    for (const ability of ['OVERGROW', 'SYNCHRONIZE', 'CUTE_CHARM']) {
      const given = pids(lead(ability), 'EVEN', 0x12345678).slice(0, 40);
      expect(given.every((p) => p !== undefined && isShiny(0x12345678, p))).toBe(true);
    }
  });
});
