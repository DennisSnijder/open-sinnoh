import * as THREE from 'three';
import { CHUNK_SIZE } from '@opensinnoh/world';
import { cornersOf } from '../lit.ts';
import { LAVA } from './light-sources.ts';

/**
 * What lies on the ground around the camera, seen from above, in cells of half a tile: where it is open (rain stands in
 * puddles there), where green things grow (leaves fall and fireflies fly there) and where lava is (embers rise there).
 * Read once from each built chunk's triangles, by material name and texture colour: the ROM calls Snowpoint's snow and
 * Route 227's ash `ngrass` like any lawn.
 */

/** A cell's side, world units, and the cells across a chunk. */
const CELL = 8;
const CELLS = CHUNK_SIZE / CELL;
/** Cells across the map around the camera, and how many the camera may go from its middle before it moves. */
const SIZE = 160;
const STRAY = 16;
/** World units the map spans. */
export const GROUND_SPAN = SIZE * CELL;
/** Something this far under open ground (a pond's bed, the sea below a cliff) does not cover it, world units. */
const UNDER = 2;

/** Ground that rain can stand on: lawn, earth and paths. Not a beach, a marsh, a bridge, rock, or the shade under a tree. */
const SOIL = /^(im:)*(ngrass|bf_ngrass|lgreenp?|nsandp?|hage|grass|path|earth|dirt)$/;
/** What grows, where its texture is green. */
const PLANT = /grass|lgreen|nectgr|tree|hana|pine|leaves|canopy|tshadow/;

export const OPEN = 1;
export const GROWS = 2;
export const LAVA_CELL = 4;

const bare = (material: string) => material.replace(/_lm\d+$/, '');

const greens = new WeakMap<object, boolean>();
/** Whether a texture is mostly green. */
function isGreen({ map }: THREE.MeshBasicMaterial): boolean {
  const image = map?.image as ImageBitmap | undefined;
  if (!image) return false;
  let green = greens.get(image);
  if (green === undefined) {
    const g = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d', { willReadFrequently: true })!;
    g.drawImage(image, 0, 0);
    greens.set(image, (green = greenPixels(g.getImageData(0, 0, image.width, image.height).data)));
  }
  return green;
}

export function greenPixels(px: ArrayLike<number>): boolean {
  const sum = [0, 0, 0];
  for (let i = 0; i < px.length; i += 4) if (px[i + 3]! > 127) for (let k = 0; k < 3; k++) sum[k]! += px[i + k]!;
  return sum[1]! > sum[0]! * 1.15 && sum[1]! > sum[2]! * 1.15;
}

/** Calls `hit` for every cell that the triangle a, b, c (x, z in cells) touches, seen from above. */
function cells(a: readonly [number, number], b: readonly [number, number], c: readonly [number, number], hit: (cell: number) => void): void {
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) + 0.02));
  const x1 = Math.min(CELLS - 1, Math.ceil(Math.max(a[0], b[0], c[0]) - 0.02) - 1);
  const z0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) + 0.02));
  const z1 = Math.min(CELLS - 1, Math.ceil(Math.max(a[1], b[1], c[1]) - 0.02) - 1);
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const edges = [[a, b], [b, c], [c, a]] as const;
  for (let z = z0; z <= z1; z++)
    for (let x = x0; x <= x1; x++) {
      // Outside when the cell's corner farthest inward still lies outside of an edge. A wall has no inside: its box counts.
      const out =
        Math.abs(area) > 1e-3 &&
        edges.some(([p, q]) => {
          const [nx, nz] = area > 0 ? [p[1] - q[1], q[0] - p[0]] : [q[1] - p[1], p[0] - q[0]];
          return nx * (x + (nx > 0 ? 1 : 0) - p[0]) + nz * (z + (nz > 0 ? 1 : 0) - p[1]) < 1e-3;
        });
      if (!out) hit(z * CELLS + x);
    }
}

