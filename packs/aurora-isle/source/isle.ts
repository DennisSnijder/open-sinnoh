// The three places as the engine loads them: chunks, their models, the props that stand on them, and the ring of sea.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hash } from './lib/image.ts';
import { Ground, TILE, type GroundStyle } from './lib/ground.ts';
import { Mesh, type Vec2, type Vec3 } from './lib/mesh.ts';
import * as model from './models.ts';

const M = 'aurora-isle';
const map = (file: string) => readFileSync(join(import.meta.dirname, file), 'utf8').trimEnd().split('\n');

/** Tile behaviours by the game's numbers (`tileBehaviors`). */
const B = { NONE: 0, GRASS: 2, CAVE_FLOOR: 8, ICE: 32, REFLECTIVE: 44, ENTRANCE_SOUTH: 101, DOOR: 105, WARP_NORTH: 110, WARP_SOUTH: 111, SNOW_DEEP: 161, SNOW: 168 } as const;
const BLOCKED = 0x8000;

/**
 * The island's cover letters: `p` a trodden way, `g` tall grass, `d` a drift, `i` ice, `s` shingle, `T` and `t` trees,
 * `r` a rock, `x` nothing to see but in the way.
 */
const ISLE: GroundStyle = {
  flat: 'snow',
  slope: 'cliff',
  shore: 'shingle',
  steps: 'steps',
  lip: 'lip',
  surf: 'surf',
  behaviour: B.SNOW,
  rough: 9,
  layers: [
    { material: 'beach', letters: 's', lift: 0.3 },
    { material: 'drift', letters: 'd', lift: 0.4 },
    { material: 'path', letters: 'p', lift: 0.5 },
    { material: 'ice', letters: 'i', lift: 0.5 },
  ],
  covers: { p: { behaviour: B.NONE }, g: { behaviour: B.GRASS }, d: { behaviour: B.SNOW_DEEP }, i: { behaviour: B.ICE }, s: { behaviour: B.NONE }, T: { blocked: true }, t: { blocked: true }, r: { blocked: true }, x: { blocked: true } },
};

/** The cave's: `s` frost on the floor, `i` ice, `R` a boulder on it, `c` a cluster of ice, `x` the rock overhead. */
const CAVE: GroundStyle = {
  flat: 'cave-floor',
  slope: 'cave-wall',
  roof: { level: 3, material: 'cave-roof' },
  behaviour: B.CAVE_FLOOR,
  rough: 5,
  layers: [
    { material: 'frost', letters: 's', lift: 0.3 },
    { material: 'ice', letters: 'iR', lift: 0.5 },
  ],
  covers: { i: { behaviour: B.ICE }, R: { blocked: true }, c: { blocked: true }, x: { blocked: true } },
};

