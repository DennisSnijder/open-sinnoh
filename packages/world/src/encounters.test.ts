import { describe, expect, it } from 'vitest';
import type { Button, DayPeriod } from '@opensinnoh/core';
import { DEFAULT_CLOCK, Prng } from '@opensinnoh/core';
import { encounterSlots, landSlot, leadScares, modifiedRate, rollWildEncounter, typeSlot, waterLevel, withForms, type EncounterLead } from './encounters.ts';
import { f, mon, newState, registries, setup } from './testing.ts';

const table = registries.encounters.get(f('ENC_ROUTE'))!;

describe('wild encounter roll (decomp wild_encounters.c)', () => {
  it('grace period: the first 8 − rate/10 attempts count up and pass 5% of the time', () => {
    // Rate 30 → 5 grace steps; seeds where every grace roll fails leave the count at 5 with no encounter.
    const attempts = { count: 0 };
    let rng = { seed: 7 };
    let encounters = 0;
    for (let i = 0; i < 5; i++) {
      const r = rollWildEncounter(table, 'TALL_GRASS', rng, attempts, false, 'day');
      rng = r.rng;
      if (r.roll) encounters++;
    }
    expect(attempts.count + encounters * 5).toBeGreaterThanOrEqual(5);
  });

  it('after the grace period about 40% × rate of steps encounter, with the land slot weights', () => {
    const counts = new Map<string, number>();
    let rng = { seed: 1 };
    let hits = 0;
    const n = 40000;
    for (let i = 0; i < n; i++) {
      const r = rollWildEncounter(table, 'TALL_GRASS', rng, { count: 8 }, false, 'day');
      rng = r.rng;
      if (!r.roll) continue;
      hits++;
      const key = `${r.roll.species}/${r.roll.level}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(hits / n).toBeCloseTo(0.4 * 0.3, 2);
    // Slots 0–1 (40%) are Skylet; the other 10 are Burrowbit.
    expect(counts.get('fixture:SPECIES_SKYLET/3')! / hits).toBeGreaterThan(0.17);
    expect(counts.get('fixture:SPECIES_SKYLET/4')! / hits).toBeGreaterThan(0.17);
    // Very tall grass raises the flat gate to 70.
    let tall = 0;
    for (let i = 0; i < n; i++) {
      const r = rollWildEncounter(table, 'VERY_TALL_GRASS', rng, { count: 8 }, false, 'day');
      rng = r.rng;
      if (r.roll) tall++;
    }
    expect(tall / n).toBeCloseTo(0.7 * 0.3, 2);
  });

  it('the period picks slots 2–3: morning keeps the table, day and twilight take the day variants, night the night ones', () => {
    const town = registries.encounters.get(f('ENC_TOWN'))!;
    const BURROWBIT = f('SPECIES_BURROWBIT');
    const SKYLET = f('SPECIES_SKYLET');
    const MOSSLET = f('SPECIES_MOSSLET');
    // ENC_TOWN: slot 2 Burrowbit, slot 3 Skylet; day: slot 2 Skylet; night: slots 2 and 3 Mosslet.
    const slots = (p: DayPeriod) => [0, 1, 2, 3, 4, 5].map((s) => landSlot(town, s, p));
    expect(slots('morning')).toEqual([SKYLET, SKYLET, BURROWBIT, SKYLET, SKYLET, BURROWBIT]);
    expect(slots('day')).toEqual([SKYLET, SKYLET, SKYLET, SKYLET, SKYLET, BURROWBIT]);
    expect(slots('twilight')).toEqual(slots('day'));
    expect(slots('night')).toEqual([SKYLET, SKYLET, MOSSLET, MOSSLET, SKYLET, BURROWBIT]);
    expect(slots('lateNight')).toEqual(slots('night'));
    // The roll uses them: Mosslet only at night.
    const seen = (p: DayPeriod) => {
      let rng = { seed: 3 };
      const out = new Set<string>();
      for (let i = 0; i < 3000; i++) {
        const r = rollWildEncounter(town, 'TALL_GRASS', rng, { count: 8 }, false, p);
        rng = r.rng;
        if (r.roll) out.add(r.roll.species);
      }
      return out;
    };
    expect(seen('day').has(MOSSLET)).toBe(false);
    expect(seen('night').has(MOSSLET)).toBe(true);
  });
});

describe('wild encounter step check', () => {
  /** Walks east and west across ROUTE_W's grass (x 4..9, z 6) for `ticks`. */
  function walkGrass(party: number, z = 6, ticks = 3000, hour = 12) {
    const state = newState('ROUTE_W', 4, z, 'right');
    for (let i = 0; i < party; i++) state.party.push(mon('SPECIES_MOSSLET', 5));
    state.gameTime.now.hour = hour;
    const g = setup(state, { clock: { ...DEFAULT_CLOCK, hour } });
    const rng = { ...g.state.rng };
    let dir: Button = 'right';
    for (let i = 0; i < ticks; i++) {
      if (g.state.player.x === 9) dir = 'left';
      if (g.state.player.x === 4) dir = 'right';
      g.tick([dir]);
    }
    return { g, rng };
  }

  it('steps in grass roll on the encounter stream and start wild battles; the game stream is untouched', () => {
    const { g, rng } = walkGrass(1);
    expect(g.battles.length).toBeGreaterThan(5);
    for (const b of g.battles) expect(b).toMatchObject({ kind: 'wild', trainers: [], time: 'day' });
    for (const b of g.battles) expect([f('SPECIES_SKYLET'), f('SPECIES_BURROWBIT')]).toContain(b.wild[0]!.species);
    expect(g.state.rng).toEqual(rng);
    expect(g.state.encounterRng).not.toEqual({ seed: 2 });
  });

  it("a species with forms in the zone's table is met in them: one drawn of many, the only one, none for the others", () => {
    const prng = new Prng(1);
    const wild = [{ species: f('SPECIES_SKYLET'), level: 3 }, { species: f('SPECIES_BURROWBIT'), level: 3 }, { species: f('SPECIES_MOSSLET'), level: 3 }];
    const forms = { ...table, forms: [{ species: f('SPECIES_SKYLET'), forms: [3, 5] }, { species: f('SPECIES_BURROWBIT'), forms: [1] }] };
    const drawn = Array.from({ length: 40 }, () => withForms(forms, wild, prng).map((w) => w.form));
    expect(new Set(drawn.map((d) => d[0]))).toEqual(new Set([3, 5]));
    expect(new Set(drawn.map((d) => d[1]))).toEqual(new Set([1]));
    expect(new Set(drawn.map((d) => d[2]))).toEqual(new Set([undefined]));
  });

  it('cave floor tiles encounter too; plain tiles and an empty party do not', () => {
    expect(walkGrass(1, 22).g.battles.length).toBeGreaterThan(5);
    expect(walkGrass(1, 12).g.battles).toEqual([]);
    expect(walkGrass(0).g.battles).toEqual([]);
  });

  it('the battle palette follows the saved clock (decomp FieldSystem_GetTimeOfDay → background offset)', () => {
    expect(walkGrass(1, 6, 1500, 18).g.battles.map((b) => b.time)).toContain('twilight');
    expect(new Set(walkGrass(1, 6, 1500, 2).g.battles.map((b) => b.time))).toEqual(new Set(['night']));
    expect(new Set(walkGrass(1, 6, 1500, 8).g.battles.map((b) => b.time))).toEqual(new Set(['day']));
  });

  it('script battles (trainers) take the same palette from the saved clock', () => {
    const at = (hour: number) => {
      const state = newState('ROUTE_W', 4, 6, 'right');
      state.gameTime.now.hour = hour;
      const g = setup(state);
      g.world.startBattle({ kind: 'trainer', trainers: [], wild: [] } as never);
      return g.battles.at(-1)!.time;
    };
    expect([at(12), at(18), at(21), at(5)]).toEqual(['day', 'twilight', 'night', 'day']);
  });

  it('is deterministic', () => {
    expect(JSON.stringify(walkGrass(1).g.battles)).toBe(JSON.stringify(walkGrass(1).g.battles));
  });

  it('with the walking partner: two land slots and a wild double with the partner (decomp TryGenerateGrassEncounter_DoubleBattle, type 74)', () => {
    // A second slot on land; none on water (decomp TryGenerateSurfEncounter makes one).
    let rng = { seed: 5 };
    let doubles = 0;
    for (let i = 0; i < 400; i++) {
      const r = rollWildEncounter(table, 'TALL_GRASS', rng, { count: 8 }, false, 'day', true);
      rng = r.rng;
      if (r.roll) expect(r.second).not.toBeNull();
      if (r.second) doubles++;
    }
    expect(doubles).toBeGreaterThan(0);
    // Without the partner the stream is the singles one (no second draw).
    const solo = rollWildEncounter(table, 'TALL_GRASS', { seed: 9 }, { count: 8 }, false, 'day');
    const duo = rollWildEncounter(table, 'TALL_GRASS', { seed: 9 }, { count: 8 }, false, 'day', true);
    expect(duo.roll).toEqual(solo.roll);
    expect(solo.second).toBeNull();
    // The field: VAR_PARTNER_TRAINER_ID (0x403F) names the partner trainer by number.
    const regs = structuredClone(registries);
    (regs.vars as Map<string, unknown>).set(f('VAR_PARTNER_TRAINER_ID'), { id: f('VAR_PARTNER_TRAINER_ID'), sourceIndex: 0x403f, initial: 0, scope: 'saved' } as never);
    const state = newState('ROUTE_W', 4, 6, 'right');
    state.party.push(mon('SPECIES_MOSSLET', 5));
    state.hasPartner = true;
    state.vars[f('VAR_PARTNER_TRAINER_ID')] = registries.trainers.get(f('TRAINER_PARTNER'))!.sourceIndex!;
    const g = setup(state, { regs });
    let dir: Button = 'right';
    for (let i = 0; i < 3000; i++) {
      if (g.state.player.x === 9) dir = 'left';
      if (g.state.player.x === 4) dir = 'right';
      g.tick([dir]);
    }
    expect(g.battles.length).toBeGreaterThan(3);
    for (const b of g.battles) expect(b).toMatchObject({ kind: 'wild', trainers: [], topology: 'ai-partner', partner: f('TRAINER_PARTNER') });
    for (const b of g.battles) expect(b.wild).toHaveLength(2);
  });
});

describe("the lead's side of an encounter (decomp wild_encounters.c)", () => {
  const lead = (ability: string | null, over: Partial<EncounterLead> = {}): EncounterLead => ({ ability, level: 30, heldItem: null, isType: (s, type) => s === f(`SPECIES_${type}`), ...over });
  const many = <T,>(roll: (prng: Prng) => T, n = 400) => Array.from({ length: n }, (_, i) => roll(new Prng(i + 1)));

  it('the rate: the ability, then the flute, then the held item', () => {
    const rate = (ability: string | null, weather = 'CLEAR', flute?: 'black' | 'white', heldItem: string | null = null) => modifiedRate(30, lead(ability, { heldItem }), weather, flute);
    expect(['ARENA_TRAP', 'NO_GUARD', 'ILLUMINATE'].map((a) => rate(a))).toEqual([60, 60, 60]);
    expect(['WHITE_SMOKE', 'QUICK_FEET', 'STENCH'].map((a) => rate(a))).toEqual([15, 15, 15]);
    expect([rate('SAND_VEIL'), rate('SAND_VEIL', 'SANDSTORM'), rate('SNOW_CLOAK', 'SANDSTORM'), rate('SNOW_CLOAK', 'BLIZZARD')]).toEqual([30, 15, 30, 15]);
    expect([rate(null, 'CLEAR', 'black'), rate(null, 'CLEAR', 'white')]).toEqual([15, 45]);
    expect([rate(null, 'CLEAR', undefined, 'ITEM_CLEANSE_TAG'), rate(null, 'CLEAR', undefined, 'ITEM_PURE_INCENSE'), rate(null, 'CLEAR', undefined, 'ITEM_LEFTOVERS')]).toEqual([20, 20, 30]);
    // 30 → 15 → 22 → 14, each rounded down; doubling stops at 100, before the White Flute.
    expect(rate('STENCH', 'CLEAR', 'white', 'ITEM_CLEANSE_TAG')).toBe(14);
    expect(modifiedRate(70, lead('ILLUMINATE'), 'CLEAR', 'white')).toBe(150);
  });

  it('Keen Eye and Intimidate scare off half of those five levels below', () => {
    const scared = (ability: string, level: number, own = 30) => many((p) => leadScares(lead(ability, { level: own }), level, p)).filter(Boolean).length;
    expect(scared('INTIMIDATE', 25)).toBeGreaterThan(160);
    expect(scared('KEEN_EYE', 25)).toBeLessThan(240);
    expect([scared('INTIMIDATE', 26), scared('STATIC', 2), scared('INTIMIDATE', 1, 5)]).toEqual([0, 0, 0]);
  });

  it('Magnet Pull and Static pick a slot of their type half of the time; Magnet Pull does nothing on water', () => {
    const species = ['STEEL', 'OTHER', 'ELECTRIC', 'STEEL'].map((s) => f(`SPECIES_${s}`));
    const steel = many((p) => typeSlot(species, lead('MAGNET_PULL'), false, p));
    expect(new Set(steel)).toEqual(new Set([null, 0, 3]));
    expect(steel.filter((s) => s === null).length).toBeGreaterThan(160);
    expect(new Set(many((p) => typeSlot(species, lead('STATIC'), true, p)))).toEqual(new Set([null, 2]));
    // All or none of the type, water, or another ability: the usual roll.
    for (const roll of [
      (p: Prng) => typeSlot(species.slice(0, 1), lead('MAGNET_PULL'), false, p),
      (p: Prng) => typeSlot(species.slice(1, 2), lead('STATIC'), false, p),
      (p: Prng) => typeSlot(species, lead('MAGNET_PULL'), true, p),
      (p: Prng) => typeSlot(species, lead('HUSTLE'), false, p),
    ]) expect(new Set(many(roll))).toEqual(new Set([null]));
  });

  it("Hustle, Vital Spirit and Pressure: half of the time the species' highest slot on land and the top level on water", () => {
    // ENC_ROUTE: Skylet 3 and 4 in slots 0 and 1.
    const share = (ability: string | null) => {
      const met = many((p) => encounterSlots(table, 'TALL_GRASS', p, { count: 0 }, 'day', false, lead(ability)).roll, 2000).filter((r) => r.species === f('SPECIES_SKYLET'));
      return met.filter((r) => r.level === 4).length / met.length;
    };
    expect(share(null)).toBeCloseTo(0.5, 1);
    expect(share('PRESSURE')).toBeCloseTo(0.75, 1);
    const slot = { minLevel: 20, maxLevel: 29 };
    expect(many((p) => waterLevel(slot, lead(null), p)).filter((l) => l === 29).length).toBeLessThan(80);
    expect(many((p) => waterLevel(slot, lead('HUSTLE'), p)).filter((l) => l === 29).length).toBeGreaterThan(180);
  });

  it('a lead without such an ability leaves the stream as it was', () => {
    for (let seed = 1; seed < 50; seed++) {
      const [a, b] = [new Prng(seed), new Prng(seed)];
      expect(encounterSlots(table, 'TALL_GRASS', a, { count: 0 }, 'day', true, lead('OVERGROW'))).toEqual(encounterSlots(table, 'TALL_GRASS', b, { count: 0 }, 'day', true));
      expect(a.save()).toEqual(b.save());
    }
  });

  it('on the field: the flute, a Cleanse Tag and a strong Intimidate lead change how many battles a walk has', () => {
    const battles = (change: (s: ReturnType<typeof newState>) => void) => {
      const state = newState('ROUTE_W', 4, 6, 'right');
      state.party.push(mon('SPECIES_MOSSLET', 5));
      change(state);
      const g = setup(state);
      let dir: Button = 'right';
      for (let i = 0; i < 12000; i++) {
        if (g.state.player.x === 9) dir = 'left';
        if (g.state.player.x === 4) dir = 'right';
        g.tick([dir]);
      }
      return g.battles.length;
    };
    const plain = battles(() => {});
    expect(battles((s) => (s.flute = 'white'))).toBeGreaterThan(plain * 1.1);
    expect(battles((s) => (s.flute = 'black'))).toBeLessThan(plain * 0.8);
    expect(battles((s) => (s.party[0]!.heldItem = f('ITEM_CLEANSE_TAG')))).toBeLessThan(plain * 0.9);
    expect(battles((s) => Object.assign(s.party[0]!, { ability: f('ABILITY_INTIMIDATE'), level: 30 }))).toBeLessThan(plain * 0.75);
  });
});
