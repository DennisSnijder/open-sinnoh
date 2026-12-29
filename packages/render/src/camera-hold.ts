import * as THREE from 'three';
import { CHUNK_SIZE, TILE, type MapGrid } from '@opensinnoh/world';
import { DEG } from './camera.ts';

/**
 * Keeps a view that shows more than the DS's off the end of the map. The DS's own picture never reaches past the last
 * trees; a phone's tall one and a wide screen's do, onto black. There the camera stops at the edge and the player walks
 * on toward it, as far as the ground the DS's own picture shows around them stays in view: so a view the DS's size never
 * moves, and the player always sees as far ahead as on the DS.
 *
 * It follows from the place alone, like the camera's rise (camera-rise.ts): every tile has its own shift, what a view
 * from there needs, and the camera takes the largest around it, less by how far off that tile is. So it moves only as
 * the player walks, starts before the edge comes into the picture, and is the same on the way back.
 */

const CHUNK_TILES = CHUNK_SIZE / TILE;
const tileCentre = (t: number) => (t + 0.5) * TILE;

/** The DS's picture. */
const DS_WIDTH = 256;
const DS_HEIGHT = 192;
/** How much of a shift goes with each unit walked: toward the edge all of it (the camera stands still), and along it. */
const TOWARD = 1;
const ALONG = 0.5;
/** Land that ends within this of its cell's side goes on in the next. */
const JOINS = 8;

/** The camera at its target: `pitch` in degrees below the horizon, `tan` the tangent of half the angle 192 rows span. */
export interface HoldLens {
  pitch: number;
  distance: number;
  tan: number;
  /** How far over the player's ground the target is. */
  above: number;
  /** The view in DS pixels. */
  width: number;
  height: number;
  /** Whether the far side is held too. The angled camera looks over it to the horizon: it has a sky there. */
  far: boolean;
}