/** A built chunk's cells, row by row from its north-west corner. `green`: whether a material's texture is. */
export function chunkCells(chunk: THREE.Object3D, green: (material: THREE.MeshBasicMaterial) => boolean = isGreen): Uint8Array {
  const out = new Uint8Array(CELLS * CELLS);
  const soil = new Float32Array(CELLS * CELLS).fill(-Infinity);
  const cover = new Float32Array(CELLS * CELLS).fill(-Infinity);
  /** The highest that grows. */
  const plant = new Float32Array(CELLS * CELLS).fill(-Infinity);
  chunk.updateWorldMatrix(true, true);
  const home = chunk.matrixWorld.clone().invert();
  const at = new THREE.Matrix4();
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  chunk.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const material = mesh.material as THREE.MeshBasicMaterial;
    const name = bare(material.name);
    const top = SOIL.test(name) ? soil : cover;
    const grows = PLANT.test(name) && green(material);
    const lava = LAVA.test(name);
    const p = (mesh.geometry as THREE.BufferGeometry).attributes.position!;
    at.multiplyMatrices(home, mesh.matrixWorld);
    const [from, to] = cornersOf(mesh.geometry as THREE.BufferGeometry);
    for (let i = from; i < to; i += 3) {
      for (const [k, v] of [a, b, c].entries()) v.fromBufferAttribute(p, i + k).applyMatrix4(at);
      const y = Math.max(a.y, b.y, c.y);
      // A chunk's origin is its middle.
      const [p0, p1, p2] = [a, b, c].map((v): [number, number] => [v.x / CELL + CELLS / 2, v.z / CELL + CELLS / 2]) as [[number, number], [number, number], [number, number]];
      cells(p0, p1, p2, (cell) => {
        if (y > top[cell]!) top[cell] = y;
        if (grows && y > plant[cell]!) plant[cell] = y;
        if (lava) out[cell]! |= LAVA_CELL;
      });
    }
  });
  for (let i = 0; i < out.length; i++) {
    if (soil[i]! > cover[i]! + UNDER) out[i]! |= OPEN;
    // Under snow or a house nothing does.
    if (plant[i]! > -Infinity && plant[i]! >= Math.max(soil[i]!, cover[i]!)) out[i]! |= GROWS;
  }
  return out;
}

/** How far each open cell is from the nearest that is not, in cells (to a tenth); 0 where it is not open. */
export function room(open: Float32Array, size: number): Float32Array {
  const out = open.map((v) => (v ? Infinity : 0));
  const pass = (from: number, step: number) => {
    for (let i = from; i >= 0 && i < out.length; i += step) {
      const x = i % size;
      if (!out[i]) continue;
      // Past the edge nothing is open.
      if (x === 0 || x === size - 1 || i < size || i >= size * (size - 1)) out[i] = 1;
      else out[i] = Math.min(out[i]!, out[i - step]! + 1, out[i - step * size]! + 1, out[i - step * (size + 1)]! + 1.4, out[i - step * (size - 1)]! + 1.4);
    }
  };
  pass(0, 1);
  pass(out.length - 1, -1);
  return out;
}

/** Puddles, world units: at most one in every square of `each`, of a radius `least` to `most`, `edge` clear of what is not open. */
const PUDDLES = { each: 80, least: 9, most: 26, edge: 5, share: 0.85, onLawn: 0.45 };
/** Texels across the puddles' texture, and how deep (world units) its values reach to each side of the water's edge. */
const FINE = SIZE * 2;
export const PUDDLE_DEPTH = 24;

export interface Puddle {
  x: number;
  z: number;
  radius: number;
  /** The way its smaller part lies, radians. */
  turn: number;
}

