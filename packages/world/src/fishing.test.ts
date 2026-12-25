import { describe, expect, it } from 'vitest';
import type { EncounterTable, InputFrame, Registries } from '@opensinnoh/contracts';
import { FishingTask, fishingRoll, rodOffset } from './fishing.ts';
import { f, newState, registries, setup } from './testing.ts';

const input = (a = false): InputFrame => ({ held: a ? ['a'] : [], pressed: a ? ['a'] : [], touch: null });
const slots = Array.from({ length: 5 }, (_, i) => ({ species: f(`ORIGINAL_FISH_${i}`), minLevel: 11 + i, maxLevel: 13 + i }));
const table: EncounterTable = { id: f('POND'), landRate: 0, land: [], surfRate: 0, surf: [], variants: {}, oldRod: { rate: 100, slots }, goodRod: { rate: 100, slots }, superRod: { rate: 100, slots } };

for (const rod of [0, 1, 2] as const) describe(`fishing rod ${rod}`, () => {
  it('uses that rod’s encounter table and level range; a zero rate consumes no RNG', () => {
    const t = structuredClone(table);
    const rodTable = [t.oldRod, t.goodRod, t.superRod][rod]!;
    rodTable.slots = slots.map((s) => ({ ...s, species: f(`ROD_${rod}`) }));
    for (let seed = 1; seed <= 50; seed++) {
      const { roll } = fishingRoll(t, rod, { seed });
      expect(roll!.species).toBe(f(`ROD_${rod}`));
      expect(roll!.level).toBeGreaterThanOrEqual(11);
      expect(roll!.level).toBeLessThanOrEqual(17);
    }
    rodTable.rate = 0;
    expect(fishingRoll(t, rod, { seed: 8 })).toEqual({ roll: null, random: { seed: 8 } });
  });
  it('casts for 34 ticks, waits 30–120, allows the last hook tick, then reels, prints by text id and closes', () => {
    const notices: string[] = [];
    const fish = { species: f('ORIGINAL_FISH'), level: 12 };
    let cast = false;
    const task = new FishingTask(rod, fish, () => 0, (n) => notices.push(n), () => { throw new Error('not away'); }, () => (cast = true));
    for (let i = 0; i < 10; i++) task.step(input(), false);
    expect(cast).toBe(false);
    task.step(input(), false);
    // The line's sound on the cast's 10th frame.
    expect(cast).toBe(true);
    for (let i = 0; i < 23; i++) task.step(input(), false);
    expect(task.phase).toBe('cast');
    task.step(input(), false);
    expect(task.phase).toBe('wait');
    for (let i = 0; i < 29; i++) task.step(input(), false);
    expect(task.phase).toBe('bite');
    for (let i = 0; i < [43, 28, 13][rod]!; i++) task.step(input(), false);
    task.step(input(true), false);
    expect(task.phase).toBe('reel');
    for (let i = 0; i < 16; i++) task.step(input(), false);
    expect(notices).toEqual(['CommonStrings_Text_LandedAPokemon']);
    task.step(input(), true);
    expect(task.phase).toBe('message');
    for (let i = 0; i < 5; i++) task.step(input(), false);
    expect(task.result()).toEqual(fish);
    expect(task.phase).toBe('done');
  });
  it('distinguishes an early reel, an expired hook window and no nibble', () => {
    for (const kind of ['early', 'late', 'empty'] as const) {
      const notices: string[] = [];
      let away = 0;
      const task = new FishingTask(rod, kind === 'empty' ? null : { species: f('ORIGINAL_FISH'), level: 5 }, () => 0, (n) => notices.push(n), () => away++, () => {});
      for (let i = 0; i < 35; i++) task.step(input(), false);
      if (kind === 'early') task.step(input(true), false);
      else for (let i = 0; i < 140 && !notices.length; i++) task.step(input(), false);
      expect(notices).toEqual([`CommonStrings_Text_${kind === 'early' ? 'ReeledItInTooQuickly' : kind === 'late' ? 'ThePokemonGotAway' : 'NotEvenANibble'}`]);
      expect(task.result()).toBeNull();
      // FishingTask_FishGotAway alone counts RECORD_FISH_GOT_AWAY and saves its TV segment.
      expect(away).toBe(kind === 'late' ? 1 : 0);
    }
  });
});