/** Where the land of a chunk is in its cell (world units from the cell's corner). */
export interface Land {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
export type LandIn = (cell: number) => Land;

/** Where the land ends one way from a tile, and its height there where it hides least of what is past it. */
interface End {
  at: number;
  height: number;
}
type Ends = Record<'north' | 'south' | 'west' | 'east', End | null> & { y: number };

/** What the view covers of the ground at the target's level, from the target (world units). */
interface Cover {
  north: number;
  south: number;
  /** To either side, at the top row, the target's and the bottom one. */
  top: number;
  middle: number;
  bottom: number;
}

function cover({ pitch, distance, tan }: HoldLens, width: number, height: number): Cover {
  const eye = Math.sin(pitch * DEG) * distance;
  const row = (up: number) => {
    const turn = Math.atan((up / DS_HEIGHT) * 2 * tan);
    const down = pitch * DEG - turn;
    // A row over the horizon sees no ground.
    if (down <= 0) return { away: Infinity, side: Infinity };
    return { away: eye / Math.tan(down) - Math.cos(pitch * DEG) * distance, side: ((eye * Math.cos(turn)) / Math.sin(down)) * (width / DS_HEIGHT) * tan };
  };
  const [top, middle, bottom] = [row(height / 2), row(0), row(-height / 2)];
  return { north: top.away, south: -bottom.away, top: top.side, middle: middle.side, bottom: bottom.side };
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export class CameraHold {
  private readonly tiles = new Map<number, Ends | null>();
  private key = '';

  /**
   * How far the camera's target moves (world units) for a player at `target`. `land` is asked for the cells the map has
   * a chunk in; `lands` counts the times it changed.
   */
  at(target: THREE.Vector3, lens: HoldLens, grid: MapGrid, land: LandIn, lands: number): { x: number; z: number } {
    const all = cover(lens, lens.width, lens.height);
    const ds = cover(lens, DS_WIDTH, DS_HEIGHT);
    // What each side shows past the DS's picture: as far as the view may move.
    const most = {
      south: lens.far ? Math.max(0, all.north - ds.north) : 0,
      north: Math.max(0, all.south - ds.south),
      side: Math.max(0, Math.min(all.middle - ds.middle, all.bottom - ds.bottom)),
    };
    const reach = Math.max(most.south, most.north, most.side);
    if (reach < 1) return { x: 0, z: 0 };
    const key = `${grid.matrix.id}|${lens.width}|${lens.height}|${lens.far}|${lands}`;
    // A long walk's tiles are not kept.
    if (key !== this.key || this.tiles.size > 16384) this.tiles.clear();
    this.key = key;
    const spread = reach / ALONG;
    if (!this.nearEnd(target, spread + Math.max(all.middle, lens.far ? all.top : 0), spread + Math.max(all.south, lens.far ? all.north : 0), grid, land)) return { x: 0, z: 0 };
    const eye = Math.sin(lens.pitch * DEG) * lens.distance;
    const back = Math.cos(lens.pitch * DEG) * lens.distance;
    // The sides at the DS picture's top row: a taller view's own is wider still, but held from the far edge.
    const side = lens.far ? ds.top + all.middle - ds.middle : all.middle;
    let [north, south, west, east] = [0, 0, 0, 0];
    // A low camera's phone view sees for miles: no further than the map's own tiles, or more than are kept would be asked for every frame.
    const [x0, x1] = [target.x - spread, target.x + spread].map((v) => clamp(Math.floor(v / TILE), grid.offset.x, grid.offset.x + grid.matrix.width * CHUNK_TILES - 1)) as [number, number];
    const [z0, z1] = [target.z - spread, target.z + spread].map((v) => clamp(Math.floor(v / TILE), grid.offset.z, grid.offset.z + grid.matrix.height * CHUNK_TILES - 1)) as [number, number];
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        const ends = this.ends(x, z, target.y, all, ds, lens.far, grid, land);
        if (!ends) continue;
        const [midX, midZ] = [tileCentre(x), tileCentre(z)];
        // From anywhere on the tile it is the tile's own.
        const [offX, offZ] = [Math.max(0, Math.abs(target.x - midX) - TILE / 2), Math.max(0, Math.abs(target.z - midZ) - TILE / 2)];
        // How much room there is before each end comes into view (less than none: it is in view), at the target's level:
        // land over it hides more past itself, land under it less.
        const seen = (end: End | null, from: number, way: number) => (end ? (end.at - from) * way * (eye / (eye - Math.min(end.height - ends.y - lens.above, eye / 2))) : Infinity);
        const eyeZ = midZ + back;
        const room = {
          north: seen(ends.north, eyeZ, -1) - back - all.north,
          south: seen(ends.south, eyeZ, 1) + back - all.south,
          west: seen(ends.west, midX, -1) - side,
          east: seen(ends.east, midX, 1) - side,
        };
        // Land the view is larger than keeps its near edge, and its middle from side to side. The tiles beside this one may
        // add half a tile past the near edge, where the land folds down (skirts.ts).
        const down = clamp(Math.min(Math.max(0, -room.north), room.south), -most.north, most.south);
        const right = clamp(-room.west > room.east ? (room.east - room.west) / 2 : clamp(0, -room.west, room.east), -most.side, most.side);
        const [near, across] = [offZ * TOWARD + offX * ALONG, offX * TOWARD + offZ * ALONG];
        south = Math.max(south, down - near);
        north = Math.max(north, -down - near);
        east = Math.max(east, right - across);
        west = Math.max(west, -right - across);
      }
    return { x: clamp(east - west, -most.side, most.side), z: clamp(south - north, -most.north, most.south) };
  }

  /** Whether any land ends so near the target that it matters. */
  private nearEnd(target: THREE.Vector3, sideways: number, away: number, grid: MapGrid, land: LandIn): boolean {
    const [x0, x1] = [target.x - sideways, target.x + sideways].map((v) => Math.floor(v / CHUNK_SIZE)) as [number, number];
    const [z0, z1] = [target.z - away, target.z + away].map((v) => Math.floor(v / CHUNK_SIZE)) as [number, number];
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        const l = cellLand(grid, land, x, z);
        if (!l || l.minX > JOINS || l.minZ > JOINS || l.maxX < CHUNK_SIZE - JOINS || l.maxZ < CHUNK_SIZE - JOINS) return true;
      }
    return false;
  }

