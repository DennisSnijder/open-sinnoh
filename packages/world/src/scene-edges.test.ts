import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import type { Chunk, Facing, FieldView, GameState } from '@opensinnoh/contracts';
import { LEAVE_TICKS } from './scene-edges.ts';
import { f, newState, registries, setup, type Harness } from './testing.ts';

const moves = (name: string, ...steps: [string, number][]) => ({ id: f(name), steps: steps.map(([op, count]) => ({ op, count })) });
const LIST = [moves('EAST', ['walk_normal_east', 2]), moves('WEST_FAST', ['walk_fast_west', 2]), moves('NORTH', ['walk_normal_north', 1]), moves('SOUTH', ['walk_normal_south', 1]), moves('IN', ['walk_normal_west', 3], ['walk_normal_north', 2]), moves('TURN', ['face_south', 1]), moves('HOP', ['jump_near_fast_east', 1])];
const regs = { ...registries, movements: new Map([...registries.movements, ...LIST.map((m) => [m.id, m] as [Id, typeof m])]) };
/** ROUTE_E, open from x 32 to 62, the player at its north; its helper (object 6) put on x/z. */
function scene(x: number, z: number, facing: Facing = 'down', use = regs): Harness {
  const g = setup(newState('ROUTE_E', 48, 4, 'up'), { regs: use });
  g.world.switchMovementType(6, 0);
  g.world.setPositionLive(6, x, z, facing);
  g.hold([], 20);
  return g;
}
const walks = (g: Harness, move: string) => {
  g.world.applyMovement(6, f(move));
  for (let i = 0; i < 100 && !g.world.movementDone(6); i++) g.tick();
};
const tile = (at: readonly number[]) => [(at[0]! - 8) / 16, (at[2]! - 8) / 16];
const leaving = (v: FieldView) => v.leaving?.map((l) => ({ at: tile(l.actor.cur), fade: l.fade, anim: l.actor.anim })) ?? [];
/** The leaver on every tick until it is gone. */
function leave(g: Harness): ReturnType<typeof leaving> {
  const out = [];
  for (let i = 0; i < 400; i++) {
    const l = leaving(g.world.view())[0];
    if (!l) return out;
    out.push(l);
    g.tick();
  }
  throw new Error('still there');
}

