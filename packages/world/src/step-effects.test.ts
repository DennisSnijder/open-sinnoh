/** What walking leaves on the field (map_object_move.c's step hooks) and the exit mats' arrow, on the fixture TERRAIN zone. */
import { describe, expect, it } from 'vitest';
import type { Facing, GameState, SpriteGround } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { f, newState, registries, setup, type Harness } from './testing.ts';


const HOP = f('MV_HOP');
const WALK = f('MV_EAST');
const regs = { ...registries, movements: new Map(registries.movements).set(HOP, { id: HOP, steps: [{ op: 'jump_on_spot_fast_south', count: 1 }] }).set(WALK, { id: WALK, steps: [{ op: 'walk_normal_east', count: 3 }] }) };

function terrain(x: number, z: number, facing: Facing, edit: (s: GameState) => void = () => {}) {
  const s = newState('TERRAIN', x, z, facing);
  edit(s);
  return setup(s, { regs });
}

const centre = (n: number) => n * 16 + 8;
const live = (g: Harness, name: string) => g.world.view().effects.filter((e) => e.effect === f(`FLDEFF_${name}`) && e.leaver === undefined);

describe("the exit mat's arrow (ov5_021F61BC.c)", () => {
  it('shows on the tile beyond the mat while the player faces the way out', () => {
    const g = terrain(10, 12, 'right');
    g.tick();
    expect(live(g, 'WARP_ARROW')).toEqual([]);
    const south = terrain(10, 12, 'down');
    expect(live(south, 'WARP_ARROW')).toMatchObject([{ cur: [centre(10), 0, centre(13)], facing: 'down' }]);
    // Turning away hides it; it starts over when it shows again.
    south.tick(['right']);
    expect(live(south, 'WARP_ARROW')).toEqual([]);
    for (let i = 0; i < 8; i++) south.tick();
    south.tick(['down']);
    expect(live(south, 'WARP_ARROW')).toMatchObject([{ tick: 1 }]);
  });
});

describe('dust at a landing (sub_02063BB4)', () => {
  const hop = (g: Harness) => {
    g.world.applyMovement(255, HOP);
    for (let i = 0; i < 8; i++) g.tick();
  };

  it('rises for 9 ticks where a jump lands, over a ledge and on the spot', () => {
    const g = setup(newState('ROUTE_W', 13, 13, 'down'), { regs });
    // Into the ledge, then the jump of two tiles.
    while (live(g, 'LANDING_DUST').length === 0 && g.state.tick < 100) g.tick(['down']);
    expect(live(g, 'LANDING_DUST')).toMatchObject([{ cur: [centre(13), 0, centre(15)], tick: 1 }]);
    const spot = terrain(16, 12, 'down');
    hop(spot);
    expect(live(spot, 'LANDING_DUST')).toMatchObject([{ cur: [centre(16), 0, centre(12)], tick: 1 }]);
    for (let i = 0; i < 8; i++) spot.tick();
    expect(live(spot, 'LANDING_DUST')).toEqual([]);
  });

  it('does not rise from shallow water, ice, mud or snow', () => {
    for (const [x, z] of [[13, 2], [22, 3], [12, 9], [14, 9], [14, 7]] as const) {
      const g = terrain(x, z, 'right');
      hop(g);
      expect(live(g, 'LANDING_DUST'), `${x},${z}`).toEqual([]);
    }
  });
});

describe('splashes and ripples for everyone who walks (sub_0206363C, sub_0206375C)', () => {
  /** An object at x/z on TERRAIN, the player away from it. */
  const walker = (x: number, z: number) => {
    const zone = registries.zones.get(f('TERRAIN'))!;
    const object = { ...registries.zones.get(f('ROUTE_E'))!.events.objects[0]!, localId: 30, x, z, movementType: 0, trainerType: 0 };
    const zones = new Map(registries.zones).set(zone.id, { ...zone, events: { ...zone.events, objects: [object] } });
    return setup(newState('TERRAIN', 16, 5, 'down'), { regs: { ...regs, zones } });
  };

  it('a puddle splashes under an object as it steps in and as it leaves; its ripple goes with it and ends ashore', () => {
    const g = walker(11, 2);
    g.world.applyMovement(30, WALK);
    const seen: Record<string, number>[] = [];
    for (let i = 0; i < 24; i++) {
      g.tick();
      seen.push({ splash: live(g, 'SPLASH').length, ripple: live(g, 'RIPPLE').length });
    }
    // In at tick 8, out at tick 9; onto the shallow water at 9 and off it at 17.
    expect(seen[7]).toEqual({ splash: 1, ripple: 0 });
    expect(seen[9]).toEqual({ splash: 2, ripple: 1 });
    expect(seen[14]!.ripple).toBe(1);
    expect(seen[23]).toEqual({ splash: 0, ripple: 0 });
  });

  it('an object put down in shallow water ripples until it is removed', () => {
    const g = walker(13, 2);
    expect(live(g, 'RIPPLE')).toMatchObject([{ cur: [centre(13), 0, centre(2)] }]);
    g.world.removeObject(30);
    g.tick();
    expect(live(g, 'RIPPLE')).toEqual([]);
  });

  it('mud splatters under an object', () => {
    const g = walker(11, 9);
    g.world.applyMovement(30, WALK);
    for (let i = 0; i < 8; i++) g.tick();
    expect(live(g, 'MUD')).toMatchObject([{ cur: [centre(12), 0, centre(9)] }]);
  });
});

