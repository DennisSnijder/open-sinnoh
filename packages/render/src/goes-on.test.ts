import type { Matrix } from '@opensinnoh/contracts';
import { describe, expect, it } from 'vitest';
import { floats, type Geometry } from './bake/geometry.ts';
import { goesOn, goneOn } from './goes-on.ts';

/** A chunk's ground at height 64 in tiles, its bounds from `west` to the east edge and all of its depth. */
function ground(west: number): Geometry {
  const [position, normal, uv]: [number[], number[], number[]] = [[], [], []];
  for (let x = west; x < 256; x += 16)
    for (let z = -256; z < 256; z += 16)
      for (const [dx, dz] of [[0, 0], [0, 16], [16, 16], [0, 0], [16, 16], [16, 0]] as const) {
        position.push(x + dx, 64, z + dz);
        normal.push(0, 1, 0);
        uv.push((x + dx) / 16, (z + dz) / 16);
      }
  return { position: floats(new Float32Array(position), 3), normal: floats(new Float32Array(normal), 3), uv: floats(new Float32Array(uv), 2) };
}
/** How much of each 16-unit tile (by its north-west corner) faces up. */
function area({ position }: Geometry): Map<string, number> {
  const [p, out] = [position!.array, new Map<string, number>()];
  for (let i = 0; i < p.length; i += 9) {
    const twice = (p[i + 5]! - p[i + 2]!) * (p[i + 6]! - p[i]!) - (p[i + 3]! - p[i]!) * (p[i + 8]! - p[i + 2]!);
    const at = [0, 2].map((k) => Math.min(p[i + k]!, p[i + 3 + k]!, p[i + 6 + k]!)).join();
    out.set(at, (out.get(at) ?? 0) + twice / 2);
  }
  return out;
}

describe('the land of a cut island', () => {
  it('goes on over the chunks beside it, once over each place and seen from above', () => {
    const land = ground(-128);
    const [whole] = goneOn([land], ['criff']);
    const tiles = area(whole!);
    // From the west coast to a chunk past the east edge, and past the north edge as deep as the coast is from the ridge.
    expect(tiles.size).toBe(((128 + 256 + 512) / 16) * ((512 + 256) / 16));
    for (const a of tiles.values()) expect(a).toBeCloseTo(256, 3);
    for (const corner of ['-128,-512', '752,-512', '752,240']) expect(tiles.has(corner)).toBe(true);
    expect(whole!.normal!.array.length).toBe(whole!.position!.array.length);
    // The chunk's own land comes first, as it was.
    for (const name of Object.keys(land)) expect(whole![name]!.array.slice(0, land[name]!.array.length)).toEqual(land[name]!.array);
  });

  it('leaves the sea as it is', () => {
    const sea = ground(-256);
    expect(goneOn([sea], ['sea'])).toEqual([sea]);
  });

  it('is only Iron Island, and only over open sea', () => {
    const [island, sea] = ['platinum:chunk/54', 'platinum:chunk/174'];
    const matrix = (chunks: (string | null)[]) => ({ width: 3, height: 2, chunks }) as unknown as Matrix;
    expect(goesOn(matrix([sea, sea, sea, sea, island, sea]), 4)).toBe(true);
    expect(goesOn(matrix([sea, sea, sea, sea, island, sea]), 3)).toBe(false);
    expect(goesOn(matrix([sea, 'mod:chunk/reef', sea, sea, island, sea]), 4)).toBe(false);
  });
});
