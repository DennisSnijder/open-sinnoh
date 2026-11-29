/**
 * The demo's places, painted on the tile canvas (tools/demo/tiles.ts): Mossbrook Village and Windmeadow Path on
 * one matrix (the path north of the village, a seamless walk), the Glimmer Grove behind a gap in the trees, and
 * two interiors (the player's home and the inn) on one room chunk. Zone events (tools/demo/build-demo-pack.ts)
 * use these coordinates; the village's are 32 tiles further south on the matrix.
 */
import { box, prism, quad } from './geometry.ts';
import { Canvas, centre, edge, placeBuilding, type Building, type ChunkSpec, type Parts } from './tiles.ts';
import { mesh } from './geometry.ts';

const part = (p: Parts, name: string) => (p[name] ??= mesh());

/** Trees round the edge, `depth` deep, with a ragged inner line. */
function woods(c: Canvas, depth: { n: number; s: number; w: number; e: number }, seed: number): void {
  for (let z = 0; z < 32; z++)
    for (let x = 0; x < 32; x++) {
      const ragged = (n: number) => n + (((x * 7 + z * 13 + seed) % 5) === 0 ? 1 : 0);
      if (z < ragged(depth.n) || z >= 32 - ragged(depth.s) || x < ragged(depth.w) || x >= 32 - ragged(depth.e)) c.put(x, z, (x * 3 + z * 5 + seed) % 4 === 0 ? 'P' : 'T');
    }
}

// ---------- Mossbrook Village ----------

export const HOME: Building = { x: 4, z: 5, w: 6, d: 4, door: 7, roof: 'roof_red', chimney: true };
export const INN: Building = { x: 21, z: 5, w: 7, d: 4, door: 24, roof: 'roof_blue', chimney: true };
export const COTTAGE: Building = { x: 19, z: 21, w: 6, d: 4, door: 22, roof: 'roof_green' };
/** The old lantern in the square. */
export const LANTERN = { x: 15, z: 15 };

export function village(): ChunkSpec {
  const c = new Canvas('.');
  woods(c, { n: 2, s: 4, w: 3, e: 3 }, 1);
  // the road north to Windmeadow Path, and the lane past the two front doors
  c.rect(14, 0, 16, 11, '=').rect(5, 10, 26, 10, '=');
  c.points('.', [13, 1], [17, 1], [13, 0], [17, 0]);
  for (const b of [HOME, INN, COTTAGE]) placeBuilding(c, b);
  c.rect(7, 9, 7, 9, 'D').rect(24, 9, 24, 9, 'D');
  // flower beds by the doors
  c.points(',', [5, 9], [6, 9], [8, 9], [9, 9], [22, 9], [23, 9], [25, 9], [26, 9], [27, 9]);
  // the square and its lantern, with bushes at the corners
  c.rect(11, 12, 20, 19, '+').put(LANTERN.x, LANTERN.z, 'L');
  c.points('k', [10, 12], [21, 12], [10, 19], [21, 19]);
  // south to the warden's cottage
  c.rect(15, 20, 16, 26, '=').rect(16, 26, 22, 26, '=');
  // the pond, its fence and flowers
  c.rect(4, 20, 9, 24, '~').points('.', [4, 20], [9, 20], [4, 24], [9, 24]);
  c.rect(3, 26, 10, 26, '#').rect(3, 19, 10, 19, ',').points('.', [6, 19], [7, 19]);
  c.points('b', [11, 22]);
  c.points(',', [3, 13], [4, 13], [3, 14], [5, 14], [4, 15], [27, 14], [26, 15], [27, 15], [12, 23], [13, 24]);
  c.points('T', [5, 16], [26, 19], [27, 22]);
  c.points('o', [8, 14], [25, 16]);
  // signs: the village's, by the road; the cottage's
  c.points('s', [13, 3], [18, 25]);
  return { canvas: c, base: 'grass', buildings: [HOME, INN, COTTAGE], skirt: 'swe', seed: 1, extra: (p) => lantern(p) };
}