/** A number of 0..1 that a place always has. */
const chance = (x: number, z: number, n: number) => {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(n, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** The puddles in a window of cells from the world place `x0`, `z0`: always the same ones at the same place. */
export function puddlesIn(open: Float32Array, grows: Float32Array, x0: number, z0: number): Puddle[] {
  const space = room(open, SIZE);
  const { each, least, most, edge } = PUDDLES;
  const out: Puddle[] = [];
  for (let j = Math.ceil(z0 / each); j * each < z0 + GROUND_SPAN; j++)
    for (let i = Math.ceil(x0 / each); i * each < x0 + GROUND_SPAN; i++) {
      const [x, z] = [(i + 0.2 + 0.6 * chance(i, j, 0)) * each, (j + 0.2 + 0.6 * chance(i, j, 1)) * each];
      const [cx, cz] = [Math.floor((x - x0) / CELL), Math.floor((z - z0) / CELL)];
      if (cx >= SIZE || cz >= SIZE) continue;
      const cell = cz * SIZE + cx;
      if (chance(i, j, 2) > (grows[cell]! > 0.3 ? PUDDLES.onLawn : PUDDLES.share)) continue;
      const radius = Math.min(least + (most - least) * chance(i, j, 3), (space[cell]! - 0.5) * CELL - edge);
      if (radius >= least) out.push({ x, z, radius, turn: chance(i, j, 4) * 2 * Math.PI });
    }
  return out;
}

/** How far (x, z) lies inside a puddle, world units; negative outside. Two rounds that run into each other. */
export function insidePuddle(p: Puddle, x: number, z: number): number {
  const round = (off: number, share: number) => share * p.radius - Math.hypot(x - p.x - Math.cos(p.turn) * off * p.radius, z - p.z - Math.sin(p.turn) * off * p.radius);
  const [a, b] = [round(-0.3, 0.7), round(0.5, 0.5)];
  const k = 0.5 * p.radius;
  const t = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.max(a, b) + (t * t * k) / 4;
}

/** `cells` blurred over `r` cells to each side, twice, across and down: soft, in the same units. */
function blur(field: Float32Array, r: number): void {
  const line = new Float32Array(SIZE);
  for (let pass = 0; pass < 2; pass++)
    for (const [step, next] of [[1, SIZE], [SIZE, 1]] as const)
      for (let row = 0; row < SIZE; row++) {
        const from = row * next;
        let sum = 0;
        for (let i = -r; i < SIZE; i++) {
          if (i + r < SIZE) sum += field[from + (i + r) * step]!;
          if (i - r - 1 >= 0) sum -= field[from + (i - r - 1) * step]!;
          if (i >= 0) line[i] = sum / (2 * r + 1);
        }
        for (let i = 0; i < SIZE; i++) field[from + i * step] = line[i]!;
      }
}

export class GroundMap {
  private readonly data = new Uint8Array(SIZE * SIZE * 4);
  /** Growth (green) and lava (blue), softly blurred. */
  readonly texture = new THREE.DataTexture(this.data, SIZE, SIZE);
  private readonly depths = new Uint8Array(FINE * FINE);
  /** How far inside a puddle a place is: half at the water's edge, `PUDDLE_DEPTH` world units to each end. */
  readonly puddles = new THREE.DataTexture(this.depths, FINE, FINE, THREE.RedFormat);
  /** The world x, z of the textures' north-west corner. */
  readonly corner = new THREE.Vector2(-1e9, -1e9);
  private readonly read = new WeakMap<THREE.Object3D, Uint8Array>();
  private chunks: readonly THREE.Object3D[] = [];

  constructor() {
    for (const t of [this.texture, this.puddles]) t.magFilter = t.minFilter = THREE.LinearFilter;
  }

  update(chunks: readonly THREE.Object3D[], target: THREE.Vector3): void {
    const middle = (v: number) => Math.round(v / CELL / STRAY) * STRAY;
    const strayed = (v: number, corner: number) => !(Math.abs(v / CELL - SIZE / 2 - corner / CELL) <= STRAY);
    const moved = strayed(target.x, this.corner.x) || strayed(target.z, this.corner.y);
    if (!moved && chunks.length === this.chunks.length && chunks.every((c, i) => c === this.chunks[i])) return;
    // One chunk is read a frame: a map loads nine at once.
    const unread = chunks.filter((c) => !this.read.has(c));
    if (unread.length) this.read.set(unread[0]!, chunkCells(unread[0]!));
    if (unread.length > 1) return;
    this.chunks = [...chunks];
    if (moved) this.corner.set((middle(target.x) - SIZE / 2) * CELL, (middle(target.z) - SIZE / 2) * CELL);
    const [open, grows, lava] = [OPEN, GROWS, LAVA_CELL].map(() => new Float32Array(SIZE * SIZE)) as [Float32Array, Float32Array, Float32Array];
    for (const chunk of chunks) {
      const have = this.read.get(chunk)!;
      const [cx, cz] = [Math.round((chunk.position.x - this.corner.x) / CELL) - CELLS / 2, Math.round((chunk.position.z - this.corner.y) / CELL) - CELLS / 2];
      for (let j = Math.max(0, -cz); j < CELLS && j + cz < SIZE; j++)
        for (let i = Math.max(0, -cx); i < CELLS && i + cx < SIZE; i++) {
          const bits = have[j * CELLS + i]!;
          if (!bits) continue;
          const at = (j + cz) * SIZE + i + cx;
          if (bits & OPEN) open[at] = 1;
          if (bits & GROWS) grows[at] = 1;
          if (bits & LAVA_CELL) lava[at] = 1;
        }
    }
    blur(grows, 1);
    blur(lava, 3);
    for (let i = 0; i < SIZE * SIZE; i++) {
      // The last cells are empty: they stand for all that lies past them.
      if (i < SIZE || i >= SIZE * (SIZE - 1) || i % SIZE === 0 || i % SIZE === SIZE - 1) {
        this.data.fill(0, i * 4, i * 4 + 4);
        continue;
      }
      this.data[i * 4 + 1] = grows[i]! * 255;
      this.data[i * 4 + 2] = Math.min(1, lava[i]! * 2) * 255;
    }
    this.texture.needsUpdate = true;
    this.depths.fill(0);
    const texel = GROUND_SPAN / FINE;
    for (const p of puddlesIn(open, grows, this.corner.x, this.corner.y)) {
      const [x, z] = [p.x - this.corner.x, p.z - this.corner.y];
      const reach = p.radius + PUDDLE_DEPTH;
      for (let j = Math.max(1, Math.floor((z - reach) / texel)); j < FINE - 1 && j * texel < z + reach; j++)
        for (let i = Math.max(1, Math.floor((x - reach) / texel)); i < FINE - 1 && i * texel < x + reach; i++) {
          const deep = insidePuddle(p, this.corner.x + (i + 0.5) * texel, this.corner.y + (j + 0.5) * texel);
          const at = j * FINE + i;
          this.depths[at] = Math.max(this.depths[at]!, 127.5 + (deep / PUDDLE_DEPTH) * 127.5);
        }
    }
    this.puddles.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    this.puddles.dispose();
  }
}