export interface Placement {
  prop: string;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export interface Chunk {
  tiles: number[];
  terrain: ReturnType<Ground['terrain']>;
  model: Mesh;
  props: Placement[];
}

/** The island's first tile in its matrix: one chunk of sea lies around it. Its scripts and events count from here too. */
export const SHORE = 32;

/** Something standing on the island: a prop at a tile position (its middle), and the tiles it takes. */
interface Thing {
  prop: string;
  x: number;
  z: number;
  turn?: number;
  size?: number;
  /** Above the ground there. */
  up?: number;
  blocks?: [x: number, z: number, width: number, depth: number];
}

const THINGS: Thing[] = [
  { prop: 'house', x: 34.5, z: 29.5, blocks: [32, 28, 5, 4] },
  { prop: 'doorway', x: 34.5, z: 31.27 },
  { prop: 'door', x: 34.5, z: 31.3 },
  { prop: 'tower', x: 31.5, z: 13.5, blocks: [29, 11, 5, 5] },
  { prop: 'tent-red', x: 25.5, z: 44.9, turn: 14, blocks: [24, 44, 3, 2] },
  { prop: 'tent-blue', x: 29, z: 44.6, turn: -8, blocks: [28, 44, 2, 2] },
  { prop: 'campfire', x: 27.5, z: 48.5, blocks: [27, 48, 1, 1] },
  { prop: 'crates', x: 22.5, z: 44.9, turn: 8, blocks: [22, 44, 1, 2] },
  { prop: 'crates', x: 30.5, z: 51.5, turn: 96, size: 0.9, blocks: [30, 51, 1, 1] },
  { prop: 'telescope', x: 37.5, z: 15.5, blocks: [37, 15, 1, 1] },
  { prop: 'snowman', x: 23.5, z: 48.5, turn: 20, blocks: [23, 48, 1, 1] },
  { prop: 'signpost', x: 34.5, z: 46.5, blocks: [34, 46, 1, 1] },
  { prop: 'boat', x: 35.4, z: 55 },
  { prop: 'cave-mouth', x: 43.5, z: 36.2 },
  { prop: 'lantern', x: 55.5, z: 48.5, blocks: [55, 48, 1, 1] },
  { prop: 'lantern', x: 18.5, z: 31.5, blocks: [18, 31, 1, 1] },
];

const TREES = ['tree-tall', 'tree-wide', 'tree-small'] as const;
const ROCKS = ['rock-a', 'rock-b'] as const;

function placement(prop: string, position: Vec3, turn = 0, size = 1): Placement {
  const round = (v: number) => Math.round(v * 100) / 100;
  return { prop: `${M}:${prop}`, position: [round(position[0]), round(position[1]), round(position[2])], rotation: [0, Math.round(turn), 0], scale: [round(size), round(size), round(size)] };
}

function isle(): Chunk[] {
  const cover = map('isle.cover.txt').map((row) => [...row]);
  const heights = map('isle.ground.txt');
  for (const t of THINGS) if (t.blocks) for (let x = 0; x < t.blocks[2]; x++) for (let z = 0; z < t.blocks[3]; z++) cover[t.blocks[1] + z]![t.blocks[0] + x] = 'x';
  const ground = new Ground(heights, cover.map((row) => row.join('')), ISLE);
  const tiles = new Map<string, number>([
    ['34,31', BLOCKED | B.DOOR],
    ['43,36', B.WARP_NORTH],
  ]);
  const chunks: Chunk[] = [];
  for (const [cx, cz] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const land = ground.model(cx, cz);
    const props: Placement[] = [];
    const inside = (x: number, z: number) => Math.floor(x / 32) === cx && Math.floor(z / 32) === cz;
    const at = (x: number, z: number, up = 0): Vec3 => [(x - cx * 32 - 16) * TILE, Math.max(0, ground.heightAt(x, z)) + up, (z - cz * 32 - 16) * TILE];
    const shade = (x: number, z: number, w: number, d: number) => land.add(model.decal('shade', w, d, 0), at(x, z, 0.8));
    for (const t of THINGS) {
      if (!inside(t.x, t.z)) continue;
      props.push(placement(t.prop, at(t.x, t.z, t.up), t.turn, t.size));
      if (t.blocks && t.prop !== 'campfire') shade(t.x + 0.3, t.z + 0.4, t.blocks[2] * 26 + 8, t.blocks[3] * 24 + 8);
    }
    for (let z = cz * 32; z < cz * 32 + 32; z++) {
      for (let x = cx * 32; x < cx * 32 + 32; x++) {
        const c = ground.coverAt(x, z);
        const [a, b, r] = [hash(x, z, 11), hash(x, z, 12), hash(x, z, 13)];
        const [px, pz] = [x + 0.5 + (a - 0.5) * 0.3, z + 0.5 + (b - 0.5) * 0.3];
        if (c === 'T' || c === 't') {
          props.push(placement(TREES[c === 't' ? 2 : Math.floor(r * 2.4)]!, at(px, pz), a * 360, 0.85 + b * 0.35));
          shade(px + 0.15, pz + 0.2, 34, 28);
        } else if (c === 'r') {
          props.push(placement(ROCKS[Math.floor(r * 2)]!, at(px, pz), a * 360, 0.8 + b * 0.5));
          shade(px + 0.1, pz + 0.15, 26, 20);
        } else if (c === 'g') land.add(model.grassTile(x * 64 + z), at(x + 0.5, z + 0.5));
        if (ground.letter(x, z) === '=' && x === 32) props.push(placement('jetty', [at(x + 1, z)[0], 0, at(x, z + 0.5)[2]]));
      }
    }
    // The land rises out of the sea: its water is the ring's, so each land chunk brings its own square of it.
    land.add(water());
    chunks.push({ tiles: ground.tiles(cx, cz, tiles), terrain: ground.terrain(cx, cz), model: land, props });
  }
  return chunks;
}

/** One chunk's square of sea: the swell and the light on it (both slide: data.ts, `textureAnimations`). */
function water([x0, z0, x1, z1]: readonly [number, number, number, number] = [-256, -256, 256, 256], y = 0): Mesh {
  const m = new Mesh('sea');
  // Out to the horizon the picture is larger and still, or it would shimmer.
  const far = x1 - x0 > 512;
  const sheet = (material: string, y: number, size: number) => m.face(material, [[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]], [[x0 / size, z0 / size], [x0 / size, z1 / size], [x1 / size, z1 / size], [x1 / size, z0 / size]], [0, 1, 0]);
  sheet(far ? 'sea-far' : 'sea', y, far ? 700 : 102.4);
  if (!far) sheet('glint', 0.4, 128);
  return m;
}

/** Rocks awash off the southeast shore: what the lamps were lit against. */
const REEF: readonly (readonly [number, number, number])[] = [[60, 45, 1.5], [62.5, 49, 2], [61, 53, 1.3], [57, 56, 1.6], [65, 52, 1.2], [53, 57, 1]];

const seaTiles = (): number[] => Array(1024).fill(BLOCKED);
const empty = (): Chunk['terrain'] => ({ points: [], normals: [], constants: [], plates: [], strips: [], accessList: [] });
const seaChunk = (m: Mesh, props: Placement[] = []): Chunk => ({ tiles: seaTiles(), terrain: empty(), model: m, props });

/** The sky: a wide arc of it far to the north, which only a low camera sees. */
function sky(material: string): Mesh {
  const m = new Mesh('sky');
  const at = (i: number, y: number): Vec3 => {
    const a = ((i / 16) * 2 - 1) * 1.35;
    return [Math.sin(a) * 2300, y, 500 - Math.cos(a) * 2300];
  };
  for (let i = 0; i < 16; i++) {
    m.face(material, [at(i, 900), at(i, -30), at(i + 1, -30), at(i + 1, 900)], [[i / 4, 0], [i / 4, 1], [(i + 1) / 4, 1], [(i + 1) / 4, 0]], [0, 0, 1]);
    // A tall screen sees higher: the picture's top row is one colour, and goes on up.
    m.face(material, [at(i, 5200), at(i, 900), at(i + 1, 900), at(i + 1, 5200)], Array(4).fill([0.001, 0.001]), [0, 0, 1]);
  }
  return m;
}

/** The north sea under a sky: in front of the summit, out to where they meet. */
function north(under: 'sky-cloud' | 'sky-day' | 'sky-night'): Mesh {
  // A little under the ring's own squares of sea, and far past them on every side.
  const m = water([-2600, -2400, 2600, 3200], -2);
  m.add(sky(under));
  if (under === 'sky-night') {
    // The aurora, in two curtains; its light on the water; and its light passing over the snow of the summit.
    m.add(model.curtain('aurora-back', [[-3300, -300], [-2300, -900], [-1500, -900], [-900, -1250], [-200, -1050], [500, -1350], [1100, -1000], [1700, -1200], [2500, -800], [3400, -300]], 90, 560, 11, 130));
    m.add(model.curtain('aurora-front', [[-2600, -200], [-1700, -700], [-1100, -500], [-560, -820], [-60, -560], [420, -860], [900, -560], [1400, -760], [2000, -500], [2700, -200]], 60, 420, 8.5, 90));
    const sheet = (material: string, [x0, z0, x1, z1]: readonly [number, number, number, number], y: number, size: Vec2) => m.face(material, [[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]], [[x0 / size[0], z0 / size[1]], [x0 / size[0], z1 / size[1]], [x1 / size[0], z1 / size[1]], [x1 / size[0], z0 / size[1]]], [0, 1, 0]);
    sheet('streaks', [-1300, -1100, 1700, 330], 1.2, [220, 640]);
  }
  return m;
}

/**
 * The engine draws the nine chunks around the camera: from the island's northern half the ring's north chunk is among
 * them, from its southern half the south one. Never both, so each brings the whole view north.
 */
function ends(under: 'sky-cloud' | 'sky-day' | 'sky-night'): [Chunk, Chunk] {
  const view = north(under);
  const light = (z: number) => (under === 'sky-night' ? [placement('bands', [256, 0, z])] : []);
  return [seaChunk(water().add(view), light(768)), seaChunk(water().add(view, [0, 0, -3 * 512]), light(-768))];
}

/** The aurora's light passing over the land: a sheet just over the ground, about the island's middle, sliding (records.ts). */
export function bands(): Mesh {
  const ground = new Ground(map('isle.ground.txt'), map('isle.cover.txt'), ISLE);
  const m = new Mesh('bands');
  const seen = new Map<string, number>();
  const corner = (x: number, z: number) => {
    const key = `${x},${z}`;
    let i = seen.get(key);
    if (i === undefined) seen.set(key, (i = m.vertex('bands', [(x - 32) * TILE, ground.corner(x, z) + 1.4, (z - 32) * TILE], [x / 14, z / 14], [0, 1, 0])));
    return i;
  };
  for (let z = 0; z < ground.depth; z++) {
    for (let x = 0; x < ground.width; x++) {
      if (!/[0-9#^>]/.test(ground.letter(x, z))) continue;
      const [a, b, c, d] = [corner(x, z), corner(x, z + 1), corner(x + 1, z + 1), corner(x + 1, z)];
      m.part('bands').index.push(a, b, c, a, c, d);
    }
  }
  return m;
}

export interface Place {
  width: number;
  height: number;
  chunks: (string | null)[];
}

/** The chunks by name, and the matrices that lay them out. */
export function places(): { chunks: Record<string, Chunk>; matrices: Record<string, Place> } {
  const [nw, ne, sw, se] = isle() as [Chunk, Chunk, Chunk, Chunk];
  const reef = REEF.map(([x, z, size]) => placement('rock-b', [(x - 80) * TILE, -6, (z - 48) * TILE], x * 40, size * 1.15));
  const [cloud, day, night] = [ends('sky-cloud'), ends('sky-day'), ends('sky-night')];
  const ring = (north: string, south: string): Place => ({
    width: 4,
    height: 4,
    // Row by row from the north. The land is the same in every weather; only the sea around it changes.
    chunks: [null, north, null, null, 'SEA', 'NW', 'NE', 'SEA', 'SEA', 'SW', 'SE', 'REEF', 'SEA', south, 'SEA', 'SEA'],
  });
  return {
    chunks: {
      NW: nw,
      NE: ne,
      SW: sw,
      SE: se,
      SEA: seaChunk(water()),
      REEF: seaChunk(water(), reef),
      NORTH_CLOUD: cloud[0],
      SOUTH_CLOUD: cloud[1],
      NORTH_DAY: day[0],
      SOUTH_DAY: day[1],
      NORTH_NIGHT: night[0],
      SOUTH_NIGHT: night[1],
      CAVE: cave(),
      HOUSE: room(),
    },
    matrices: {
      DARK: ring('NORTH_CLOUD', 'SOUTH_CLOUD'),
      DAY: ring('NORTH_DAY', 'SOUTH_DAY'),
      NIGHT: ring('NORTH_NIGHT', 'SOUTH_NIGHT'),
      CAVE: { width: 1, height: 1, chunks: ['CAVE'] },
      HOUSE: { width: 1, height: 1, chunks: ['HOUSE'] },
    },
  };
}

function cave(): Chunk {
  const cover = map('cave.cover.txt').map((row) => [...row]);
  const things: Thing[] = [
    { prop: 'wreck', x: 22, z: 4.2, turn: 90, blocks: [18, 2, 8, 4] },
    { prop: 'lantern', x: 26.5, z: 6.5, blocks: [26, 6, 1, 1] },
  ];
  for (const t of things) for (let x = 0; x < t.blocks![2]; x++) for (let z = 0; z < t.blocks![3]; z++) cover[t.blocks![1] + z]![t.blocks![0] + x] = 'x';
  const ground = new Ground(map('cave.ground.txt'), cover.map((row) => row.join('')), CAVE);
  const land = ground.model(0, 0);
  const props: Placement[] = [];
  const at = (x: number, z: number): Vec3 => [(x - 16) * TILE, ground.heightAt(x, z), (z - 16) * TILE];
  for (const t of things) props.push(placement(t.prop, at(t.x, t.z), t.turn));
  for (let z = 0; z < 32; z++) {
    for (let x = 0; x < 32; x++) {
      const c = ground.coverAt(x, z);
      if (c === 'c') props.push(placement(hash(x, z, 5) > 0.5 ? 'ice-a' : 'ice-b', at(x + 0.5, z + 0.5), hash(x, z, 6) * 360, 0.8 + hash(x, z, 7) * 0.5));
      if (c === 'R') props.push(placement('rock-a', at(x + 0.5, z + 0.5), hash(x, z, 8) * 360, 0.95));
    }
  }
  // Daylight through a hole in the roof, onto the wreck.
  for (const [x, z, w] of [[20.4, 4.4, 46], [22.6, 4.9, 60], [24.4, 4.2, 34]] as const) {
    const [cx, y, cz] = at(x, z);
    land.face('shaft', [[cx - w * 0.3 + 16, y + 92, cz - 20], [cx - w / 2, y + 1, cz + 6], [cx + w / 2, y + 1, cz + 6], [cx + w * 0.3 + 16, y + 92, cz - 20]], [[0, 0], [0, 1], [1, 1], [1, 0]], [0, 0, 1]);
  }
  // The rock goes on past the map's edges.
  for (const [x0, z0, x1, z1] of [[-30, -30, 62, 0], [-30, 32, 62, 62], [-30, 0, 0, 32], [32, 0, 62, 32]] as const) {
    const y = 3 * TILE;
    land.face('cave-roof', [[x0, z0], [x0, z1], [x1, z1], [x1, z0]].map(([x, z]) => [(x! - 16) * TILE, y, (z! - 16) * TILE] as const), [[x0 / 4, z0 / 4], [x0 / 4, z1 / 4], [x1 / 4, z1 / 4], [x1 / 4, z0 / 4]], [0, 1, 0]);
  }
  const tiles = new Map<string, number>([['15,30', B.WARP_SOUTH], ['16,30', B.WARP_SOUTH]]);
  return { tiles: ground.tiles(0, 0, tiles), terrain: ground.terrain(0, 0), model: land, props };
}

/** The keeper's room, 10 tiles by 7: what stands in it, by tile. */
export const ROOM = { width: 10, depth: 7, x: 1, z: 3, exit: [5, 9] as const };
function room(): Chunk {
  const m = new Mesh('room');
  const at = (x: number, y: number, z: number): Vec3 => [(x - 16) * TILE, y, (z - 16) * TILE];
  const { x: x0, z: z0, width, depth } = ROOM;
  const [x1, z1] = [x0 + width, z0 + depth];
  m.face('floorboards', [at(x0, 0, z0), at(x0, 0, z1), at(x1, 0, z1), at(x1, 0, z0)], [[0, 0], [0, depth / 4], [width / 4, depth / 4], [width / 4, 0]], [0, 1, 0]);
  m.face('wall-inside', [at(x0, 48, z0), at(x0, 0, z0), at(x1, 0, z0), at(x1, 48, z0)], [[0, 0], [0, 1], [width / 4, 1], [width / 4, 0]], [0, 0, 1]);
  // The threshold, and the dark past the walls' tops.
  m.face('floorboards', [at(5, 0, z1), at(5, 0, z1 + 0.7), at(6, 0, z1 + 0.7), at(6, 0, z1)], [[0, 0], [0, 0.2], [0.25, 0.2], [0.25, 0]], [0, 1, 0]);
  const props: Placement[] = [];
  const blocked = new Set<string>();
  const put = (prop: string, x: number, z: number, y = 0, turn = 0, tiles: readonly (readonly [number, number])[] = []) => {
    props.push(placement(prop, at(x, y, z), turn));
    for (const t of tiles) blocked.add(t.join(','));
  };
  put('stove', 2.5, 3.7, 0, 0, [[1, 3], [2, 3], [3, 3]]);
  put('shelf', 5.2, 3.35, 0, 0, [[4, 3], [5, 3]]);
  put('petrel', 7.5, 3.5, 12, 0);
  put('chest', 7.5, 3.5, 0, 0, [[7, 3]]);
  put('bed', 10.2, 4.4, 0, 0, [[9, 3], [10, 3], [9, 4], [10, 4], [10, 5]]);
  put('table', 4.5, 6.6, 0, 0, [[4, 6], [3, 6], [5, 6]]);
  put('stool', 2.6, 6.8, 0, 0, [[2, 6]]);
  put('hook-lamp', 8.3, 3.06, 30);
  put('hook-lamp', 3.9, 6.4, 11);
  const tiles = Array.from({ length: 1024 }, (_, i) => {
    const [x, z] = [i % 32, Math.floor(i / 32)];
    if (x === ROOM.exit[0] && z === ROOM.exit[1]) return B.ENTRANCE_SOUTH;
    return x >= x0 && x < x1 && z >= z0 && z < z1 && !blocked.has(`${x},${z}`) ? B.NONE : BLOCKED;
  });
  const terrain = { points: [[-256, -256], [256, 256]] as [number, number][], normals: [[0, 1, 0]] as [number, number, number][], constants: [0], plates: [{ p1: 0, p2: 1, normal: 0, constant: 0 }], strips: [{ z: 256, count: 1, start: 0 }], accessList: [0] };
  return { tiles, terrain, model: m, props };
}
