/** What the field moves, the escalators, the muddy slopes and the berry plants show on the field, tick by tick. */
import { describe, expect, it } from 'vitest';
import type { Facing, FieldEffect, GameState, Prop, Registries } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { HM_CUT_IN_TICKS } from './avatar.ts';
import { sparkles } from './berry-patches.ts';
import { f, mon, newState, registries, setup, type Harness } from './testing.ts';

const SURFER = mon('SPECIES_DRIPLING', 20, ['MOVE_SURF', 'MOVE_WATERFALL', 'MOVE_ROCK_CLIMB']);
const smash = registries.fieldEffects.get(f('FLDEFF_ROCK_SMASH'))!;
const effect = (name: string, anim: string, ticks: number, loop = false): [Id, FieldEffect] => [f(`FLDEFF_${name}`), { ...smash, id: f(`FLDEFF_${name}`), name, animations: { [anim]: { clip: anim, ticks, ...(loop ? { loop } : {}) } } }];

const water = { ...registries, fieldEffects: new Map([...registries.fieldEffects, effect('WATERFALL_START', 'start', 30), effect('WATERFALL_RIDE', 'ride', 8, true)]) };

function terrain(x: number, z: number, facing: Facing, { regs = registries, edit }: { regs?: Registries; edit?: (s: GameState) => void } = {}): Harness {
  const s = newState('TERRAIN', x, z, facing);
  s.party = [SURFER];
  s.badges = [f('BADGE_ID_FEN')];
  edit?.(s);
  return setup(s, { regs });
}
const live = (g: Harness, name: string) => g.world.view().effects.filter((e) => e.effect === f(`FLDEFF_${name}`));

describe("Rock Climb's rubble (ov6_022488D8)", () => {
  const rubble = (g: Harness) => live(g, 'ROCK_SMASH').map((e) => e.cur);

  it('breaks off every five ticks, ahead of the climber and up the wall, and is gone as they hop off', () => {
    const g = terrain(20, 17, 'up');
    g.world.rockClimb(0);
    g.hold([], HM_CUT_IN_TICKS);
    const seen: number[] = [];
    for (let i = 0; i < 16; i++) {
      seen.push(rubble(g).length);
      g.tick();
    }
    expect(seen).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4]);
    expect(rubble(g)).toEqual([]);
    expect(g.world.rockClimbDone()).toBe(false);
    g.hold([], 8);
    expect(g.world.rockClimbDone()).toBe(true);
  });

  it('starts over the tile before the climber', () => {
    const g = terrain(20, 17, 'up');
    const [x, y, z] = g.world.view().actors[0]!.cur;
    g.world.rockClimb(0);
    g.hold([], HM_CUT_IN_TICKS);
    expect(rubble(g)).toEqual([[x, y + 32, z + 16]]);
    // The Pokémon that climbs waits there, turned to the wall.
    expect(live(g, 'ROCK_CLIMB_MOUNT').map((e) => e.facing)).toEqual(['up']);
  });
});

describe("the waterfall's splash (ov6_02248498, ov6_02248520)", () => {
  const shown = (g: Harness) => g.world.view().effects.filter((e) => e.effect.includes('WATERFALL')).map((e) => [e.effect.slice(f('FLDEFF_').length), e.tick]);

  it.each(['up', 'down'] as const)('going %s: the splash of setting off, then the water round the player until they are over', (dir) => {
    const g = terrain(5, dir === 'up' ? 4 : 2, dir, { regs: water, edit: (s) => (s.playerState = 'surf') });
    if (dir === 'up') {
      g.world.waterfall(0);
      g.hold([], HM_CUT_IN_TICKS);
    } else g.tick(['down']);
    const first = shown(g);
    expect(first).toEqual([['WATERFALL_START', expect.any(Number)]]);
    g.hold([], 30 - (first[0]![1] as number));
    expect(shown(g)).toEqual([['WATERFALL_RIDE', 0]]);
    g.hold([], 40);
    // Round the player all the way, over and over.
    expect(shown(g)).toEqual([['WATERFALL_RIDE', 40]]);
    expect(live(g, 'WATERFALL_RIDE')[0]!.cur).toEqual(g.world.view().actors[0]!.cur);
    g.settle();
    expect(shown(g)).toEqual([]);
  });
});

