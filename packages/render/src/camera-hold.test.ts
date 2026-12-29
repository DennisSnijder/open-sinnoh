import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { MapGrid } from '@opensinnoh/world';
import { CameraHold, type HoldLens, type LandIn } from './camera-hold.ts';

const TILE = 16;
const DS = { pitch: 59.05, distance: 666.92, tan: Math.tan((16.18 / 2) * (Math.PI / 180)), above: 0, far: true };
const phone: HoldLens = { ...DS, width: 256, height: 416 };
const wide: HoldLens = { ...DS, width: 341, height: 192 };
const angled: HoldLens = { ...phone, pitch: 38, distance: DS.distance / 1.37, tan: DS.tan * 1.37, far: false };
const whole: LandIn = () => ({ minX: 0, maxX: 512, minZ: 0, maxZ: 512 });

/** A level map: `rows` of cells, a space where there is none. Its outer `border` tiles are blocked. */
function map(rows: string[], height = 0, border = 6): MapGrid {
  const [width, depth] = [rows[0]!.length, rows.length];
  const chunks = rows.flatMap((r) => [...r].map((c) => (c === ' ' ? null : 't:chunk')));
  const cell = (x: number, z: number) => (x < 0 || z < 0 || x >= width * 32 || z >= depth * 32 ? null : Math.floor(z / 32) * width + Math.floor(x / 32));
  return {
    matrix: { id: 't:m', width, height: depth, chunks },
    offset: { x: 0, z: 0 },
    cell,
    blocked: (x: number, z: number) => [[0, 0], [border, 0], [-border, 0], [0, border], [0, -border]].some(([dx, dz]) => { const c = cell(x + dx!, z + dz!); return c === null || !chunks[c]; }),
    heightAt: () => height,
    terrainHeight: () => height,
  } as unknown as MapGrid;
}
const at = (x: number, z: number) => new THREE.Vector3((x + 0.5) * TILE, 0, (z + 0.5) * TILE);
const hold = (grid: MapGrid, x: number, z: number, lens = phone, land = whole) => new CameraHold().at(at(x, z), lens, grid, land, 0);

/** What a lens shows of the ground: the z of its top and bottom row at the target's column, and half its width at the middle. */
function shown(lens: HoldLens, target: THREE.Vector3) {
  const c = new THREE.PerspectiveCamera((2 * Math.atan((lens.tan * lens.height) / 192) * 180) / Math.PI, lens.width / lens.height, 1, 5000);
  const p = (lens.pitch * Math.PI) / 180;
  c.position.set(target.x, target.y + Math.sin(p) * lens.distance, target.z + Math.cos(p) * lens.distance);
  c.lookAt(target);
  c.updateMatrixWorld();
  const ground = (x: number, y: number) => {
    const d = new THREE.Vector3(x, y, 0.5).unproject(c).sub(c.position);
    return c.position.clone().addScaledVector(d, -c.position.y / d.y);
  };
  return { north: ground(0, 1).z, south: ground(0, -1).z, half: ground(1, 0).x - target.x };
}

