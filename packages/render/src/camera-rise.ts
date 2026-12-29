import { reducedMotion } from './motion.ts';
import * as THREE from 'three';
import { CHUNK_SIZE, TILE, type MapGrid } from '@opensinnoh/world';
import { CELL, CELLS, raiseTops } from './bake/tops.ts';
import { DEG } from './camera.ts';
import { cornersOf, meshesOf } from './lit.ts';

/**
 * How far the angled camera stands above its low angle, toward the DS's (enhanced/config.ts). Each place has one angle:
 * the more of its ground trees, roofs and cliffs would hide at the low angle and not at the DS's, the higher. So the
 * camera is still while the player walks around in a town, and only goes, slowly, to another angle on the way into the
 * next map, or along a long route whose far end is another kind of land. What still hides the player is cut away
 * (cutaway.ts). It goes by the game's ticks, not by the frames drawn.
 */

const CHUNK_TILES = CHUNK_SIZE / TILE;

/** The rows of a chunk that are looked at: from the ones south of them the view leaves it before it is over the trees. */
const ROWS = 24;
/** What is looked for on a tile: its ground and a person's middle and head (world units over it). */
const BODY = [1, 11, 19] as const;
/** Ground so far over a tile's own height is a wall, a roof or a canopy: nobody stands there. */
const RAISED = 12;
/** The share that only the low angle hides: up to this the camera stays low, and from this it stands at its highest. */
const SHARE = [0.04, 0.15] as const;
/** The highest, as a part of the way to the DS's angle: past it the look ahead that the angled camera is for is gone. */
const HIGHEST = 0.75;
/** The same in a town or city: its house fronts are what one comes to see, and whoever a roof hides is cut free. */
const HIGHEST_IN_TOWN = 0.48;

/** A change starts and ends softly: the rise follows a value that follows the place's, each by one part in so many a tick. */
const EASE = 60;
/** How far the target may move in a tick (more is a new place). */
const JUMP = 4 * TILE;

/** The highest points of the built chunks the map's worker looked over (bake/tops.ts). */
const known = new WeakMap<THREE.Group, Float32Array>();
export const keepTops = (group: THREE.Group, tops: Float32Array): void => void known.set(group, tops);

/** The highest point of a built chunk over each cell; -Infinity where nothing is. One built for another look is looked over here. */
function topsOf(group: THREE.Group): Float32Array {
  const have = known.get(group);
  if (have) return have;
  group.updateWorldMatrix(true, true);
  const tops = new Float32Array(CELLS * CELLS).fill(-Infinity);
  const corner = new THREE.Vector3();
  for (const mesh of meshesOf(group)) {
    const { index, attributes } = mesh.geometry;
    const [from, to] = cornersOf(mesh.geometry);
    const positions = new Float32Array((to - from) * 3);
    for (let i = from; i < to; i++) corner.fromBufferAttribute(attributes.position!, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld).sub(group.position).toArray(positions, (i - from) * 3);
    raiseTops(tops, positions, group.position.y);
  }
  known.set(group, tops);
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
  town?: boolean;
}

/** How much of a chunk's walkable ground, and of a person on it, only the low angle hides (in tiles), and how many tiles it has. */
interface Hidden {
  hidden: number;
  tiles: number;
}

function hiddenIn(group: THREE.Group, grid: MapGrid, { low, ds, distance }: RiseLens): Hidden {
  const at = topsOf(group);
  const { x: midX, y: level, z: midZ } = group.position;
  const [west, north] = [midX - CHUNK_SIZE / 2, midZ - CHUNK_SIZE / 2];
  const eyes = [low, ds].map((pitch) => [Math.sin(pitch * DEG) * distance, Math.cos(pitch * DEG) * distance] as const);
  /** Whether something south of a point of the chunk, `y` high and `up` over its tile's ground, stands before the camera (0 or 1). */
  const hides = (column: number, row: number, y: number, up: number, [eyeY, eyeZ]: readonly [number, number]): number => {
    for (let i = 1; row + i < CELLS; i++) if (at[(row + i) * CELLS + column]! > y + up + ((eyeY - up) * i * CELL) / eyeZ) return 1;
    return 0;
  };
  const out = { hidden: 0, tiles: 0 };
  for (let z = 0; z < ROWS; z++)
    for (let x = 0; x < CHUNK_TILES; x++) {
      const [wx, wz] = [west + (x + 0.5) * TILE, north + (z + 0.5) * TILE];
      if (grid.blocked(Math.floor(wx / TILE), Math.floor(wz / TILE))) continue;
      const y = grid.heightAt(wx, wz, level);
      const [column, row] = [Math.floor(((x + 0.5) * TILE) / CELL), Math.floor(((z + 0.5) * TILE) / CELL)];
      if (at[row * CELLS + column]! > y + RAISED) continue;
      out.tiles++;
      for (const up of BODY) out.hidden += (hides(column, row, y, up, eyes[0]!) - hides(column, row, y, up, eyes[1]!)) / BODY.length;
    }
  return out;
}