/** The old lantern: a stone plinth, an iron post and a cold glass head (the lit glass is an object: data). */
function lantern(p: Parts): void {
  const [cx, cz] = [centre(LANTERN.x), centre(LANTERN.z)];
  prism(part(p, 'stone'), cx, cz, 0, 6, 9, 8, 8, 0.39, true);
  box(part(p, 'iron'), [cx - 2, 6, cz - 2], [cx + 2, 46, cz + 2]);
  box(part(p, 'iron'), [cx - 9, 44, cz - 9], [cx + 9, 47, cz + 9]);
  box(part(p, 'glass_dark'), [cx - 7, 47, cz - 7], [cx + 7, 63, cz + 7], ['px', 'nx', 'pz', 'nz']);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(part(p, 'iron'), [cx + sx! * 7.5 - 1, 47, cz + sz! * 7.5 - 1], [cx + sx! * 7.5 + 1, 63, cz + sz! * 7.5 + 1]);
  prism(part(p, 'iron'), cx, cz, 63, 74, 12, 0, 4, Math.PI / 4);
  prism(part(p, 'iron'), cx, cz, 74, 79, 1.5, 1.5, 4, 0);
}

// ---------- Windmeadow Path ----------

/** The grove's entrance: a warp pushed into at the top of the path. */
export const GROVE_GAP = { x: 15, z: 1 };
/** The scout's place and gaze (trainer sight down onto the path). */
export const SCOUT = { x: 12, z: 9 };

export function route(): ChunkSpec {
  const c = new Canvas('.');
  woods(c, { n: 2, s: 0, w: 3, e: 3 }, 2);
  c.rect(0, 30, 2, 31, 'T').rect(29, 30, 31, 31, 'T');
  // the path: up from the village, west, north through the meadow, east along the scout's row, north to the grove
  c.rect(14, 26, 16, 31, '=').rect(7, 25, 16, 26, '=').rect(7, 11, 8, 26, '=').rect(7, 10, 16, 11, '=').rect(15, 2, 16, 11, '=');
  c.put(GROVE_GAP.x, GROVE_GAP.z, 'W').put(16, 1, 'T').put(14, 1, 'T');
  // tall grass: across the path in the meadow, west of it, and the north-east field
  c.rect(5, 15, 10, 19, '"').rect(3, 20, 6, 23, '"').rect(19, 4, 26, 9, '"').rect(10, 18, 14, 22, '"');
  // a pond with a ledge south of it, jumped down on the way home
  c.rect(19, 14, 25, 19, '~').points('.', [19, 14], [25, 14], [19, 19], [25, 19]);
  c.rect(17, 22, 25, 22, 'v');
  // a hedge across the middle: the way north is the meadow path in the west, past the scout
  for (let x = 9; x <= 28; x++) c.put(x, 13, x % 5 === 0 ? 'T' : 'k');
  // flowers, rocks, a fence by the field, signs
  c.rect(19, 24, 24, 27, ',').points('.', [21, 25], [22, 26]);
  c.points('o', [11, 12], [26, 11], [4, 27]);
  c.rect(18, 3, 18, 9, '#');
  c.points('s', [17, 28], [17, 3]);
  c.points('T', [12, 15], [3, 12], [26, 25], [12, 3]);
  c.points('k', [9, 7], [10, 6], [27, 20]);
  c.points('b', [4, 26]);
  return { canvas: c, base: 'grass', skirt: 'nwe', seed: 2 };
}

// ---------- Glimmer Grove ----------

/** The shrine stone, where the guardian rests, and the clearing in front of it. */
export const SHRINE = { x: 16, z: 6 };
export const GUARDIAN = { x: 16, z: 8 };