describe('a view held on the map', () => {
  it("never moves a view the DS's size, nor one far from the map's ends", () => {
    const grid = map(['###', '###', '###']);
    const ds = { ...DS, width: 256, height: 192 };
    for (const [x, z] of [[6, 6], [48, 6], [89, 89], [48, 48]] as const) expect(hold(grid, x, z, ds)).toEqual({ x: 0, z: 0 });
    for (const lens of [phone, wide, angled]) expect(hold(grid, 48, 48, lens)).toEqual({ x: 0, z: 0 });
  });

  it("asks for the map's own tiles only, once, however far a low camera sees (Bell Tower's roof on a phone)", () => {
    let asked = 0;
    const grid = map(['#']);
    const blocked = grid.blocked.bind(grid);
    grid.blocked = (x, z) => (asked++, blocked(x, z));
    const low: HoldLens = { ...phone, pitch: 19 };
    const held = new CameraHold();
    const first = held.at(at(15, 23), low, grid, whole, 0);
    expect(asked).toBeLessThanOrEqual(32 * 32);
    asked = 0;
    expect(held.at(at(15, 23), low, grid, whole, 0)).toEqual(first);
    expect(asked).toBe(0);
  });

  it("stops at the map's far and near end, the player still seeing as far as on the DS", () => {
    const grid = map(['###', '###', '###']);
    for (const z of [8, 10, 87, 85]) {
      const target = at(48, z);
      const { z: shift } = hold(grid, 48, z);
      const view = shown(phone, target.clone().add(new THREE.Vector3(0, 0, shift)));
      expect(view.north).toBeGreaterThan(-1);
      expect(view.south).toBeLessThan(3 * 512 + 1);
    }
    // At the very edge that comes before the void.
    const ds = shown({ ...DS, width: 256, height: 192 }, at(48, 0));
    for (const z of [0, 6, 89, 95]) {
      const target = at(48, z);
      const { z: shift } = hold(map(['###', '###', '###'], 0, 0), 48, z);
      const view = shown(phone, target.clone().add(new THREE.Vector3(0, 0, shift)));
      expect(target.z - view.north).toBeGreaterThanOrEqual(at(48, 0).z - ds.north - 0.01);
      expect(view.south - target.z).toBeGreaterThanOrEqual(ds.south - at(48, 0).z - 0.01);
    }
  });

  it('holds the sides of a wide view as far as the DS picture stays in it', () => {
    const grid = map(['###', '###', '###']);
    const { x } = hold(grid, 7, 48, wide);
    expect(x).toBeGreaterThan(20);
    expect(x).toBeLessThan(43);
    expect(hold(grid, 88, 48, wide).x).toBeCloseTo(-x, 6);
  });

  it('keeps the near edge of land shallower than the view', () => {
    const grid = map(['#'], 0, 4);
    const low = { ...phone, height: 600 };
    const target = at(16, 24);
    const { z } = hold(grid, 16, 24, low);
    expect(z).toBeLessThan(0);
    const { south } = shown(low, target.clone().add(new THREE.Vector3(0, 0, z)));
    expect(Math.abs(south - 512)).toBeLessThanOrEqual(TILE / 2 + 0.01);
  });

  it('sees farther past an edge below the player, so it is held sooner', () => {
    const grid = map(['###', '###', '###']);
    const high = { ...grid, heightAt: () => 48, terrainHeight: () => 0 } as unknown as MapGrid;
    expect(hold(high, 48, 10).z).toBeGreaterThan(hold(grid, 48, 10).z);
    expect(hold(high, 48, 84).z).toBeGreaterThan(hold(grid, 48, 84).z);
  });

  it("stands woods without a height at their cell's level, under a player on high ground", () => {
    const grid = map(['###', '###', '###'], 96);
    const woods = { ...grid, terrainHeight: () => null, altitude: () => 0 } as unknown as MapGrid;
    const high = at(48, 10).setY(96);
    const [level, low] = [grid, woods].map((g) => new CameraHold().at(high, phone, g, whole, 0).z);
    expect(low).toBeGreaterThan(level! + 20);
  });

  it('leaves the far side open under the angled camera, and holds its near one', () => {
    const grid = map(['###', '###', '###']);
    expect(hold(grid, 48, 6, angled).z).toBe(0);
    expect(hold(grid, 48, 89, angled).z).toBeLessThan(-20);
  });

  it('counts land that ends inside its cell', () => {
    const grid = map(['###', '###', '###']);
    const short: LandIn = (cell) => ({ minX: 0, maxX: 512, minZ: cell < 3 ? 200 : 0, maxZ: 512 });
    expect(hold(grid, 48, 20).z).toBe(0);
    expect(hold(grid, 48, 20, phone, short).z).toBeGreaterThan(50);
    // A strip of land in the next cell, beside the player's way, is no land to look at.
    const strip: LandIn = (cell) => ({ minX: cell === 4 ? 496 : 0, maxX: 512, minZ: 0, maxZ: 512 });
    expect(hold(grid, 48, 26).z).toBe(0);
    expect(hold(grid, 48, 26, phone, strip).z).toBeLessThan(-50);
  });

  it('moves smoothly on any way through a ragged map, and is the same on the way back', () => {
    const grid = map(['# ##', '####', ' ## ', '####']);
    const camera = new CameraHold();
    for (const lens of [phone, wide, angled]) {
      for (const [from, to] of [[[48, 38], [48, 88]], [[8, 40], [118, 40]], [[70, 8], [70, 120]], [[40, 70], [88, 118]]] as const) {
        const steps = 200;
        const way = Array.from({ length: steps + 1 }, (_, i) => at(from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps));
        const shifts = way.map((p) => camera.at(p, lens, grid, whole, 0));
        const pace = way[0]!.distanceTo(way[1]!);
        const moves = shifts.slice(1).map((s, i) => Math.hypot(s.x - shifts[i]!.x, s.z - shifts[i]!.z));
        expect(Math.max(...moves)).toBeLessThanOrEqual(1.5 * pace);
        for (let i = steps; i >= 0; i -= 10) expect(camera.at(way[i]!, lens, grid, whole, 0)).toEqual(shifts[i]);
      }
    }
  });

  it('stands still while the player walks straight at an edge', () => {
    const grid = map(['###', '###', '###']);
    const camera = new CameraHold();
    const aims = Array.from({ length: 23 }, (_, i) => at(48, 10 - i / 8)).map((p) => p.z + camera.at(p, phone, grid, whole, 0).z);
    expect(Math.max(...aims) - Math.min(...aims)).toBeLessThanOrEqual(TILE / 2);
  });
});
