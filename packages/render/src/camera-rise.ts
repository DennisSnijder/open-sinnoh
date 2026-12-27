import { reducedMotion } from './motion.ts';
import * as THREE from 'three';
import type { MapGrid } from '@opensinnoh/world';
import { DEG } from './camera.ts';
import { meshesOf } from './lit.ts';

/**
 * How far the angled camera rises toward the DS's angle (enhanced/config.ts): where trees, roofs or cliffs south of the
 * player would hide much of the ground around it, or the player, and the DS's angle would show it. It follows from
 * the place alone: every tile has its own rise, and the camera takes the mean of the tiles around it. So it moves only
 * as the player walks, starts before the trees are reached, stays level along a row of them, and is the same on the way
 * back. It follows that mean softly, by the game's ticks, not by the frames drawn.
 */

/** World units to a tile, and to a cell of a chunk's heights. */
const TILE = 16;
const CELL = 8;
const CHUNK = 512;
const CELLS = CHUNK / CELL;

/** The ground that is looked at from a tile, in tiles from it: so many to either side, behind (north) and in front. */
const SIDE = 7;
const BEHIND = 2;
const FRONT = 6;
/** The player's share of what is looked at, and the heights over its feet that stand for it. */
const PLAYER = 0.3;
const BODY = [3, 11, 19] as const;
/** Ground so far over the player's is a wall, a roof or a canopy itself: nobody looks for what is on it. */
const RAISED = 12;
/** The share that the DS's angle shows and the low one hides: from here the camera rises, and here it is at the DS's angle. */
const STARTS = 0.1;
const FULL = 0.3;
/** The tiles whose mean the camera takes: so many around it. The higher ones count for more (the mean of their squares). */
const AROUND = 7;
/** A mean up to this leaves the camera down (a lamp post, a lone tree), and one from this takes it all the way. */
const LEVEL = [0.12, 0.75] as const;

/** The part of the way to the place's rise that the camera goes in a tick, and how far its target may move in one (more is a new place). */
const EASE = 0.15;
const JUMP = 4 * TILE;

/** How far from the camera's target heights are read (world units): the chunks there must be built. */
export const RISE_REACH = (AROUND + FRONT + 5) * TILE;

/** The highest point of a built chunk over each cell (world units); -Infinity where nothing is. */
class Tops {
  readonly at = new Float32Array(CELLS * CELLS).fill(-Infinity);
  highest = -Infinity;

  constructor(group: THREE.Group) {
    group.updateWorldMatrix(true, true);
    const { x: midX, z: midZ } = group.position;
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const mesh of meshesOf(group)) {
      const { index, attributes } = mesh.geometry;
      const positions = attributes.position!;
      const corner = (v: THREE.Vector3, i: number) => v.fromBufferAttribute(positions, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
      for (let i = 0; i < (index ?? positions).count; i += 3) {
        corner(a, i);
        corner(b, i + 1);
        corner(c, i + 2);
        // Points over the face, less than a cell apart.
        const steps = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / CELL));
        for (let p = 0; p <= steps; p++)
          for (let q = 0; q <= steps - p; q++) {
            const [u, v] = [p / steps, q / steps];
            const x = Math.floor((a.x + (b.x - a.x) * u + (c.x - a.x) * v - midX + CHUNK / 2) / CELL);
            const z = Math.floor((a.z + (b.z - a.z) * u + (c.z - a.z) * v - midZ + CHUNK / 2) / CELL);
            if (x < 0 || z < 0 || x >= CELLS || z >= CELLS) continue;
            const y = a.y + (b.y - a.y) * u + (c.y - a.y) * v;
            const k = z * CELLS + x;
            if (y > this.at[k]!) this.at[k] = y;
            if (y > this.highest) this.highest = y;
          }
      }
    }
  }
}
const built = new WeakMap<THREE.Group, Tops>();
function topsOf(group: THREE.Group): Tops {
  let tops = built.get(group);
  if (!tops) built.set(group, (tops = new Tops(group)));
  return tops;
}

/** Where the camera is from its target at a pitch (degrees below the horizon). */
export interface RiseLens {
  low: number;
  ds: number;
  distance: number;
}

/** What the rise is worked out from. `chunkAt`: the built chunk over a tile, null while it builds, undefined where there is none. */
export interface RisePlace {
  grid: MapGrid;
  chunkAt(tileX: number, tileZ: number): THREE.Group | null | undefined;
  lens: RiseLens;
}

/** The highest point over a place on the map (world units), -Infinity where nothing is. */
export type TopAt = (x: number, z: number) => number;

/** A tile's own rise, 0 (the low angle) to 1 (the DS's), for someone standing at `x`, `y`, `z` (world units). */
export function riseAt(x: number, y: number, z: number, top: TopAt, highest: number, { low, ds, distance }: RiseLens): number {
  const eyes = [low, ds].map((pitch) => [y + Math.sin(pitch * DEG) * distance, z + Math.cos(pitch * DEG) * distance] as const);
  /** Whether something stands between a point and the camera. */
  const hidden = (px: number, py: number, pz: number, [eyeY, eyeZ]: readonly [number, number]): boolean => {
    const steps = (eyeZ - pz) / CELL;
    const [dx, dy] = [(x - px) / steps, (eyeY - py) / steps];
    for (let i = 1; i < steps; i++) {
      const at = py + dy * i;
      if (at > highest) return false;
      if (top(px + dx * i, pz + CELL * i) > at) return true;
    }
    return false;
  };
  /** What the DS's angle shows of a point and the low one hides: 1, or -1 the other way round. */
  const gain = (px: number, py: number, pz: number) => +hidden(px, py, pz, eyes[0]!) - +hidden(px, py, pz, eyes[1]!);
  let ground = 0;
  let all = 0;
  for (let i = -SIDE; i <= SIDE; i++)
    for (let j = -BEHIND; j <= FRONT; j++) {
      const weight = 1 - Math.abs(i) / (SIDE + 2);
      all += weight;
      const [px, pz] = [x + i * TILE, z + j * TILE];
      const py = top(px, pz);
      if (py > -Infinity && py <= y + RAISED) ground += weight * gain(px, py + 1, pz);
    }
  const player = BODY.reduce((sum, up) => sum + gain(x, y + up, z), 0) / BODY.length;
  return THREE.MathUtils.clamp((ground / all * (1 - PLAYER) + player * PLAYER - STARTS) / (FULL - STARTS), 0, 1);
}

