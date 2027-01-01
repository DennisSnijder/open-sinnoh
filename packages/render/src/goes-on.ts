import type { Matrix } from '@opensinnoh/contracts';
import { moved, type Geometry, type Mat4 } from './bake/geometry.ts';

/**
 * Iron Island's missing side. Its mountain is half a mountain: the chunk ends straight through the cliffs at the north and
 * the east, with open sea beside it. The DS's picture ends before that; a wide, a tall or an angled one showed the cut. So
 * the land goes on over the sea there, made of the chunk's own. East, its last tiles come again and again: the cliffs run
 * straight on there. North, the cliffs of the west coast run on and turn the corner: they are the mountain's back.
 * Only a picture: nobody walks there, and it is drawn in the chunk's own meshes, without a draw call more.
 */

const ISLAND = 'platinum:chunk/54';
const SEA = 'platinum:chunk/174';
/** What does not come again, by texture: the sea, which is there already, and the boulders, which would be the same few every eight tiles. */
const ONCE: ReadonlySet<string | undefined> = new Set(['sea', 'imped']);

/** Half a chunk: where the cuts are, in its own coordinates. */
const EDGE = 256;
/** How far the land goes on east, and how much of it at the edge is the same all along. */
const FAR = 512;
const EAST = 128;
/** As much at the north edge, where the west coast's cliffs lead up to a ridge: its far foot is the plateau. */
const NORTH = 64;
const RIDGE = 128;
/** From there to the sea: so far north of the edge the coast turns. */
const COAST = 384;
/** What goes on north lies a hair lower: the chunk's own cliffs reach a few tiles past the edge, as far as the DS's picture, and stay on top there. */
const UNDER = 0.05;

/** Whether a cell is the cut island with nothing but sea where its land goes on (a mod may have put land there). */
export function goesOn({ width, chunks }: Matrix, cell: number): boolean {
  return chunks[cell] === ISLAND && [cell + 1, cell - width, cell - width + 1].every((c) => chunks[c] === SEA);
}

/** The land of the island with what goes on past it. `textures`: each geometry's. */
export function goneOn(land: readonly Geometry[], textures: readonly (string | undefined)[]): Geometry[] {
  return land.map((geometry, i) => {
    if (ONCE.has(textures[i])) return geometry;
    const last = cut(geometry, (x) => x - (EDGE - EAST));
    const east = along(FAR / EAST, (n) => moved(last, shift((n + 1) * EAST, 0)));
    // The west coast from the corner down to as far south as the land goes east.
    const cliffs = cut(cut(cut(geometry, (x) => RIDGE - x), (_, z) => NORTH - EDGE - z), (_, z) => z + EDGE);
    const coast = along((COAST + FAR + EDGE - RIDGE) / NORTH, (n) => moved(cliffs, shift(0, n * NORTH - COAST, -UNDER)));
    // It ends at the corner, along the line from the ridge's foot; the back is the same coast turned over that line.
    const turned = joined(coast.map((g) => cut(g, (x, z) => z + EDGE - (x - RIDGE))));
    return joined([geometry, ...east, cut(turned, (_, z) => -EDGE - z), faced(moved(turned, OVER))]);
  });
}

const shift = (x: number, z: number, y = 0): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
/** North for west: over the line that the corner lies on. */
const OVER: Mat4 = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, RIDGE + EDGE, 0, -EDGE - RIDGE, 1];
const along = (count: number, make: (n: number) => Geometry): Geometry[] => Array.from({ length: count }, (_, n) => make(n));

/** The part of a geometry where `side` (linear in x and z) is over 0. */
function cut(geometry: Geometry, side: (x: number, z: number) => number): Geometry {
  const p = geometry.position!.array;
  /** Each new corner: so far from one of the geometry's corners to another. */
  const corners: [from: number, to: number, share: number][] = [];
  for (let i = 0; i < p.length / 3; i += 3) {
    const sides = [0, 1, 2].map((k) => side(p[(i + k) * 3]!, p[(i + k) * 3 + 2]!));
    const kept: typeof corners = [];
    sides.forEach((a, k) => {
      const [next, b] = [(k + 1) % 3, sides[(k + 1) % 3]!];
      if (a >= 0) kept.push([i + k, i + k, 0]);
      if ((a > 0 && b < 0) || (a < 0 && b > 0)) kept.push([i + k, i + next, a / (a - b)]);
    });
    for (let k = 2; k < kept.length; k++) if (sides.some((s) => s > 0)) corners.push(kept[0]!, kept[k - 1]!, kept[k]!);
  }
  return filled(geometry, corners.length, (a, k, n) => {
    const [from, to, share] = corners[n]!;
    return a[from * k.size + k.at]! * (1 - share) + a[to * k.size + k.at]! * share;
  });
}

/** A geometry turned over, its faces to the right side again. */
const faced = (geometry: Geometry): Geometry => filled(geometry, geometry.position!.array.length / 3, (a, { size, at }, n) => a[(n + [0, 1, -1][n % 3]!) * size + at]!);

/** As many corners with a geometry's attributes. `value`: one number of the nth, from the attribute's own. */
function filled(geometry: Geometry, corners: number, value: (from: ArrayLike<number>, number: { size: number; at: number }, n: number) => number): Geometry {
  return Object.fromEntries(Object.entries(geometry).map(([name, { array, itemSize: size, normalized }]) => {
    const out = new (array.constructor as Float32ArrayConstructor)(corners * size);
    for (let i = 0; i < out.length; i++) out[i] = value(array, { size, at: i % size }, Math.floor(i / size));
    return [name, { array: out, itemSize: size, normalized }];
  }));
}

/** Geometries with the same attributes as one. */
function joined(all: readonly Geometry[]): Geometry {
  return Object.fromEntries(Object.entries(all[0]!).map(([name, { array, itemSize, normalized }]) => {
    const parts = all.map((g) => g[name]!.array);
    const out = new (array.constructor as Float32ArrayConstructor)(parts.reduce((n, a) => n + a.length, 0));
    parts.reduce((at, a) => (out.set(a, at), at + a.length), 0);
    return [name, { array: out, itemSize, normalized }];
  }));
}
