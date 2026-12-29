/** A search over a region's tiles, for the ROM tests: where a player with every field move can get to, whatever the story says. */
import type { Registries, Zone } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { isSurfable, MapGrid } from '@opensinnoh/world';
import { spawnPoint } from '../packages/cli/src/sweep.ts';
import { blocksMovement, canRockClimb } from '../packages/world/src/behaviours.ts';

/** Whether the search takes to the water, with Whirlpool over the whirlpools too, and with Waterfall up and down the falls (and Rock Climb over the rocks) as well. */
type Surf = boolean | 'whirlpools' | 'waterfalls';
const STEPS = [[0, -1, 'JUMP_NORTH', 'up', 'down'], [0, 1, 'JUMP_SOUTH', 'down', 'up'], [-1, 0, 'JUMP_WEST', 'left', 'right'], [1, 0, 'JUMP_EAST', 'right', 'left']] as const;

export interface Region {
  /** A zone on the region's big map. */
  main: string;
  /** The tile the search begins at, on that map. */
  home: readonly [x: number, z: number];
  /** Zones that a ship, a lift or a scene takes the player to: the search begins at their first warps too. */
  taken?: readonly string[];
  /** The labels of coord events and of people whose tiles are walls. */
  shut?: (label: string) => boolean;
  /** Tiles (`space|x|z`) whose script takes the player to another one. */
  falls?: Readonly<Record<string, string>>;
}
export type Walk = ReturnType<typeof regionWalk>;

/** Every tree, boulder and person is gone. A tile is `space|x|z|height`: `main` for the zones on the region's big map, the matrix for zones that share another (the Great Marsh), else the zone's id. */
export function regionWalk(registries: Registries, { main: town, home, taken = [], shut = () => false, falls = {} }: Region) {
  const main = registries.zones.get(town as Id)!.matrix;
  const spaceOf = (z: Zone) => (z.matrix === main ? 'main' : registries.matrices.get(z.matrix)!.zones ? z.matrix : z.id);
  const load = (name: string) => {
    const zones = [...registries.zones.values()].filter((z) => spaceOf(z) === name);
    const people = zones.flatMap((z) => z.events.objects.filter((o) => o.label && shut(o.label)).map((o) => ({ ...o, width: 1, length: 1 })));
    const edges = new Set([...zones.flatMap((z) => z.events.coords.filter((c) => shut(c.label))), ...people]
      .flatMap((c) => Array.from({ length: c.width * c.length }, (_, i) => `${c.x + (i % c.width)},${c.z + Math.floor(i / c.width)}`)));
    const matrix = registries.matrices.get(zones[0]!.matrix)!;
    const grid = new MapGrid(registries, matrix);
    const zoneAt = (x: number, z: number) => {
      if (!matrix.zones) return name;
      const cell = grid.cell(x, z);
      return cell === null ? null : (matrix.zones[cell] ?? null);
    };
    return { grid, edges, zoneAt, warps: new Map(zones.flatMap((z) => z.events.warps).map((w) => [`${w.x},${w.z}`, w])) };
  };
  const spaces = new Map<string, ReturnType<typeof load>>();
  const space = (name: string) => spaces.get(name) ?? (spaces.set(name, load(name)), spaces.get(name)!);
  /** A tile with its height, the plate nearest to where the player stands. */
  const tileAt = (name: string, x: number, z: number, from: number) => `${name}|${x}|${z}|${Math.round(space(name).grid.heightAt(x * 16 + 8, z * 16 + 8, from))}`;
  const next = (tile: string, surf: Surf): string[] => {
    const [name, x, z, y] = [tile.split('|')[0]!, +tile.split('|')[1]!, +tile.split('|')[2]!, +tile.split('|')[3]!];
    const { grid, edges, zoneAt, warps } = space(name);
    const fall = falls[`${name}|${x}|${z}`]?.split('|');
    if (fall) return [tileAt(fall[0]!, +fall[1]!, +fall[2]!, 0)];
    const out: string[] = [];
    const warp = warps.get(`${x},${z}`);
    const to = warp && warp.toZone !== 'dynamic' ? registries.zones.get(warp.toZone) : undefined;
    const door = to?.events.warps[warp!.toWarp];
    if (door) out.push(tileAt(spaceOf(to!), door.x, door.z, 0));
    const here = grid.behaviour(x, z);
    for (const [dx, dz, jump, dir, back] of STEPS) {
      const [nx, nz] = [x + dx, z + dz];
      if (zoneAt(nx, nz) === null) continue;
      const b = grid.behaviour(nx, nz);
      // A low wall on either side of the step.
      if (blocksMovement(here, dir) || blocksMovement(b, back)) continue;
      if (b.startsWith('JUMP_')) {
        if (b === jump) out.push(tileAt(name, nx + dx, nz + dz, y));
        continue;
      }
      // Waterfall: two tiles up or down, up to the top of Tohjo Falls over the way behind them.
      if (b === 'WATERFALL') {
        const top = dz < 0 && grid.behaviour(nx, nz + dz) === 'FALLS_BRINK';
        if (surf === 'waterfalls' && dx === 0) out.push(tileAt(name, nx, nz + dz, top ? 1e9 : y));
        continue;
      }
      if (surf === 'waterfalls' && canRockClimb(b, dir)) {
        let [cx, cz] = [nx, nz];
        while (canRockClimb(grid.behaviour(cx, cz), dir)) [cx, cz] = [cx + dx, cz + dz];
        out.push(tileAt(name, cx, cz, y));
        continue;
      }
      // Blackthorn Gym's lava: a gondola may lie there (johto-ring.rom.test.ts rides them).
      if ((b === 'WHIRLPOOL' && (surf === 'whirlpools' || surf === 'waterfalls')) || (b === 'MAGMA' && name === 'hgss:MAP_BLACKTHORN_GYM')) {
        out.push(tileAt(name, nx, nz, y));
        continue;
      }
      if ((grid.blocked(nx, nz) && !warps.has(`${nx},${nz}`)) || edges.has(`${nx},${nz}`) || (!surf && isSurfable(b))) continue;
      // A step of 20 units or more is a wall.
      const to = tileAt(name, nx, nz, y);
      if (Math.abs(+to.split('|')[3]! - y) < 20) out.push(to);
    }
    return out;
  };
  /** Every tile reached from home, on foot or also over water. */
  const flood = (surf: Surf, ways = (tile: string) => next(tile, surf)) => {
    const starts = taken.map((id) => {
      const zone = registries.zones.get(id as Id)!;
      const { x, z } = spawnPoint(zone, registries.matrices.get(zone.matrix)!, registries);
      return tileAt(spaceOf(zone), x, z, 0);
    });
    const seen = new Set([tileAt('main', ...home, 0), ...starts]);
    for (const tile of seen) for (const n of ways(tile)) seen.add(n);
    return seen;
  };
  const zonesOf = (tiles: Iterable<string>) =>
    new Set([...tiles].map((t) => {
      const [name, x, z] = t.split('|');
      return String(space(name!).zoneAt(+x!, +z!));
    }));
  /** The tiles of `reached` with no way back to where the search began (the lifts' cabins aside, whose door is dynamic). */
  const stranded = (reached: Set<string>, surf: Surf) => {
    const back = new Map<string, string[]>();
    for (const tile of reached) for (const n of next(tile, surf)) (back.get(n) ?? back.set(n, []).get(n)!).push(tile);
    const home = flood(surf, (t) => back.get(t) ?? []);
    return [...reached].filter((t) => !home.has(t) && !/ELEVATOR/.test(t));
  };
  return { flood, zonesOf, stranded, space, spaceOf, next };
}