/** The camera's rise over a map: the tiles' own, each worked out once while the player walks. */
export class CameraRise {
  private readonly calm = reducedMotion();
  private tiles = new Map<string, number>();
  private key = '';
  /** The rise at the last tick and the one before, and where the camera looked at then. */
  private now: { tick: number; loads: number; at: THREE.Vector3; prev: number; cur: number; whole: boolean } | null = null;
  /** No chunk that was looked at still builds. */
  private whole = true;

  /**
   * The rise (0..1) at a tick and the frame's part of it. `target`: where the DS camera looks at that tick; `loads`: the map load
   * it belongs to. Under "reduce motion" the camera keeps its low angle: going up and down as one walks is motion nobody asked for.
   */
  at(target: THREE.Vector3, tick: number, alpha: number, loads: number, place: RisePlace): number {
    if (this.calm.matches) {
      this.now = null;
      return 0;
    }
    let s = this.now;
    // A new place is seen from its own height at once, as soon as the land around it is built.
    if (!s || !s.whole || s.loads !== loads || tick < s.tick || s.at.distanceTo(target) > JUMP * (tick - s.tick)) {
      this.whole = true;
      const cur = this.around(target, place);
      s = this.now = { tick, loads, at: target.clone(), prev: cur, cur, whole: this.whole };
    }
    // The ticks since the last frame, one by one, along the way the target went.
    const [from, start] = [s.at.clone(), s.tick];
    while (s.tick < tick) {
      s.tick++;
      s.at.lerpVectors(from, target, (s.tick - start) / (tick - start));
      s.prev = s.cur;
      s.cur += (this.around(s.at, place) - s.cur) * EASE;
    }
    return s.prev + (s.cur - s.prev) * alpha;
  }

  /** The mean of the tiles' rises around a place. */
  private around(target: THREE.Vector3, place: RisePlace): number {
    const { grid, lens } = place;
    const key = `${grid.matrix.id}|${lens.low}|${lens.ds}|${lens.distance}`;
    // A long walk's tiles are not kept.
    if (key !== this.key || this.tiles.size > 4096) this.tiles.clear();
    this.key = key;
    let sum = 0;
    let all = 0;
    const [midX, midZ] = [target.x / TILE - 0.5, target.z / TILE - 0.5];
    for (let z = Math.ceil(midZ - AROUND); z <= midZ + AROUND; z++)
      for (let x = Math.ceil(midX - AROUND); x <= midX + AROUND; x++) {
        const off = ((x - midX) ** 2 + (z - midZ) ** 2) / AROUND ** 2;
        if (off >= 1 || grid.blocked(x, z)) continue;
        const weight = (1 - off) ** 2;
        all += weight;
        sum += weight * this.tile(x, z, target.y, place) ** 2;
      }
    return all && THREE.MathUtils.smoothstep(Math.sqrt(sum / all), ...LEVEL);
  }

  private tile(x: number, z: number, level: number, { grid, chunkAt, lens }: RisePlace): number {
    const [wx, wz] = [(x + 0.5) * TILE, (z + 0.5) * TILE];
    const y = grid.heightAt(wx, wz, level);
    const key = `${x},${z},${Math.round(y)}`;
    let rise = this.tiles.get(key);
    if (rise !== undefined) return rise;
    let whole = true;
    let highest = -Infinity;
    // The chunks a look from here can reach, by their corner nearest the origin.
    const chunks = new Map<number, Tops | null>();
    const chunkOf = (px: number, pz: number) => {
      const [cx, cz] = [Math.floor(px / CHUNK), Math.floor(pz / CHUNK)];
      let tops = chunks.get(cz * 65536 + cx);
      if (tops === undefined) {
        const group = chunkAt(cx * (CHUNK / TILE), cz * (CHUNK / TILE));
        if (group === null) whole = false;
        chunks.set(cz * 65536 + cx, (tops = group ? topsOf(group) : null));
      }
      return tops;
    };
    for (const px of [wx - SIDE * TILE, wx + SIDE * TILE]) for (const pz of [wz - BEHIND * TILE, wz + CHUNK / 2]) highest = Math.max(highest, chunkOf(px, pz)?.highest ?? -Infinity);
    const top: TopAt = (px, pz) => {
      const tops = chunkOf(px, pz);
      if (!tops) return -Infinity;
      return tops.at[Math.floor((((pz % CHUNK) + CHUNK) % CHUNK) / CELL) * CELLS + Math.floor((((px % CHUNK) + CHUNK) % CHUNK) / CELL)]!;
    };
    rise = riseAt(wx, y, wz, top, highest, lens);
    if (whole) this.tiles.set(key, rise);
    else this.whole = false;
    return rise;
  }
}
