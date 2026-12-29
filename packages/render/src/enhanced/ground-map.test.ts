import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { chunkCells, greenPixels, GROWS, insidePuddle, LAVA_CELL, OPEN, puddlesIn, room } from './ground-map.ts';

/** A chunk of level rectangles: material, west, north, width, depth (tiles from the chunk's corner), height. */
const chunk = (...parts: [string, number, number, number, number, number][]) => {
  const group = new THREE.Group();
  for (const [name, x, z, w, h, y] of parts) {
    const g = new THREE.PlaneGeometry(w * 16, h * 16).rotateX(-Math.PI / 2).translate((x + w / 2) * 16 - 256, y, (z + h / 2) * 16 - 256).toNonIndexed();
    group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ name })));
  }
  group.position.set(256, 0, 768);
  return group;
};
/** The cells of the tile (x, z). */
const at = (cells: Uint8Array, x: number, z: number) => [0, 1, 64, 65].map((k) => cells[z * 2 * 64 + x * 2 + k]);
const green = () => true;

describe('what lies on the ground', () => {
  it('rain stands on open ground: not under a tree, tall grass, a bridge or snow, nor on a beach', () => {
    const cells = chunkCells(chunk(['ngrass_lm3', 0, 0, 32, 16, 16], ['beach', 0, 16, 32, 16, 16], ['tshadow', 4, 4, 2, 2, 16], ['nectgr', 8, 4, 1, 1, 16], ['bridge', 12, 4, 2, 2, 48], ['s_sonwp', 16, 4, 2, 2, 16.5], ['puddle_b', 20, 4, 2, 2, 0]), green);
    const open = (x: number, z: number) => at(cells, x, z).every((c) => c! & OPEN);
    expect(open(1, 1)).toBe(true);
    for (const [x, z] of [[4, 4], [8, 4], [12, 4], [16, 4], [1, 20]] as const) expect(at(cells, x, z).some((c) => c! & OPEN), `${x},${z}`).toBe(false);
    // The bed far under it hides no lawn.
    expect(open(20, 4)).toBe(true);
  });

  it('green things grow where the grass is on top and its picture is green', () => {
    const land = chunk(['ngrass', 0, 0, 32, 32, 16], ['s_sonwp', 4, 4, 2, 2, 17], ['beach', 8, 8, 2, 2, 17], ['tree2_01', 4, 4, 1, 1, 33]);
    const cells = chunkCells(land, green);
    const grows = (x: number, z: number) => at(cells, x, z).every((c) => c! & GROWS);
    expect([grows(1, 1), grows(5, 5), grows(9, 9), grows(4, 4)]).toEqual([true, false, false, true]);
    // The volcano's ash and Snowpoint's snow are `ngrass` too.
    expect(chunkCells(land, () => false).some((c) => c & GROWS)).toBe(false);
    expect(greenPixels([80, 200, 90, 255, 250, 40, 40, 0])).toBe(true);
    expect(greenPixels([240, 245, 250, 255])).toBe(false);
    expect(greenPixels([120, 104, 84, 255])).toBe(false);
  });

  it('finds lava', () => {
    const cells = chunkCells(chunk(['wcliff', 0, 0, 32, 32, 16], ['magma_lm2', 3, 3, 7, 8, 0]), green);
    expect(at(cells, 5, 5).every((c) => c! & LAVA_CELL)).toBe(true);
    expect(at(cells, 12, 5).some((c) => c! & LAVA_CELL)).toBe(false);
  });
});

describe('puddles', () => {
  const SIZE = 160;
  /** Open ground but for a wall every 20 cells. */
  const open = Float32Array.from({ length: SIZE * SIZE }, (_, i) => Number(i % 20 !== 0));
  const bare = new Float32Array(SIZE * SIZE);

  it('knows how far it is to what is not open', () => {
    const r = room(open, SIZE);
    const row = 80 * SIZE;
    expect([r[row], r[row + 1], r[row + 10], r[row + 19]]).toEqual([0, 1, 10, 1]);
  });

  it('lie clear of all that is not open ground, water and shore', () => {
    const list = puddlesIn(open, bare, 0, 0);
    expect(list.length).toBeGreaterThan(40);
    for (const p of list) {
      const wall = Math.min(Math.abs(p.x - Math.round(p.x / 160) * 160), Math.abs(p.x - Math.round(p.x / 160) * 160 - 8));
      expect(p.radius).toBeLessThan(wall);
      expect(insidePuddle(p, p.x, p.z)).toBeGreaterThan(0);
      for (let a = 0; a < 6.3; a += 0.3) expect(insidePuddle(p, p.x + Math.cos(a) * p.radius * 1.05, p.z + Math.sin(a) * p.radius * 1.05)).toBeLessThan(0);
    }
  });

  it('are fewer on a lawn, none where nothing is open, and stay where they are as the camera goes on', () => {
    const all = new Float32Array(SIZE * SIZE).fill(1);
    expect(puddlesIn(all, all, 0, 0).length).toBeLessThan(puddlesIn(all, bare, 0, 0).length * 0.7);
    expect(puddlesIn(bare, bare, 0, 0)).toEqual([]);
    const inside = (list: ReturnType<typeof puddlesIn>) => list.filter((p) => p.x > 300 && p.x < 1100 && p.z > 100 && p.z < 1100);
    expect(inside(puddlesIn(all, bare, 128, 0))).toEqual(inside(puddlesIn(all, bare, 0, 0)));
  });
});