describe('the rod sprite (ov5_021EC1D8 to ov5_021EC374)', () => {
  const task = () => new FishingTask(2, { species: f('ORIGINAL_FISH'), level: 12 }, () => 0, () => {}, () => {}, () => {});
  const frames = (t: FishingTask, n: number, a = false) => Array.from({ length: n }, () => (t.step(input(a), false), t.rodFrame()));

  it('casts over 16 frames, holds, tugs at a bite, reels in and is put away', () => {
    const t = task();
    expect(t.rodFrame()).toBeNull();
    const cast = frames(t, 34);
    expect(cast.slice(0, 18)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 15, 15]);
    while (t.phase !== 'bite') expect(frames(t, 1)).not.toEqual([null]);
    expect([t.rodFrame(), ...frames(t, 12)]).toEqual([14, 13, 12, 11, 10, 11, 12, 13, 14, 15, 15, 15, 15]);
    expect(frames(t, 1, true)).toEqual([14]);
    expect(t.phase).toBe('reel');
    expect(frames(t, 16)).toEqual([13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 0]);
    // The message closes at once here; the rod goes away with it.
    frames(t, 4);
    expect(t.rodFrame()).toBeNull();
  });

  it('stands to the side the rod reaches past the middle', () => {
    expect((['up', 'down', 'left', 'right'] as const).map((d) => [rodOffset(d, 7), rodOffset(d, 8)])).toEqual([[[0, 0, 0], [0, 0, 0]], [[0, 0, 0], [0, 0, 6]], [[1, 0, 0], [-5, 0, 0]], [[-1, 0, 0], [5, 0, 0]]]);
  });
});

describe('fishing rolls', () => {
  it('swaps an inverted level range, as GetWildMonLevel does', () => {
    const t = structuredClone(table);
    t.oldRod.slots = slots.map((s) => ({ ...s, minLevel: 30, maxLevel: 20 }));
    const levels = new Set<number>();
    for (let seed = 1; seed <= 200; seed++) levels.add(fishingRoll(t, 0, { seed }).roll!.level);
    expect(Math.min(...levels)).toBe(20);
    expect(Math.max(...levels)).toBe(30);
  });
  it('a Feebas zone passes a 50% gate, then the facing tile check; a hit fills every slot with Feebas at 10–20', () => {
    const feebas = { species: f('ORIGINAL_FEEBAS'), facing: () => true };
    const species = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const { roll } = fishingRoll(table, 2, { seed }, feebas);
      species.add(roll!.species);
      if (roll!.species === feebas.species) expect(roll!.level).toBeGreaterThanOrEqual(10);
      if (roll!.species === feebas.species) expect(roll!.level).toBeLessThanOrEqual(20);
    }
    expect(species.has(feebas.species) && species.size > 1).toBe(true);
    for (let seed = 1; seed <= 50; seed++) expect(fishingRoll(table, 2, { seed }, { ...feebas, facing: () => false }).roll!.species).not.toBe(feebas.species);
  });
});

describe('rod field checks', () => {
  it('requires surfable water ahead; rejects elevated bridges and semantic no-fishing zones', () => {
    const reg = structuredClone(registries) as Registries;
    const water = [...reg.tileBehaviors.values()].find((b) => b.name === 'WATER_RIVER');
    // Original fixture behavior added if its tiny room does not need water.
    const n = water?.sourceIndex ?? 201;
    if (!water) (reg.tileBehaviors as Map<string, unknown>).set(f('ORIGINAL_WATER'), { id: f('ORIGINAL_WATER'), sourceIndex: n, name: 'WATER_RIVER', flags: [] });
    const zone = reg.zones.get(f('ROOM'))!;
    const matrix = reg.matrices.get(zone.matrix)!;
    const chunk = reg.chunks.get(matrix.chunks[0]!)!;
    const g = setup(newState('ROOM', 14, 16, 'up'), { regs: reg });
    expect(g.world.fishingCheck()).toBe('generic');
    chunk.tiles[14 + 15 * 32] = n;
    expect(g.world.fishingCheck()).toBeNull();
    zone.noFishing = true;
    expect(g.world.fishingCheck()).toBe('fish');
    const bridgeReg = structuredClone(reg);
    bridgeReg.zones.get(f('ROOM'))!.noFishing = false;
    (bridgeReg.tileBehaviors as Map<string, unknown>).set(f('ORIGINAL_BRIDGE'), { id: f('ORIGINAL_BRIDGE'), sourceIndex: 202, name: 'BRIDGE', flags: [] });
    bridgeReg.chunks.get(matrix.chunks[0]!)!.tiles[14 + 16 * 32] = 202;
    const elevated = setup(newState('ROOM', 14, 16, 'up'), { regs: bridgeReg });
    expect(elevated.world.fishingCheck()).toBe('generic');
  });
});