describe('who leaves a scene (FieldView.leaving)', () => {
  it('walks on the way they went at their pace, and has faded out where they have to stop', () => {
    const g = scene(50, 28);
    walks(g, 'EAST');
    g.world.removeObject(6);
    expect(g.world.view().actors.some((a) => a.localId === 6)).toBe(false);
    const seen = leave(g);
    expect(seen[0]).toMatchObject({ at: [52, 28], fade: 1 });
    expect(seen[4]).toMatchObject({ at: [52.5, 28], fade: 1, anim: 'walk' });
    expect(seen[8]).toMatchObject({ at: [53, 28], fade: 1 });
    // The wall is at 63: the last of them is seen on the way to 62.
    expect(seen).toHaveLength(80);
    expect(seen.at(-1)!.at[0]).toBeCloseTo(62 - 1 / 8);
    expect(seen.at(-1)!.fade).toBeCloseTo(1 / LEAVE_TICKS);
    expect(seen.filter((l) => l.fade < 1)).toHaveLength(LEAVE_TICKS - 1);
    expect(seen.every((l, i) => !i || l.at[0]! > seen[i - 1]!.at[0]!)).toBe(true);
  });

  it('fades where they are when they stood there, had turned away or cannot walk on', () => {
    for (const [move, facing] of [[null, 'right'], ['TURN', 'right'], ['HOP', 'right']] as const) {
      const g = scene(50, 28, facing);
      if (move) walks(g, move === 'TURN' ? 'EAST' : move);
      if (move === 'TURN') walks(g, move);
      const at = tile(g.world.view().actors.find((a) => a.localId === 6)!.cur);
      g.world.removeObject(6);
      const seen = leave(g);
      expect(seen).toHaveLength(LEAVE_TICKS);
      expect(seen.every((l) => l.at.join() === at.join() && l.anim === 'stand'), String(move)).toBe(true);
    }
    const g = scene(60, 28);
    walks(g, 'EAST');
    g.world.removeObject(6);
    expect(leave(g).map((l) => l.at[0])).toEqual(Array(LEAVE_TICKS).fill(62));
  });

  it('stops short of someone in the way, and is gone before they meet the player', () => {
    const g = scene(50, 28);
    g.world.setPositionLive(3, 56, 28, 'left');
    walks(g, 'EAST');
    g.world.removeObject(6);
    expect(Math.max(...leave(g).map((l) => l.at[0]!))).toBeLessThan(55);
    const h = scene(54, 4);
    walks(h, 'WEST_FAST');
    h.world.removeObject(6);
    expect(Math.min(...leave(h).map((l) => l.at[0]!))).toBeGreaterThan(48);
  });

  it('the world goes on as if they were gone: the same state on every tick, nobody in the way, nobody to talk to', () => {
    const play = (looked: boolean) => {
      const states: GameState[] = [];
      const g = setup(newState('ROUTE_E', 48, 20, 'down'), { regs });
      g.world.setPositionLive(6, 48, 21, 'down');
      g.world.removeObject(6);
      // Into the tile they fade on, and an A press at it on the way.
      for (let i = 0; i < 12; i++) {
        if (looked) expect(g.world.view().leaving !== undefined).toBe(i < LEAVE_TICKS);
        g.tick(i === 0 ? ['a'] : ['down']);
        states.push(structuredClone(g.state));
      }
      expect(g.scripts.starts).toEqual([]);
      return states;
    };
    const states = play(true);
    expect(states.at(-1)!.player.z).toBeGreaterThan(20);
    expect(states.every((s) => s.objects.every((o) => o.localId !== 6))).toBe(true);
    expect(play(false)).toEqual(states);
  });

  it('fades at once when they are there again nearby, and none is kept on a closed screen or over a map load', () => {
    const g = scene(44, 28);
    walks(g, 'EAST');
    g.world.removeObject(6);
    g.hold([], 4);
    g.world.addObject(6);
    expect(leave(g)).toHaveLength(LEAVE_TICKS - 1);
    // Further away they walk on: nobody sees both.
    const far = scene(53, 28);
    walks(far, 'EAST');
    far.world.removeObject(6);
    far.world.addObject(6);
    expect(leave(far).at(-1)!.at[0]).toBeGreaterThan(61);
    g.world.removeObject(6);
    expect(g.world.view().leaving).toHaveLength(1);
    g.world.enter('load');
    expect(g.world.view().leaving).toBeUndefined();

    const dark = scene(50, 28);
    dark.world.fade('out', 1, 'black');
    for (let i = 0; i < 10 && !dark.world.fadeDone(); i++) dark.tick();
    dark.world.removeObject(6);
    expect(dark.world.view().leaving).toBeUndefined();
  });

  it('walks on over stairs', () => {
    // Twelve units down a tile, going south.
    const id = regs.matrices.get(regs.zones.get(f('ROUTE_E'))!.matrix)!.chunks[1]!;
    const chunk = structuredClone(regs.chunks.get(id)!);
    chunk.terrain.normals = [[0, 1, 0.75]];
    const g = scene(50, 10, 'down', { ...regs, chunks: new Map(regs.chunks).set(id, chunk) });
    walks(g, 'SOUTH');
    g.world.removeObject(6);
    expect(leave(g).at(-1)!.at[1]).toBeGreaterThan(29);
  });

  it('a script that puts someone elsewhere has them leave the one place and arrive at the other', () => {
    const g = scene(50, 28);
    walks(g, 'EAST');
    g.world.setPositionLive(6, 40, 10, 'up');
    const live = g.world.view().actors.find((a) => a.localId === 6)!;
    expect([tile(live.cur), live.arrival]).toEqual([[40, 10], { ticks: 0 }]);
    const seen = leave(g);
    expect(seen[0]!.at).toEqual([52, 28]);
    expect(seen.at(-1)!.at[0]).toBeGreaterThan(61);
    // Turned where they stand, they stay.
    g.world.setPositionLive(6, 40, 10, 'left');
    expect(g.world.view().leaving).toBeUndefined();
  });

  describe('whose way is blocked (wayOut)', () => {
    /** ROUTE_E with its tiles in the boxes [x, z, x, z] blocked and warps on `ways`. */
    const land = (walls: readonly number[][], ways: readonly { x: number; z: number; behaviour: string; to: string }[] = []) => {
      const zone = structuredClone(regs.zones.get(f('ROUTE_E'))!);
      const id = regs.matrices.get(zone.matrix)!.chunks[1]!;
      const chunk = structuredClone(regs.chunks.get(id)!) as Chunk;
      const at = (x: number, z: number) => x - 32 + z * 32;
      for (const [x0, z0, x1, z1] of walls as [number, number, number, number][]) for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) chunk.tiles[at(x, z)] = 0x8000;
      for (const { x, z, behaviour, to } of ways) {
        chunk.tiles[at(x, z)] = [...regs.tileBehaviors.values()].find((b) => b.name === behaviour)!.sourceIndex | (behaviour === 'DOOR' ? 0x8000 : 0);
        zone.events.warps.push({ x, z, toZone: f(to), toWarp: 0 });
      }
      return { ...regs, zones: new Map(regs.zones).set(zone.id, zone), chunks: new Map(regs.chunks).set(id, chunk) };
    };
    /** The helper comes to x/z with `move`, with nobody about who looks the same, and is removed. */
    const gone = (x: number, z: number, move: string, use: typeof regs) => {
      const g = scene(x, z, 'down', use);
      for (const twin of [5, 7]) g.world.setPositionLive(twin, 33, 30, 'down');
      g.hold([], 100);
      walks(g, move);
      g.world.removeObject(6);
      return leave(g);
    };
    /** The tiles they came by. */
    const went = (seen: ReturnType<typeof leave>) => {
      return [...new Set(seen.map((l) => l.at).filter((at) => at.every(Number.isInteger)).map(String))];
    };

    it('turns where the road does, once, and is out of sight before they fade', () => {
      // East of the player (48, 4) a wall at 62: south is the way out of a wide picture.
      const seen = gone(56, 6, 'EAST', land([[62, 0, 62, 31]]));
      const tiles = went(seen);
      expect(tiles.slice(0, 2)).toEqual(['58,6', '59,6']);
      const turned = tiles.findIndex((t) => !t.endsWith(',6'));
      expect(tiles.slice(0, turned).every((t) => t.endsWith(',6'))).toBe(true);
      expect(new Set(tiles.slice(turned).map((t) => t.split(',')[0])).size).toBe(1);
      expect(seen.find((l) => l.fade < 1)!.at[1]).toBeGreaterThan(12);
      // At the pace they had, all the way.
      expect(seen.every((l, i) => !i || Math.abs(Math.hypot(l.at[0]! - seen[i - 1]!.at[0]!, l.at[1]! - seen[i - 1]!.at[1]!) - 1 / 8) < 1e-6)).toBe(true);
    });

    it('takes the door the road leads to, but nobody’s house', () => {
      const pocket = [[57, 0, 62, 4], [61, 5, 62, 31], [57, 8, 60, 8]];
      const door = (to: string) => land(pocket, [{ x: 60, z: 4, behaviour: 'DOOR', to }]);
      const seen = gone(56, 6, 'EAST', door('ROOM'));
      expect(went(seen).slice(-2)).toEqual(['60,6', '60,5']);
      expect(seen.at(-1)!.at[1]).toBeCloseTo(4 + 1 / 8);
      expect(seen.at(-1)!.fade).toBeCloseTo(1 / LEAVE_TICKS);
      const house = gone(56, 6, 'EAST', door('OLD_HOUSE'));
      expect(went(house).at(-1)).not.toBe('60,5');
    });

    it('takes the stairs and mats they come to', () => {
      const seen = gone(56, 6, 'EAST', land([[57, 0, 62, 5], [61, 6, 62, 31], [57, 9, 60, 9]], [{ x: 60, z: 8, behaviour: 'WARP_ENTRANCE_SOUTH', to: 'ROOM' }]));
      expect(went(seen)).toContain('60,7');
      expect(seen.at(-1)!.at[1]).toBeGreaterThan(7.5);
    });

    it('fades where the way ends when there is no way out, or only back, or past the player', () => {
      const dead = gone(56, 6, 'EAST', land([[57, 0, 62, 5], [60, 6, 62, 6], [57, 7, 62, 7]]));
      expect(went(dead)).toEqual(['58,6', '59,6']);
      // Only the DS's own picture is open to them.
      const past = gone(56, 6, 'EAST', land([[57, 0, 62, 5], [60, 6, 62, 31], [32, 7, 59, 7]]));
      expect(went(past)).toEqual(['58,6', '59,6']);
    });

    it('goes straight on and fades while someone who looks the same is there', () => {
      const g = scene(56, 6, 'down', land([[61, 0, 61, 31]]));
      walks(g, 'EAST');
      g.world.removeObject(6);
      expect(went(leave(g)).every((t) => t.endsWith(',6'))).toBe(true);
    });
  });

  it('takes their grass along, marked as theirs', () => {
    const g = setup(newState('ROUTE_E', 34, 6, 'up'), { regs });
    g.world.switchMovementType(6, 0);
    g.world.setPositionLive(6, 6, 9, 'up');
    walks(g, 'NORTH');
    g.hold([], 20);
    g.world.removeObject(6);
    const { key } = g.world.view().leaving![0]!;
    const marks = new Set<number | undefined>();
    for (let i = 0; i < 60; i++) {
      for (const e of g.world.view().effects) marks.add(e.leaver);
      g.tick();
    }
    expect([...marks]).toEqual([key]);
  });
});

