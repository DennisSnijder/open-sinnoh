/** "Walk through walls" and "No wild Pokémon" on the fixture maps (layouts: tools/fixtures/build-fixture-pack.ts). */
import { describe, expect, it } from 'vitest';
import type { FollowerSprite, Cheats, Facing, GameState, Registries } from '@opensinnoh/contracts';
import { f, mon, newState, pos, registries, setup } from './testing.ts';
import { PARTY_FOLLOWER_LOCALID } from './party-follower.ts';

const cheats = (c: Partial<Cheats> = {}): Cheats => ({ on: true, since: '2009-03-22', ...c });
const WALLS = cheats({ walls: true });
function at(zone: string, x: number, z: number, facing: Facing, c?: Cheats, edit: (s: GameState) => void = () => {}, regs: Registries = registries, entry: 'arrival' | 'load' = 'arrival') {
  const s = newState(zone, x, z, facing);
  if (c) s.cheats = { ...c };
  edit(s);
  return setup(s, { regs, entry });
}
const xz = (s: GameState) => [s.player.x, s.player.z];

describe('walk through walls', () => {
  it('off, also with the other cheats or the main switch off, a wall stops the player', () => {
    for (const c of [undefined, cheats({ noWild: true, catch: true, shiny: true, exp: 4 }), { ...WALLS, on: false }]) {
      const g = at('TERRAIN', 15, 14, 'up', c);
      g.hold(['up'], 32);
      expect(xz(g.state)).toEqual([15, 14]);
      expect(g.world.view().actors.some((a) => a.onTop)).toBe(false);
    }
  });
  it('on, the player goes through it, a tile each 8 ticks, and is drawn on top only while in it', () => {
    const g = at('TERRAIN', 15, 14, 'up', WALLS);
    g.hold(['up'], 8);
    expect(xz(g.state)).toEqual([15, 13]);
    expect(g.world.view().actors[0]!.onTop).toBe(true);
    g.hold(['up'], 16);
    expect(xz(g.state)).toEqual([15, 11]);
    g.hold([], 8);
    expect(g.world.view().actors[0]!.onTop).toBeUndefined();
  });
  it('through a person too', () => {
    const [person] = registries.zones.get(f('ROUTE_E'))!.events.objects;
    const run = (c?: Cheats) => {
      const g = at('ROUTE_E', person!.x, person!.z + 1, 'up', c);
      g.scripts.hold = false;
      g.hold(['up'], 24);
      return g.state.player.z;
    };
    expect(run()).toBe(person!.z + 1);
    expect(run(WALLS)).toBeLessThan(person!.z);
  });
  it('a ledge is jumped as ever, on the same ticks', () => {
    const run = (c?: Cheats) => {
      const g = at('ROUTE_W', 14, 13, 'down', c);
      return Array.from({ length: 30 }, () => (g.hold(['down'], 1), [...xz(g.state), !!g.world.view().actors[0]!.jump, !!g.world.view().actors[0]!.onTop]));
    };
    const ways = run();
    expect(ways.some(([, , jumps]) => jumps)).toBe(true);
    // Over the ledge itself (z 14, solid from above) and down behind it.
    expect(run(WALLS).map(([x, z, jumps]) => [x, z, jumps])).toEqual(ways.map(([x, z, jumps]) => [x, z, jumps]));
  });
  it('water still stops who walks, and the land ends where it ends', () => {
    const g = at('TERRAIN', 10, 5, 'left', WALLS);
    g.hold(['left'], 32);
    expect(xz(g.state)).toEqual([10, 5]);
    const edge = at('TERRAIN', 1, 28, 'left', WALLS);
    edge.hold(['left'], 80);
    expect(xz(edge.state)).toEqual([0, 28]);
    edge.hold(['up'], 16);
    expect(xz(edge.state)).toEqual([0, 26]);
  });
  it('the land that fills the gaps between zones is an edge as well', () => {
    const matrix = registries.matrices.get(f('MATRIX_ROUTE'))!;
    const filler = f('MAP_HEADER_EVERYWHERE');
    const regs = {
      ...registries,
      zones: new Map([...registries.zones, [filler, { ...registries.zones.get(f('ROUTE_E'))!, id: filler }]]),
      matrices: new Map([...registries.matrices, [matrix.id, { ...matrix, zones: [f('ROUTE_W'), filler] }]]),
    };
    const go = (r: Registries) => {
      const g = at('ROUTE_W', 30, 16, 'right', WALLS, () => {}, r);
      g.hold(['right'], 60);
      return g.state.player.x;
    };
    expect(go(registries)).toBeGreaterThan(32);
    expect(go(regs)).toBe(31);
  });
  it('a game saved in a wall goes on there, and turned off the player is free to leave it', () => {
    const g = at('TERRAIN', 15, 13, 'up', WALLS, () => {}, registries, 'load');
    expect(pos(g.state)).toEqual([f('TERRAIN'), 15, 13, 'up']);
    g.state.cheats!.on = false;
    g.hold(['up'], 8);
    g.settle();
    expect(xz(g.state)).toEqual([15, 12]);
    g.hold(['down'], 40);
    expect(xz(g.state)).toEqual([15, 12]);
  });
  it('who follows comes along and is lifted with the player, on every tile of the way', () => {
    const sprite: FollowerSprite = { id: f('FOLLOWER_MOSSLET'), species: f('SPECIES_MOSSLET'), form: 0, sprite: f('SPRITE_HELPER'), size: 'small', animation: 'walk' };
    const g = at('TERRAIN', 15, 15, 'up', WALLS, (s) => void (s.party = [mon('SPECIES_MOSSLET', 5)]), { ...registries, followers: new Map([[sprite.id, sprite]]) });
    const lifted: number[] = [];
    for (let i = 0; i < 48; i++) {
      g.tick(['up']);
      const [player, pet] = [g.world.view().actors[0]!, g.world.view().actors.find((a) => a.localId === PARTY_FOLLOWER_LOCALID)!];
      expect(!!pet.onTop).toBe(!!player.onTop);
      if (player.onTop) lifted.push(g.state.player.z);
    }
    expect(g.state.partyFollower).toMatchObject({ x: 15, z: g.state.player.z + 1 });
    // From the player's step into the wall (13) until the follower has left it.
    expect([lifted[0], lifted.at(-1)]).toEqual([13, 11]);
  });
});

describe('no wild Pokémon', () => {
  const walk = (c?: Cheats) => {
    const g = at('ROUTE_W', 4, 6, 'right', c, (s) => void (s.party = [mon('SPECIES_MOSSLET', 5)]));
    for (let i = 0; i < 3000; i++) g.tick([Math.floor(i / 40) % 2 ? 'left' : 'right']);
    return g.battles.length;
  };
  it('the grass gives battles, and none with the cheat', () => {
    expect(walk()).toBeGreaterThan(0);
    expect(walk(cheats({ walls: true, catch: true, shiny: true }))).toBeGreaterThan(0);
    expect(walk(cheats({ noWild: true }))).toBe(0);
    expect(walk({ ...cheats({ noWild: true }), on: false })).toBeGreaterThan(0);
  });
});