/** The camera's rise over a map. */
export class CameraRise {
  private readonly calm = reducedMotion();
  /** By chunk and lens, once each: a town the player comes back to is known before it is built again. */
  private readonly chunks = new Map<string, Hidden>();
  /** At the last tick: where the camera looked, the place's rise, what follows it, and the rise at the tick before and then. */
  private now: { tick: number; loads: number; at: THREE.Vector3; whole: boolean; aim: number; near: number; prev: number; cur: number } | null = null;

  /** A new place's angle waits for chunks that still build. */
  get waits(): boolean {
    return this.now?.whole === false;
  }

  /**
   * The rise (0..1) at a tick and the frame's part of it. `target`: where the DS camera looks at that tick; `loads`: the map load
   * it belongs to. Under "reduce motion" the camera keeps its low angle.
   */
  at(target: THREE.Vector3, tick: number, alpha: number, loads: number, place: RisePlace): number {
    if (this.calm.matches) {
      this.now = null;
      return 0;
    }
    let s = this.now;
    // A new place is seen from its own height at once, as soon as the land around it is built.
    if (!s || !s.whole || s.loads !== loads || tick < s.tick || s.at.distanceTo(target) > JUMP * (tick - s.tick)) {
      const { rise, whole } = this.placeRise(target, place);
      s = this.now = { tick, loads, at: target.clone(), whole, aim: rise, near: rise, prev: rise, cur: rise };
    }
    // The ticks since the last frame, one by one, along the way the target went.
    const [from, start] = [s.at.clone(), s.tick];
    while (s.tick < tick) {
      s.tick++;
      s.at.lerpVectors(from, target, (s.tick - start) / (tick - start));
      const { rise, whole } = this.placeRise(s.at, place);
      if (whole) s.aim = rise;
      s.near += (s.aim - s.near) / EASE;
      s.prev = s.cur;
      s.cur += (s.near - s.cur) / EASE;
    }
    return s.prev + (s.cur - s.prev) * alpha;
  }

  /** The rise of the map a point is on, by its chunks around the point's: a town's are all among them. `whole`: they are all built. */
  private placeRise({ x, z }: THREE.Vector3, { grid, chunkAt, lens, town }: RisePlace): { rise: number; whole: boolean } {
    const [tileX, tileZ] = [Math.floor(x / TILE), Math.floor(z / TILE)];
    const { zones, chunks } = grid.matrix;
    const here = grid.cell(tileX, tileZ);
    let [hidden, tiles, whole] = [0, 0, true];
    for (const dz of [-CHUNK_TILES, 0, CHUNK_TILES])
      for (const dx of [-CHUNK_TILES, 0, CHUNK_TILES]) {
        const cell = grid.cell(tileX + dx, tileZ + dz);
        if (cell === null || here === null || !chunks[cell] || zones?.[cell] !== zones?.[here]) continue;
        const key = `${chunks[cell]}|${lens.low}|${lens.ds}|${lens.distance}`;
        let part = this.chunks.get(key);
        if (!part) {
          const group = chunkAt(tileX + dx, tileZ + dz);
          if (!group) {
            whole = false;
            continue;
          }
          this.chunks.set(key, (part = hiddenIn(group, grid, lens)));
        }
        hidden += part.hidden;
        tiles += part.tiles;
      }
    return { rise: tiles ? THREE.MathUtils.clamp((hidden / tiles - SHARE[0]) / (SHARE[1] - SHARE[0]), 0, 1) * (town ? HIGHEST_IN_TOWN : HIGHEST) : 0, whole };
  }
}