describe('who comes into a scene (ActorView.arrival)', () => {
  const arrival = (g: Harness) => g.world.view().actors.find((a) => a.localId === 6)?.arrival;
  /** Object 6 of ROUTE_E stands at (36, 24), four tiles from the map's west part. */
  const added = () => {
    const g = setup(newState('ROUTE_E', 48, 4, 'up'), { regs });
    g.world.removeObject(6);
    g.hold([], 20);
    g.world.addObject(6);
    return g;
  };

  it('tells its first walk in one direction and the free tiles behind its place, until that walk is over', () => {
    const g = added();
    expect(arrival(g)).toEqual({ ticks: 0 });
    g.tick();
    g.world.applyMovement(6, f('IN'));
    g.tick();
    expect(arrival(g)).toEqual({ ticks: 2, walk: { dir: 'left', tiles: 3, ticks: 24, done: 1, behind: 3 } });
    g.hold([], 23);
    expect(arrival(g)).toMatchObject({ walk: { done: 24 } });
    g.tick();
    expect(arrival(g)).toBeUndefined();
  });

  it('counts only tiles someone could have come over', () => {
    const g = setup(newState('ROUTE_E', 48, 4, 'up'), { regs });
    g.world.removeObject(6);
    g.world.setPositionLive(3, 39, 24, 'left');
    g.world.addObject(6);
    g.world.applyMovement(6, f('IN'));
    g.tick();
    expect(arrival(g)!.walk!.behind).toBe(2);
  });

  it('one who does not walk at once just stands there', () => {
    const g = added();
    const seen = [];
    for (let i = 0; i < 40; i++) {
      seen.push(arrival(g));
      g.tick();
    }
    expect(seen.filter(Boolean)).toHaveLength(17);
    expect(seen.every((a) => !a?.walk)).toBe(true);
    g.world.applyMovement(6, f('IN'));
    g.tick();
    expect(arrival(g)).toBeUndefined();
  });
});