it("the lead's ability on a rod: Static's slot, the top level, and the ones scared off", () => {
  const lead = (ability: string, level = 10) => ({ ability, level, heldItem: null, isType: (s: string) => s === slots[4]!.species });
  const cast = (l?: ReturnType<typeof lead>) => Array.from({ length: 400 }, (_, i) => fishingRoll(table, 0, { seed: i + 1 }, undefined, l).roll);
  const share = (l?: ReturnType<typeof lead>) => cast(l).filter((r) => r!.species === slots[4]!.species).length;
  expect(share(lead('STATIC'))).toBeGreaterThan(share() + 120);
  expect(cast(lead('INTIMIDATE', 40)).filter((r) => !r).length).toBeGreaterThan(160);
  expect(cast(lead('INTIMIDATE', 12)).every((r) => r)).toBe(true);
  expect(cast(lead('OVERGROW', 40))).toEqual(cast());
});

describe("the player's own pictures", () => {
  /** The fixture with the rod's and the Pokétch's sprites, and water north of the player in ROOM. */
  const start = () => {
    const reg = structuredClone(registries) as Registries;
    const player = reg.sprites.get([...reg.newGame.values()][0]!.playerSprite.female)!;
    for (const name of ['FISHING', 'POKETCH']) (reg.sprites as Map<string, unknown>).set(f(name), { ...player, id: f(name) });
    Object.assign([...reg.newGame.values()][0]!, { playerFishingSprite: { male: f('FISHING'), female: f('FISHING') }, playerPoketchSprite: { male: f('POKETCH'), female: f('POKETCH') } });
    (reg.tileBehaviors as Map<string, unknown>).set(f('ORIGINAL_WATER'), { id: f('ORIGINAL_WATER'), sourceIndex: 201, name: 'WATER_RIVER', flags: [] });
    reg.chunks.get(reg.matrices.get(reg.zones.get(f('ROOM'))!.matrix)!.chunks[0]!)!.tiles[14 + 15 * 32] = 201;
    return setup(newState('ROOM', 14, 16, 'up'), { regs: reg });
  };
  const hero = (g: ReturnType<typeof start>) => g.world.view().actors[0]!;

  it('has the rod out from the cast until it is put away, and is itself again', () => {
    const g = start();
    const before = hero(g).sprite;
    g.world.fish(0);
    g.tick();
    expect(hero(g)).toMatchObject({ sprite: f('FISHING'), pose: 'fishing', animTick: 0 });
    for (let i = 0; i < 20; i++) g.tick();
    expect(hero(g)).toMatchObject({ sprite: f('FISHING'), animTick: 15 });
    g.scripts.notice = () => {};
    for (let i = 0; i < 400 && !g.world.idle(); i++) g.tick();
    expect(hero(g).sprite).toBe(before);
    expect(hero(g).pose).toBeUndefined();
  });

  it('looks at the Pokétch from a touch on it until the next step', () => {
    const g = start();
    const before = hero(g).sprite;
    g.world.touchPoketch(true);
    g.tick();
    expect(hero(g)).toMatchObject({ sprite: f('POKETCH'), pose: 'poketch' });
    g.world.touchPoketch(false);
    for (let i = 0; i < 30; i++) g.tick();
    expect(hero(g)).toMatchObject({ sprite: f('POKETCH'), pose: 'poketch' });
    g.tick(['down']);
    expect(hero(g).sprite).toBe(before);
    expect(hero(g).pose).toBeUndefined();
  });
});
