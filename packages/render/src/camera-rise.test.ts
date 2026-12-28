import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapGrid } from '@opensinnoh/world';
import { CameraRise, type RisePlace } from './camera-rise.ts';

const lens = { low: 38, ds: 59, distance: 486 };
const TILE = 16;
const CHUNK = 32;

/** What stands on every chunk of a zone: rows of tiles (from, to) and how high (world units) it is over them. */
type Land = readonly (readonly [z0: number, z1: number, high: number])[];
const OPEN: Land = [];
/** Rows of houses with a street between them. */
const TOWN: Land = [[5, 8, 64], [13, 16, 64], [21, 24, 64]];

/** Chunks side by side from west to east, two rows of them, one zone (its land) for each letter: `aab`. */
function world(zones: string, lands: Record<string, Land>): RisePlace & { missing: Set<number> } {
  const row = [...zones];
  const width = row.length;
  const missing = new Set<number>();
  const groups = [...row, ...row].map((zone, cell) => {
    const group = new THREE.Group();
    const plane = (z0: number, z1: number, y: number) => {
      const g = new THREE.PlaneGeometry(CHUNK * TILE, (z1 - z0) * TILE).rotateX(-Math.PI / 2).translate(0, y, ((z0 + z1) / 2 - CHUNK / 2) * TILE);
      group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial()));
    };
    plane(0, CHUNK, 0);
    for (const [z0, z1, high] of lands[zone]!) plane(z0, z1, high);
    group.position.set(((cell % width) + 0.5) * CHUNK * TILE, 0, (Math.floor(cell / width) + 0.5) * CHUNK * TILE);
    return group;
  });
  const cellAt = (x: number, z: number) => (x < 0 || z < 0 || x >= width * CHUNK || z >= 2 * CHUNK ? null : Math.floor(z / CHUNK) * width + Math.floor(x / CHUNK));
  const grid = {
    matrix: { id: 't:m', chunks: groups.map((_, i) => `t:${zones}${i}`), zones: [...row, ...row] },
    cell: cellAt,
    blocked: (x: number, z: number) => cellAt(x, z) === null || lands[row[Math.floor(x / CHUNK)]!]!.some(([z0, z1]) => z % CHUNK >= z0 && z % CHUNK < z1),
    heightAt: () => 0,
  } as unknown as MapGrid;
  return { grid, lens, missing, chunkAt: (x, z) => { const cell = cellAt(x, z); return cell === null ? undefined : missing.has(cell) ? null : groups[cell]!; } };
}
const at = (x: number, z: number) => new THREE.Vector3((x + 0.5) * TILE, 0, (z + 0.5) * TILE);
const riseOf = (land: Land) => new CameraRise().at(at(16, 16), 0, 1, 0, world('a', { a: land }));
/** The rises of a walk from `from` to `to`, a tile in 4 ticks, drawn every `every` ticks, then `after` ticks more on the spot. */
function walk(camera: CameraRise, place: RisePlace, from: THREE.Vector3, to: THREE.Vector3, { every = 1, after = 0 } = {}): Map<number, number> {
  const ticks = Math.round(from.distanceTo(to) / 4);
  const out = new Map<number, number>();
  for (let tick = 0; tick <= ticks + after; tick += every) out.set(tick, camera.at(from.clone().lerp(to, Math.min(1, tick / ticks)), tick, 1, 0, place));
  return out;
}

let calm = false;
beforeEach(() => {
  calm = false;
  vi.stubGlobal('matchMedia', () => ({ get matches() { return calm; } }));
});

describe("the angled camera's rise", () => {
  it('is low in the open and where little or nothing more shows from the DS angle, and higher in a town, never at the DS angle', () => {
    expect(riseOf(OPEN)).toBe(0);
    expect(riseOf([[10, 11, 10]])).toBe(0);
    const one = riseOf([[20, 23, 64]]);
    expect(one).toBeGreaterThan(0);
    expect(riseOf(TOWN)).toBeGreaterThan(one);
    expect(riseOf(TOWN)).toBeLessThan(0.8);
  });

  it('stays lower in a town or city than on other land that hides as much, so that its house fronts are seen', () => {
    const other = riseOf(TOWN);
    const town = new CameraRise().at(at(16, 16), 0, 1, 0, { ...world('a', { a: TOWN }), town: true });
    expect(town).toBeGreaterThan(0);
    expect(town).toBeLessThan(other * 0.7);
  });

  it('stands still all over a town, before its houses and between them', () => {
    const camera = new CameraRise();
    const place = world('aa', { a: TOWN });
    const start = camera.at(at(1, 1), 0, 1, 0, place);
    expect(start).toBeGreaterThan(0.3);
    let tick = 0;
    for (const [x, z] of [[60, 1], [60, 62], [30, 40], [3, 62], [1, 1]] as const) {
      const from = camera['now']!.at.clone();
      const ticks = Math.round(from.distanceTo(at(x, z)) / 4);
      for (let i = 1; i <= ticks; i++) expect(camera.at(from.clone().lerp(at(x, z), i / ticks), ++tick, 1, 0, place)).toBeCloseTo(start, 9);
    }
  });

  it('goes slowly to the next map\'s own angle, softly at both ends, whatever frames were drawn, and back to the same', () => {
    const place = world('aabb', { a: OPEN, b: TOWN });
    const there = new CameraRise().at(at(100, 16), 0, 1, 0, place);
    const camera = new CameraRise();
    const [every, third] = [walk(camera, place, at(34, 16), at(94, 16), { after: 600 }), walk(new CameraRise(), place, at(34, 16), at(94, 16), { every: 3, after: 600 })];
    for (const [tick, rise] of third) expect(rise).toBeCloseTo(every.get(tick)!, 9);
    const rises = [...every.values()];
    expect(rises[0]).toBe(0);
    expect(rises).toEqual([...rises].sort((a, b) => a - b));
    expect(rises.at(-1)).toBeCloseTo(there, 2);
    // At most 3 degrees a second, and no jolt.
    const steps = rises.slice(1).map((r, i) => (r - rises[i]!) * (lens.ds - lens.low) * 30);
    expect(Math.max(...steps)).toBeLessThan(3);
    for (let i = 1; i < steps.length; i++) expect(Math.abs(steps[i]! - steps[i - 1]!)).toBeLessThan(0.15);
    expect([...walk(new CameraRise(), place, at(94, 16), at(34, 16), { after: 900 }).values()].at(-1)).toBeCloseTo(0, 2);
  });

  it('a new map starts at its own angle, once the chunks of it around are built, and is known from then on', () => {
    const place = world('ab', { a: OPEN, b: TOWN });
    const camera = new CameraRise();
    camera.at(at(16, 16), 0, 1, 0, place);
    expect(camera.waits).toBe(false);
    const there = new CameraRise().at(at(40, 16), 0, 1, 0, place);
    place.missing.add(3);
    camera.at(at(40, 16), 1, 1, 1, place);
    expect(camera.waits).toBe(true);
    // Another map's chunk is not waited for.
    place.missing.clear();
    place.missing.add(0);
    expect(camera.at(at(40, 16), 2, 0.5, 1, place)).toBe(there);
    expect(camera.waits).toBe(false);
    for (const cell of [0, 1, 2, 3]) place.missing.add(cell);
    expect(camera.at(at(40, 48), 3, 1, 2, place)).toBe(there);
  });

  it('stays down under "reduce motion"', () => {
    calm = true;
    expect(riseOf(TOWN)).toBe(0);
  });
});