/** The registries with a prop on a chunk of `zone` at a tile, and tiles there set to behaviours (`name`: one the fixture has not). */
function withProp(zone: string, prop: Prop, [x, z]: readonly [number, number], tiles: readonly (readonly [x: number, z: number, source: number, name?: string])[]): Registries {
  const regs = { ...structuredClone(registries), tileBehaviors: new Map(registries.tileBehaviors), props: new Map(registries.props).set(prop.id, prop) };
  const chunk = regs.chunks.get(regs.matrices.get(regs.zones.get(f(zone))!.matrix)!.chunks[0]!)!;
  chunk.props.push({ prop: prop.id, position: [x * 16 + 8 - 256, 0, z * 16 + 8 - 256], rotation: [0, 0, 0], scale: [1, 1, 1] });
  for (const [tx, tz, source, name] of tiles) {
    if (name) regs.tileBehaviors.set(f(name), { id: f(name), sourceIndex: source, name });
    chunk.tiles[tx + tz * 32] = source;
  }
  return regs;
}
const moving = (name: string, animations: Prop['animations']): Prop => ({ ...registries.props.get(f('PROP_DOOR'))!, id: f(name), animations });
const doors = (g: Harness) => g.world.view().doors ?? [];

describe('an escalator (ov5_021D4A24)', () => {
  const ride = (prop: Prop) => {
    const regs = withProp('ROOM', prop, [20, 16], [[20, 16, 0x6a, 'ESCALATOR_FLIP_FACE'], [11, 16, 0x6a], [10, 16, 0]]);
    regs.zones.get(f('ROOM'))!.events.warps.push({ x: 20, z: 16, toZone: f('ROOM'), toWarp: 2 }, { x: 11, z: 16, toZone: f('ROOM'), toWarp: 1 });
    const g = setup(newState('ROOM', 21, 16, 'left'), { regs });
    g.hold(['left'], 9);
    return g;
  };

  it('runs under the player, who stands still on it, until its clip ends', () => {
    const g = ride(moving('PROP_ESCALATOR', { escalator: { clip: 'steps', ticks: 16 } }));
    expect(doors(g)).toEqual([{ x: 20, z: 16, anim: 'escalator', tick: expect.any(Number) }]);
    const poses = new Set<string>();
    while (doors(g).length) {
      poses.add(g.world.view().actors[0]!.anim);
      g.tick();
    }
    expect([...poses]).toEqual(['stand']);
  });

  it('a building without the prop says so and carries the player all the same', () => {
    const g = ride(moving('PROP_OTHER', undefined));
    expect(g.stubs).toContain('prop:escalator');
    g.settle();
    expect(g.state.player.x).toBe(12);
  });
});

describe('a muddy bike slope (ov5_021EE75C)', () => {
  const slope = moving('PROP_SLOPE', { 'slope-bottom': { clip: 'bottom', ticks: 20 }, 'slope-top': { clip: 'top', ticks: 20 } });
  const regs = withProp('TERRAIN', slope, [15, 21], [[15, 21, 0xda], [15, 20, 0xd9, 'BIKE_SLOPE_TOP']]);
  const onto = (from: number, dir: 'up' | 'down', z: number) => {
    const g = setup(newState('TERRAIN', 15, from, dir), { regs });
    for (let i = 0; i < 20 && g.state.player.z !== z; i++) g.tick([dir]);
    g.tick();
    return g;
  };

  it("slides the half the player comes onto, on the slope's own tile", () => {
    const g = onto(22, 'up', 21);
    expect(doors(g)).toMatchObject([{ x: 15, z: 21, anim: 'slope-bottom' }]);
    g.hold([], 30);
    expect(doors(g)).toEqual([]);
    expect(doors(onto(19, 'down', 20))).toMatchObject([{ x: 15, z: 21, anim: 'slope-top' }]);
  });

  it('is nothing a door is waited for', () => {
    const g = onto(22, 'up', 21);
    expect([doors(g).length, g.world.doorDone()]).toEqual([1, true]);
  });
});

describe('a berry plant that is drawn anew (berry_patch_graphics.c)', () => {
  it.each([
    ['seen for the first time', undefined, 'sprouted', false, false],
    ['as it was', 'sprouted', 'sprouted', false, false],
    ['planted', 'none', 'planted', true, true],
    ['grown a stage', 'sprouted', 'growing', false, true],
    ['dropped, sprouting again', 'fruit', 'sprouted', false, true],
    ['withered away', 'fruit', 'none', false, true],
    ['picked', 'fruit', 'none', true, false],
  ] as const)('%s', (_what, before, now, script, sparkle) => {
    expect(sparkles(before, now, script)).toBe(sparkle);
  });
});
