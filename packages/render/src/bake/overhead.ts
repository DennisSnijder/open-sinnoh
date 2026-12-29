import type { Vec3 } from './geometry.ts';

/** The index's tiles, world units. */
export const CELL = 16;

/**
 * Static map surfaces indexed in tiles, so checking overhead geometry is cheap while actors move (ceilings.ts reads it).
 * A face is a triangle of `positions` (x, y, z of its corners one after another, less `origin`).
 */
export interface Overhead {
  positions: Float32Array | Float64Array;
  origin: Vec3;
  /** Which faces are a picture with nothing in some places (flowers, a patch of snow, a shadow): it lies on the ground or stands on it. */
  cards: Uint8Array;
  /** The tiles covered: the first one's place (in tiles) and how many. */
  minX: number;
  minZ: number;
  width: number;
  depth: number;
  /** The faces that may be ceilings over a tile: `cellFaces` from `cellStart[tile]` to `cellStart[tile + 1]`. */
  cellStart: Uint32Array;
  cellFaces: Uint32Array;
  /** The point (one for the same x, y and z) at each corner, and the faces at each point, as for the tiles: they are neighbours. */
  points: Uint32Array;
  pointStart: Uint32Array;
  pointFaces: Uint32Array;
  /** Every face's lowest height, ascending and distinct. */
  lows: Float64Array;
}

export function indexOverhead(positions: Float32Array | Float64Array, origin: Vec3, cards: Uint8Array): Overhead {
  const corners = positions.length / 3;
  const faces = corners / 3;
  const [ox, oy, oz] = origin;
  const points = new Uint32Array(corners);
  const pointCount = samePoints(positions, origin, points);
  const [pointStart, pointFaces] = lists(pointCount, (add) => {
    for (let i = 0; i < corners; i++) add(points[i]!, Math.floor(i / 3));
  });
  const lows = new Float64Array(faces);
  const roofs = new Uint32Array(faces);
  // The tiles each roof covers: its first and last, across and down.
  const spans = new Int32Array(faces * 4);
  let n = 0, minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let f = 0, i = 0; f < faces; f++, i += 9) {
    const ax = positions[i]! + ox, ay = positions[i + 1]! + oy, az = positions[i + 2]! + oz;
    const bx = positions[i + 3]! + ox, by = positions[i + 4]! + oy, bz = positions[i + 5]! + oz;
    const cx = positions[i + 6]! + ox, cy = positions[i + 7]! + oy, cz = positions[i + 8]! + oz;
    lows[f] = Math.min(ay, by, cy);
    // The face normal's y ((b - a) × (c - a), of length one): include roof pitches up to 60 degrees; vertical walls cannot
    // be ceilings. Side faces extend the bounds (`points`), but cannot be ceilings themselves.
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (!(Math.abs(ny * (1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1))) >= 0.5)) continue;
    const x0 = Math.floor(Math.min(ax, bx, cx) / CELL), x1 = Math.floor(Math.max(ax, bx, cx) / CELL);
    const z0 = Math.floor(Math.min(az, bz, cz) / CELL), z1 = Math.floor(Math.max(az, bz, cz) / CELL);
    spans.set([x0, x1, z0, z1], n * 4);
    roofs[n++] = f;
    minX = Math.min(minX, x0);
    minZ = Math.min(minZ, z0);
    maxX = Math.max(maxX, x1);
    maxZ = Math.max(maxZ, z1);
  }
  const [width, depth] = n ? [maxX - minX + 1, maxZ - minZ + 1] : [0, 0];
  const [cellStart, cellFaces] = lists(width * depth, (add) => {
    for (let r = 0; r < n; r++) for (let z = spans[r * 4 + 2]!; z <= spans[r * 4 + 3]!; z++) for (let x = spans[r * 4]!; x <= spans[r * 4 + 1]!; x++) add((z - minZ) * width + x - minX, roofs[r]!);
  });
  lows.sort();
  let distinct = 0;
  for (let f = 0; f < faces; f++) if (f === 0 || lows[f] !== lows[f - 1]) lows[distinct++] = lows[f]!;
  return { positions, origin, cards, minX: n ? minX : 0, minZ: n ? minZ : 0, width, depth, cellStart, cellFaces, points, pointStart, pointFaces, lows: lows.slice(0, distinct) };
}

/** `count` lists in one array, each in the order its items are added: where each starts (and the last one ends), and all of them. */
function lists(count: number, each: (add: (list: number, item: number) => void) => void): [Uint32Array, Uint32Array] {
  const start = new Uint32Array(count + 1);
  each((list) => void start[list + 1]!++);
  for (let i = 0; i < count; i++) start[i + 1]! += start[i]!;
  const next = start.slice();
  const all = new Uint32Array(start[count]!);
  each((list, item) => void (all[next[list]!++] = item));
  return [start, all];
}

/** Numbers the points in `into`, the same for corners at the same place in the world, and says how many there are. */
function samePoints(p: Float32Array | Float64Array, [ox, oy, oz]: Vec3, into: Uint32Array): number {
  const bits = Math.max(4, Math.ceil(Math.log2(into.length * 2 + 1)));
  const [table, mask] = [new Int32Array(1 << bits).fill(-1), (1 << bits) - 1];
  const at = new Float64Array(3);
  const words = new Int32Array(at.buffer);
  const first = new Uint32Array(into.length);
  let count = 0;
  for (let i = 0; i < into.length; i++) {
    // Not -0, which is the same place as 0 with other bits.
    const x = (at[0] = p[i * 3]! + ox + 0), y = (at[1] = p[i * 3 + 1]! + oy + 0), z = (at[2] = p[i * 3 + 2]! + oz + 0);
    let h = 0;
    for (let k = 0; k < 6; k++) h = Math.imul(h ^ words[k]!, 0x9e3779b1) ^ (h >>> 15);
    for (let slot = (h ^ (h >>> 13)) & mask; ; slot = (slot + 1) & mask) {
      const known = table[slot]!;
      if (known < 0) {
        first[count] = i;
        table[slot] = into[i] = count++;
        break;
      }
      const j = first[known]! * 3;
      if (p[j]! + ox === x && p[j + 1]! + oy === y && p[j + 2]! + oz === z) {
        into[i] = known;
        break;
      }
    }
  }
  return count;
}