  /** Where the land ends around a tile; null for a tile nobody stands on. */
  private ends(x: number, z: number, level: number, all: Cover, ds: Cover, far: boolean, grid: MapGrid, land: LandIn): Ends | null {
    const key = z * 65536 + x;
    let ends = this.tiles.get(key);
    if (ends !== undefined) return ends;
    ends = null;
    if (!grid.blocked(x, z)) {
      const [midX, midZ] = [tileCentre(x), tileCentre(z)];
      const y = grid.heightAt(midX, midZ, level);
      const rows = [midZ - (far ? ds.north : 0), midZ + ds.south] as const;
      ends = {
        y,
        north: far ? endOf(grid, land, 'z', -1, midZ, [midX - all.top, midX + all.top], y) : null,
        south: endOf(grid, land, 'z', 1, midZ, [midX - all.middle, midX + all.middle], y),
        west: endOf(grid, land, 'x', -1, midX, rows, y),
        east: endOf(grid, land, 'x', 1, midX, rows, y),
      };
    }
    this.tiles.set(key, ends);
    return ends;
  }
}

function cellLand(grid: MapGrid, land: LandIn, x: number, z: number): Land | undefined {
  const cell = grid.cell(x * CHUNK_TILES, z * CHUNK_TILES);
  return cell !== null && grid.matrix.chunks[cell] ? land(cell) : undefined;
}

/**
 * The nearest end of the land from `from`, going `step` along `axis`, in the cells the `span` across it lies in. A cell
 * that is empty beside the start is no end: going the other way does not help there. Null: none within the next cells.
 */
function endOf(grid: MapGrid, land: LandIn, axis: 'x' | 'z', step: 1 | -1, from: number, span: readonly [number, number], y: number): End | null {
  const start = Math.floor(from / CHUNK_SIZE);
  let end: End | null = null;
  for (let c = Math.floor(span[0] / CHUNK_SIZE); c <= Math.floor(span[1] / CHUNK_SIZE); c++) {
    const across = [Math.max(span[0], c * CHUNK_SIZE), Math.min(span[1], (c + 1) * CHUNK_SIZE)] as const;
    for (let k = start; Math.abs(k - start) <= 2; k += step) {
      const l = axis === 'z' ? cellLand(grid, land, c, k) : cellLand(grid, land, k, c);
      // The land from the cell's near side to its far one, and across them. A strip of it beside the way is no land.
      const [low, high, left, right] = !l ? [0, 0, 0, 0] : axis === 'z' ? [l.minZ, l.maxZ, l.minX, l.maxX] : [l.minX, l.maxX, l.minZ, l.maxZ];
      const strip = Math.min(across[1], c * CHUNK_SIZE + right) - Math.max(across[0], c * CHUNK_SIZE + left) < (across[1] - across[0]) / 2;
      if (strip && k === start) break;
      const [first, last] = step > 0 ? [low, high] : [CHUNK_SIZE - high, CHUNK_SIZE - low];
      const joined = k === start || (first <= JOINS && !strip);
      if (joined && last >= CHUNK_SIZE - JOINS) continue;
      const at = (step > 0 ? k : k + 1) * CHUNK_SIZE + (joined ? step * last : 0);
      const near = axis === 'z' && step > 0;
      const height = heightAlong(grid, axis, at - step * (TILE / 2), across, y, near);
      if (!end || (at - end.at) * step < 0) end = { at, height };
      else if (at === end.at) end.height = near ? Math.max(end.height, height) : Math.min(end.height, height);
      break;
    }
  }
  return end;
}

/** How high the woods' crowns are over their ground. */
const CROWNS = 40;

/**
 * The land's height along its end where the most past it shows: the highest at the near edge, the lowest elsewhere. Woods
 * nobody walks in have no height; their crowns are `CROWNS` over their cell's level, which may be far under the player's (the
 * Battle Frontier's).
 */
function heightAlong(grid: MapGrid, axis: 'x' | 'z', at: number, [from, to]: readonly [number, number], y: number, highest: boolean): number {
  let worst: number | null = null;
  for (let v = Math.min(from + TILE / 2, (from + to) / 2); v <= to; v += 2 * TILE) {
    const h = axis === 'z' ? grid.terrainHeight(v, at, y) : grid.terrainHeight(at, v, y);
    if (h !== null && (worst === null || (highest ? h > worst : h < worst))) worst = h;
  }
  if (worst !== null) return worst;
  const cell = axis === 'z' ? grid.cell(Math.floor(from / TILE), Math.floor(at / TILE)) : grid.cell(Math.floor(at / TILE), Math.floor(from / TILE));
  return highest ? y : Math.min(y, grid.altitude(cell!) + CROWNS);
}