export function grove(): ChunkSpec {
  const c = new Canvas('.');
  woods(c, { n: 3, s: 0, w: 4, e: 4 }, 3);
  c.rect(0, 29, 14, 31, 'P').rect(18, 29, 31, 31, 'P');
  // the way in from the south, winding up to the clearing
  c.rect(15, 27, 17, 31, '=').put(16, 31, 'W').points('P', [15, 31], [17, 31]);
  c.rect(12, 22, 17, 26, '=').rect(12, 15, 13, 22, '=').rect(12, 14, 17, 15, '=');
  // the clearing: moss, a pond with glowing lilies, the shrine stone, mushrooms
  c.rect(10, 5, 22, 13, '.');
  c.rect(19, 9, 22, 12, '~');
  c.put(SHRINE.x, SHRINE.z, 'x').put(SHRINE.x - 1, SHRINE.z, 'x').put(SHRINE.x + 1, SHRINE.z, 'x');
  c.points('m', [11, 7], [12, 11], [21, 6], [14, 18], [9, 24], [20, 25], [10, 13]);
  // a patch of tall grass off the path, and old stones
  c.rect(6, 17, 10, 22, '"').rect(19, 16, 24, 21, '"');
  c.points('o', [10, 9], [22, 14], [8, 26]);
  c.points('P', [18, 23], [9, 15], [23, 23]);
  c.points('s', [14, 13]);
  return { canvas: c, base: 'moss', skirt: 'nwe', skirtMaterial: 'canopy', seed: 3, extra: (p) => shrine(p, c) };
}

/** The shrine stone, two low flanking stones, and lilies with a glow on the pond. */
function shrine(p: Parts, c: Canvas): void {
  const [cx, cz] = [centre(SHRINE.x), centre(SHRINE.z)];
  prism(part(p, 'stone'), cx, cz, 0, 4, 20, 18, 8, 0.2);
  box(part(p, 'shrine'), [cx - 7, 4, cz - 4], [cx + 7, 40, cz + 4], ['px', 'nx', 'pz', 'nz']);
  prism(part(p, 'shrine'), cx, cz, 40, 46, 7.5, 2, 4, Math.PI / 4);
  for (const sx of [-1, 1]) prism(part(p, 'stone'), cx + sx * 16, cz, 4, 16, 4, 3, 6, sx);
  for (let z = 0; z < 32; z++)
    for (let x = 0; x < 32; x++) {
      if (c.at(x, z) !== '~' || (x + z) % 2) continue;
      const [lx, lz] = [edge(x) + 5 + ((x * 5) % 6), edge(z) + 5 + ((z * 3) % 6)];
      prism(part(p, 'leaves'), lx, lz, -2.6, -2.2, 4, 4, 7, x);
      prism(part(p, 'glow'), lx, lz, -2.2, 0.5, 1.6, 0.6, 5, z);
    }
  quad(part(p, 'glow'), [cx - 2, 20, cz + 4.3], [cx + 2, 20, cz + 4.3], [cx + 2, 30, cz + 4.3], [cx - 2, 30, cz + 4.3]);
}

// ---------- interiors (one room chunk: the home and the inn) ----------

/** The open floor x 10..21, z 11..19; the exit mat at (15, 19) with the warp below it (15, 20). */
export const ROOM_EXIT = { x: 15, z: 19 };

export function home(): ChunkSpec {
  const c = new Canvas(' ');
  c.rect(10, 11, 21, 19, '.');
  c.rect(10, 11, 21, 11, 'x');
  c.points('S', [11, 11], [12, 11]).points('p', [10, 12], [21, 12]);
  c.points('B', [19, 11]).points('x', [19, 12]);
  c.points('t', [13, 15], [14, 15]);
  c.rect(14, 17, 17, 18, 'r').put(ROOM_EXIT.x, ROOM_EXIT.z, 'M').put(ROOM_EXIT.x, ROOM_EXIT.z + 1, 'E');
  return { canvas: c, base: 'planks', interior: true, seed: 4 };
}

export function inn(): ChunkSpec {
  const c = new Canvas(' ');
  c.rect(10, 11, 21, 19, '.');
  c.rect(10, 11, 21, 11, 'x');
  c.points('S', [10, 11], [11, 11]).points('c', [21, 11]).points('p', [10, 19], [21, 19]);
  // two counters with a gap each, where the innkeeper (13, 13) and the stall's clerk (18, 13) stand
  c.points('C', [12, 13], [14, 13], [17, 13], [19, 13]);
  c.points('t', [12, 17], [19, 17]);
  c.rect(14, 16, 17, 18, 'r').put(ROOM_EXIT.x, ROOM_EXIT.z, 'M').put(ROOM_EXIT.x, ROOM_EXIT.z + 1, 'E');
  return { canvas: c, base: 'planks', interior: true, seed: 5 };
}
