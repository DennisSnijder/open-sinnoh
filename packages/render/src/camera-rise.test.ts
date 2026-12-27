import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapGrid } from '@opensinnoh/world';
import { CameraRise, riseAt, type RisePlace, type TopAt } from './camera-rise.ts';

const lens = { low: 38, ds: 59, distance: 486 };
const TILE = 16;
/** Level ground, with something `high` over the tiles from `z0` to `z1` (tiles south). */
const row = (z0: number, z1: number, high: number): TopAt => (_x, z) => (z >= z0 * TILE && z < z1 * TILE ? high : 0);

/** A field of one chunk (32×32 tiles) with a wood on its rows from `south` on, 48 high. */
function field(south: number): RisePlace {
  const group = new THREE.Group();
  const add = (z0: number, z1: number, y: number) => {
    const plane = new THREE.PlaneGeometry(512, (z1 - z0) * TILE).rotateX(-Math.PI / 2).translate(0, y, ((z0 + z1) / 2) * TILE - 256);
    group.add(new THREE.Mesh(plane, new THREE.MeshBasicMaterial()));
  };
  add(0, south, 0);
  add(south, 32, 48);
  group.position.set(256, 0, 256);
  const grid = { matrix: { id: 't:m' }, blocked: (x: number, z: number) => x < 0 || z < 0 || x > 31 || z >= south, heightAt: () => 0 } as unknown as MapGrid;
  return { grid, lens, chunkAt: (x, z) => (x >= 0 && z >= 0 && x < 32 && z < 32 ? group : undefined) };
}
const at = (x: number, z: number) => new THREE.Vector3((x + 0.5) * TILE, 0, (z + 0.5) * TILE);
let calm = false;
beforeEach(() => {
  calm = false;
  vi.stubGlobal('matchMedia', () => ({ get matches() { return calm; } }));
});

describe("the angled camera's rise", () => {
  it('stays down in the open and before what is low, far or no lower from the DS angle', () => {
    expect(riseAt(8, 0, 8, () => 0, 0, lens)).toBe(0);
    expect(riseAt(8, 0, 8, row(3, 4, 10), 10, lens)).toBe(0);
    expect(riseAt(8, 0, 8, row(12, 14, 40), 40, lens)).toBe(0);
    // A wall so near and high that the DS camera sees no more.
    expect(riseAt(8, 0, 8, row(1, 20, 400), 400, lens)).toBe(0);
  });

  it('goes up behind trees and a house', () => {
    expect(riseAt(8, 0, 8, row(2, 10, 48), 48, lens)).toBeGreaterThan(0.5);
    expect(riseAt(8, 0, 8, row(4, 8, 64), 64, lens)).toBeGreaterThan(0.5);
  });

  it('is level along a row of trees, higher towards it, and the same on the way back', () => {
    const place = field(20);
    const rise = (x: number, z: number) => new CameraRise().at(at(x, z), 0, 1, 0, place);
    // Each place is worked out whole, so a few of them, on and between the tiles.
    const along = [10, 12.25, 14.5, 16.75, 19].map((x) => rise(x, 18));
    expect(along[0]).toBeGreaterThan(0.6);
    for (const r of along) expect(r).toBeCloseTo(along[0]!, 2);
    const towards = Array.from({ length: 13 }, (_, i) => rise(16, 6 + i * 0.95));
    expect(towards).toEqual([...towards].sort((a, b) => a - b));
    expect(towards[0]).toBe(0);
  });

  it('follows the ticks, whatever frames were drawn, and never jumps while walking', () => {
    const place = field(20);
    const walk = (every: number) => {
      const camera = new CameraRise();
      const out = new Map<number, number>();
      for (let tick = 0; tick <= 120; tick += every) out.set(tick, camera.at(at(16, 4 + tick / 8), tick, 1, 0, place));
      return out;
    };
    const [every, third] = [walk(1), walk(3)];
    for (const [tick, rise] of third) expect(rise).toBeCloseTo(every.get(tick)!, 9);
    for (let t = 1; t <= 120; t++) expect(Math.abs(every.get(t)! - every.get(t - 1)!)).toBeLessThan(0.05);
    expect(every.get(120)).toBeGreaterThan(0.5);
  });

  it('a new map starts at its own height, once its land is built', () => {
    const place = field(20);
    const camera = new CameraRise();
    camera.at(at(16, 4), 0, 1, 0, place);
    const there = new CameraRise().at(at(16, 18), 0, 1, 0, place);
    expect(camera.at(at(16, 18), 1, 1, 1, { ...place, chunkAt: () => null })).toBe(0);
    expect(camera.at(at(16, 18), 2, 0.5, 1, place)).toBe(there);
  });

  it('stays down under "reduce motion"', () => {
    calm = true;
    expect(new CameraRise().at(at(16, 18), 0, 1, 0, field(20))).toBe(0);
  });
});