describe('tracks (ov5_021F1CC8.c Unk_ov5_022003C4)', () => {
  const pieces = ['VERTICAL', 'HORIZONTAL', 'UP_LEFT', 'UP_RIGHT', 'DOWN_LEFT', 'DOWN_RIGHT'];
  const tracks = ['SAND', 'SNOW'].flatMap((g) => [...['UP', 'DOWN', 'LEFT', 'RIGHT'].map((d) => `FOOTPRINT_${g}_${d}`), ...pieces.map((p) => `TRACK_${g}_${p}`)]);
  const fieldEffects = new Map(registries.fieldEffects);
  const one = fieldEffects.get(f('FLDEFF_TRACKS'))!;
  fieldEffects.delete(one.id);
  for (const name of tracks) fieldEffects.set(f(name), { ...one, id: f(name), name });
  const left = (g: Harness) => g.world.view().effects.map((e) => String(e.effect).replace('fixture:', ''));

  it('the Bicycle turns a corner in sand and a walker turns one in a snow trench; footprints and straight tracks do not', () => {
    const ride = setup({ ...newState('TERRAIN', 12, 4, 'right'), playerState: 'cycle' }, { regs: { ...regs, fieldEffects } });
    const until = (g: Harness, x: number, held: 'right' | 'down') => {
      for (let i = 0; i < 60 && (held === 'right' ? g.state.player.x : g.state.player.z) < x; i++) g.tick([held]);
    };
    until(ride, 13, 'right');
    until(ride, 5, 'down');
    expect(left(ride)).toContain('TRACK_SAND_HORIZONTAL');
    expect(left(ride)).toContain('TRACK_SAND_UP_RIGHT');
    const walk = setup(newState('TERRAIN', 12, 4, 'right'), { regs: { ...regs, fieldEffects } });
    until(walk, 13, 'right');
    until(walk, 5, 'down');
    expect(left(walk)).toEqual(['FOOTPRINT_SAND_RIGHT', 'FOOTPRINT_SAND_DOWN']);
    const snow = setup(newState('TERRAIN', 13, 7, 'right'), { regs: { ...regs, fieldEffects } });
    until(snow, 14, 'right');
    until(snow, 8, 'down');
    expect(left(snow)).toEqual(['FOOTPRINT_SNOW_RIGHT', 'TRACK_SNOW_UP_RIGHT']);
  });

  it("an object leaves its sprite's own tracks, and none without them", () => {
    const zone = registries.zones.get(f('TERRAIN'))!;
    const object = { ...registries.zones.get(f('ROUTE_E'))!.events.objects[0]!, localId: 30, x: 11, z: 4, movementType: 0, trainerType: 0 };
    const zones = new Map(registries.zones).set(zone.id, { ...zone, events: { ...zone.events, objects: [object] } });
    const walked = (ground?: SpriteGround) => {
      const sprite = registries.sprites.get(object.sprite as Id)!;
      const sprites = new Map(registries.sprites).set(sprite.id, { ...sprite, ...(ground ? { ground } : {}) });
      const one = setup(newState('TERRAIN', 16, 5, 'down'), { regs: { ...regs, fieldEffects, zones, sprites } });
      one.world.applyMovement(30, WALK);
      for (let i = 0; i < 24; i++) one.tick();
      return left(one).filter((e) => e.includes('SAND'));
    };
    expect(walked({ shadow: true, reflection: true, tracks: 'footprints' })).toEqual(['FOOTPRINT_SAND_RIGHT', 'FOOTPRINT_SAND_RIGHT']);
    expect(walked({ shadow: true, reflection: true, tracks: 'bike' })).toEqual(['TRACK_SAND_HORIZONTAL', 'TRACK_SAND_HORIZONTAL']);
    expect(walked({ shadow: false, reflection: false, tracks: 'none' })).toEqual([]);
    expect(walked()).toEqual([]);
  });
});
