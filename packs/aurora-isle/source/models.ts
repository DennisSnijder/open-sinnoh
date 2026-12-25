// The island's things, built from boxes, posts and faces. Each returns a Mesh about its own middle, standing on y = 0,
// 16 units to a tile. `things` is the atlas's material (textures.ts), so a chunk draws all of them at once.
import { hash } from './lib/image.ts';
import { Mesh, type Clip, type Material, type Vec2, type Vec3 } from './lib/mesh.ts';
import { ATLAS } from './textures.ts';

const R = ATLAS.regions;
const T = 'things';

/** Every material a model may use. The ground's take lights 0-2 of the area, as the things do. */
export const MATERIALS: Record<string, Material> = {
  snow: { texture: 'snow.png', lit: true, polygonId: 8 },
  cliff: { texture: 'cliff.png', lit: true, polygonId: 8 },
  shingle: { texture: 'shingle.png', lit: true, polygonId: 8 },
  steps: { texture: 'steps.png', lit: true, polygonId: 8 },
  path: { texture: 'path.png', lit: true, blend: true, polygonId: 8 },
  beach: { texture: 'beach.png', lit: true, blend: true, polygonId: 8 },
  drift: { texture: 'drift.png', lit: true, blend: true, polygonId: 8 },
  ice: { texture: 'ice.png', lit: true, blend: true, polygonId: 8 },
  lip: { texture: 'lip.png', lit: true, bothSides: true, polygonId: 8 },
  frost: { texture: 'frost.png', lit: true, blend: true, polygonId: 8 },
  sea: { texture: 'sea.png', lit: true, polygonId: 9 },
  'sea-far': { texture: 'sea.png', lit: true, polygonId: 9 },
  glint: { texture: 'glint.png', lit: true, blend: true, polygonId: 10 },
  surf: { texture: 'surf.png', lit: true, blend: true, polygonId: 11 },
  shade: { texture: 'shade.png', blend: true, polygonId: 12 },
  grass: { texture: 'grass.png', lit: true, bothSides: true, polygonId: 8 },
  things: { texture: 'things.png', lit: true, bothSides: true, polygonId: 8 },
  // The flame in it is the light.
  'glass-lit': { texture: 'lamp-glass.png', polygonId: 13 },
  'lamp-aurora': { texture: 'aurora-glass.png', polygonId: 13, glow: 'lamp' },
  'window-lit': { texture: 'window-lit.png', polygonId: 13, glow: 'window' },
  // Not `window-…`: by that name the looks would take it for a lit one.
  'pane-dark': { texture: 'window-dark.png', lit: true, polygonId: 13 },
  flame: { texture: 'flame.png', bothSides: true, fog: false, polygonId: 13, glow: 'lamp' },
  whirl: { texture: 'whirl.png', blend: true, bothSides: true, fog: false, polygonId: 13 },
  pool: { texture: 'pool.png', blend: true, polygonId: 14 },
  bands: { texture: 'bands.png', blend: true, polygonId: 15, fog: false },
  streaks: { texture: 'streaks.png', blend: true, polygonId: 16, fog: false },
  'aurora-front': { texture: 'aurora-front.png', blend: true, bothSides: true, polygonId: 17, fog: false },
  'aurora-back': { texture: 'aurora-back.png', blend: true, bothSides: true, polygonId: 18, fog: false },
  'sky-night': { texture: 'sky-night.png', polygonId: 9, fog: false },
  'sky-day': { texture: 'sky-day.png', polygonId: 9, fog: false },
  'sky-cloud': { texture: 'sky-cloud.png', polygonId: 9 },
  crystal: { texture: 'crystal.png', lit: true, alpha: 27, polygonId: 19, emission: [0.46, 0.54, 0.6] },
  'cave-roof': { texture: 'cave-roof.png', polygonId: 20 },
  'cave-wall': { texture: 'cave-wall.png', lit: true, polygonId: 21 },
  'cave-floor': { texture: 'cave-floor.png', lit: true, polygonId: 21 },
  shaft: { texture: 'shaft.png', blend: true, bothSides: true, polygonId: 22, fog: false },
  floorboards: { texture: 'floorboards.png', lit: true, polygonId: 23 },
  'wall-inside': { texture: 'wall-inside.png', lit: true, polygonId: 24 },
  black: { texture: 'cave-roof.png', polygonId: 25 },
};

const whole: readonly [Vec2, Vec2, Vec2, Vec2] = [[0, 0], [0, 1], [1, 1], [1, 0]];

/** A flat square of light or shade on the ground. */
export function decal(material: string, width: number, depth: number, y: number): Mesh {
  const m = new Mesh();
  const [w, d] = [width / 2, depth / 2];
  m.face(material, [[-w, y, -d], [-w, y, d], [w, y, d], [w, y, -d]], whole, [0, 1, 0]);
  return m;
}

/** A conifer: skirts of boughs around a trunk, each a ring of leaning faces. */
export function conifer(height: number, radius: number, skirts: number, seed: number): Mesh {
  const m = new Mesh();
  m.post(T, [0, 0], [0, 2.4], [height * 0.3, 1.8], 5, R.bark);
  for (let s = 0; s < skirts; s++) {
    const k = s / skirts;
    const foot = height * (0.14 + k * 0.72);
    const top = Math.min(height, foot + (height / skirts) * 1.55);
    const r = radius * (1 - k * 0.78);
    const n = s === skirts - 1 ? 6 : 8;
    const region = (s + seed) % 2 ? R.bough : R.bough2;
    for (let i = 0; i < n; i++) {
      const a = ((i + (s % 2) / 2 + hash(seed, s, 5) * 0.4) / n) * 2 * Math.PI;
      const b = a + (2 * Math.PI) / n;
      const reach = r * (0.9 + hash(i, s, seed) * 0.22);
      const ring = (angle: number, y: number, d: number): Vec3 => [Math.sin(angle) * d, y, Math.cos(angle) * d];
      const [u0, u1] = [region.u0 + ((region.u1 - region.u0) * (i % 4)) / 4, region.u0 + ((region.u1 - region.u0) * ((i % 4) + 1)) / 4];
      const normal = (angle: number): Vec3 => [Math.sin(angle), 0.75, Math.cos(angle)];
      m.face(T, [ring(a, top, r * 0.12), ring(a, foot, reach), ring(b, foot, reach), ring(b, top, r * 0.12)], [[u0, region.v0], [u0, region.v1], [u1, region.v1], [u1, region.v0]], [normal(a), normal(a), normal(b), normal(b)]);
    }
  }
  return m;
}

/** A boulder with snow on it: a lumpy ring, a shoulder and a cap. */
export function rock(width: number, height: number, seed: number): Mesh {
  const m = new Mesh();
  const n = 7;
  const at = (i: number, r: number, y: number, k: number): Vec3 => {
    const a = (i / n) * 2 * Math.PI;
    const j = 0.78 + hash(i % n, k, seed) * 0.44;
    return [Math.sin(a) * r * j, y * (0.86 + hash(i % n, k + 7, seed) * 0.24), Math.cos(a) * r * j * 0.88];
  };
  const rings = [[width / 2, -2], [width * 0.46, height * 0.55], [width * 0.24, height]] as const;
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < n; i++) {
      const [tl, bl, br, tr] = [at(i, rings[k + 1]![0], rings[k + 1]![1], k + 1), at(i, rings[k]![0], rings[k]![1], k), at(i + 1, rings[k]![0], rings[k]![1], k), at(i + 1, rings[k + 1]![0], rings[k + 1]![1], k + 1)];
      m.picture(T, [tl, bl, br, tr], k ? R.rockTop : R.rock);
    }
  }
  const cap = Array.from({ length: n }, (_, i) => at(i, rings[2][0], rings[2][1], 2));
  const c: Vec2 = [(R.rockTop.u0 + R.rockTop.u1) / 2, (R.rockTop.v0 + R.rockTop.v1) / 2];
  m.face(T, cap, cap.map((): Vec2 => c), [0, 1, 0]);
  return m;
}

/** One of the three stone lanterns: a base, a post, a house for the light and a snowy cap. */
export function lantern(): Mesh {
  const m = new Mesh();
  m.box(T, [-7, 0, -7], [7, 4, 7], {}, R.stone);
  m.post(T, [0, 0], [4, 4], [17, 3], 6, R.stone);
  m.box(T, [-6.5, 17, -6.5], [6.5, 20, 6.5], {}, R.stone);
  for (const x of [-4.6, 4.6]) for (const z of [-4.6, 4.6]) m.box(T, [x - 1.2, 20, z - 1.2], [x + 1.2, 29, z + 1.2], { top: null }, R.stone);
  m.box(T, [-3.4, 20, -3.4], [3.4, 21.5, 3.4], {}, R.iron);
  m.post(T, [0, 0], [28, 11], [36, 1.5], 4, R.snowTop, undefined, 0.5);
  m.box(T, [-7.6, 27.4, -7.6], [7.6, 29, 7.6], {}, R.stone);
  m.post(T, [0, 0], [35, 1.6], [39, 0], 6, R.stone);
  return m;
}

/** Its light, a thing of its own that a script puts there: the flame, its glass and a pool of light on the snow. */
export function lanternLight(): Mesh {
  const m = new Mesh();
  m.box('glass-lit', [-3, 21.5, -3], [3, 27.5, 3], {}, { u0: 0, v0: 0, u1: 1, v1: 1, width: 16, height: 16 });
  m.face('flame', [[-6, 34, 6.2], [-6, 19, 8.4], [6, 19, 8.4], [6, 34, 6.2]], [[0, 0], [0, 1], [0.25, 1], [0.25, 0]], [0, 0, 1]);
  m.add(decal('pool', 92, 80, 1.6));
  return m;
}

/** Someone in a whirl of snow: how Froslass is seen without the HeartGold sprites (records.ts, SPRITE_FROSLASS). */
export function whirl(): Mesh {
  const m = new Mesh();
  const cloth = { u0: 0, v0: 0, u1: 2, v1: 1, width: 128, height: 64 };
  const shape = [[1, 9], [8, 6], [18, 8.5], [27, 6.5], [34, 2]] as const;
  for (const [size, turn] of [[1, 0], [0.62, 0.5]] as const) {
    for (let i = 1; i < shape.length; i++) {
      const [[y0, r0], [y1, r1]] = [shape[i - 1]!, shape[i]!];
      m.post('whirl', [0, 0], [y0, r0 * size], [y1, r1 * size], 10, { ...cloth, v0: 1 - (i - 1) / 4, v1: 1 - i / 4 }, undefined, turn);
    }
  }
  return m;
}

/** The great lamp: a round stone tower with a gallery and a glass house on top. */
export function tower(): Mesh {
  const m = new Mesh();
  m.post(T, [0, 0], [-2, 27], [7, 25], 12, R.stone, R.snowTop);
  m.post(T, [0, 0], [6, 21], [70, 15], 12, R.stonesTall);
  m.post(T, [0, 0], [70, 15], [75, 21], 12, R.stone);
  m.post(T, [0, 0], [75, 21], [78, 21], 12, R.beam, R.planks);
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * 2 * Math.PI;
    m.box(T, [Math.sin(a) * 20 - 0.7, 78, Math.cos(a) * 20 - 0.7], [Math.sin(a) * 20 + 0.7, 85, Math.cos(a) * 20 + 0.7], { top: null }, R.iron);
  }
  m.post(T, [0, 0], [84.4, 20.4], [86, 20.4], 12, R.iron);
  m.post(T, [0, 0], [78, 10], [82, 10], 8, R.stone);
  m.post('pane-dark', [0, 0], [82, 9], [98, 9], 8, { u0: 0, v0: 0, u1: 8, v1: 1, width: 128, height: 16 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 2 * Math.PI;
    m.box(T, [Math.sin(a) * 9.2 - 0.8, 82, Math.cos(a) * 9.2 - 0.8], [Math.sin(a) * 9.2 + 0.8, 98, Math.cos(a) * 9.2 + 0.8], { top: null }, R.iron);
  }
  m.post(T, [0, 0], [97, 13.5], [108, 1.5], 8, R.snowTop);
  m.post(T, [0, 0], [107, 1.6], [116, 0], 6, R.brass);
  // The keeper's door and a slit of a window over it.
  m.picture(T, [[-7, 26, 20.6], [-7, 2, 22.6], [7, 2, 22.6], [7, 26, 20.6]], R.door);
  m.face('pane-dark', [[-4, 50, 17.9], [-4, 40, 18.9], [4, 40, 18.9], [4, 50, 17.9]], whole);
  return m;
}

/** The great lamp burning: what a script puts over the dark glass, and its light on the snow. */
export function towerLight(): Mesh {
  const m = new Mesh();
  m.post('lamp-aurora', [0, 0], [82, 9.15], [98, 9.15], 8, { u0: 0, v0: 0, u1: 8, v1: 1, width: 128, height: 16 });
  m.face('window-lit', [[-4, 50, 18.1], [-4, 40, 19.1], [4, 40, 19.1], [4, 50, 18.1]], whole);
  m.add(decal('pool', 210, 180, 1.8));
  return m;
}

/** The keeper's house, five tiles by four: log walls on stone, a snowed roof, a chimney. Its door is a prop of its own. */
export function house(lit: boolean): Mesh {
  const m = new Mesh();
  const [w, d, h] = [40, 28, 45];
  const window = lit ? 'window-lit' : 'pane-dark';
  m.box(T, [-w - 1, -4, -d - 1], [w + 1, 5, d + 1], { top: null }, R.stones);
  for (const [a, b] of [[-w, 0], [0, w]] as const) {
    m.picture(T, [[a, h, d], [a, 5, d], [b, 5, d], [b, h, d]], R.logs);
    m.picture(T, [[b, h, -d], [b, 5, -d], [a, 5, -d], [a, h, -d]], R.logs);
  }
  m.picture(T, [[w, h, d], [w, 5, d], [w, 5, -d], [w, h, -d]], R.logs);
  m.picture(T, [[-w, h, -d], [-w, 5, -d], [-w, 5, d], [-w, h, d]], R.logs);
  const ridge = h + 17;
  // Gables, then the roof: snow above, boards at the eaves.
  m.face(T, [[w, ridge - 2, 0], [w, h, d], [w, h, -d]], [[R.logs.u0, R.logs.v0], [R.logs.u0, R.logs.v1], [R.logs.u1, R.logs.v1]]);
  m.face(T, [[-w, ridge - 2, 0], [-w, h, -d], [-w, h, d]], [[R.logs.u0, R.logs.v0], [R.logs.u0, R.logs.v1], [R.logs.u1, R.logs.v1]]);
  const [e, eave, over] = [w + 5, h - 1, d + 4];
  for (let i = 0; i < 3; i++) {
    const [a, b] = [-e + (2 * e * i) / 3, -e + (2 * e * (i + 1)) / 3];
    m.picture(T, [[a, ridge, 0], [a, eave, over], [b, eave, over], [b, ridge, 0]], R.snowTop, [0, 0.85, 0.52]);
    m.picture(T, [[b, ridge, 0], [b, eave, -over], [a, eave, -over], [a, ridge, 0]], R.snowTop, [0, 0.85, -0.52]);
    m.picture(T, [[a, eave, over], [a, eave - 5, over - 0.5], [b, eave - 5, over - 0.5], [b, eave, over]], R.snowEdge, [0, 0.4, 0.9]);
    m.picture(T, [[a, eave - 1, over - 1], [a, eave - 4, over - 1], [b, eave - 4, over - 1], [b, eave - 1, over - 1]], R.beam);
  }
  for (const s of [-1, 1]) {
    m.picture(T, [[s * e, ridge, 0], [s * e, ridge - 5, 0], [s * e, eave - 5, over], [s * e, eave, over]], R.beam);
    m.picture(T, [[s * e, ridge, 0], [s * e, ridge - 5, 0], [s * e, eave - 5, -over], [s * e, eave, -over]], R.beam);
  }
  m.box(T, [18, h + 4, -12], [28, ridge + 10, -2], {}, R.stones);
  m.box(T, [17, ridge + 10, -13], [29, ridge + 13, -1], {}, R.snowTop);
  // Two windows and the doorway's frame; the door stands in the middle.
  for (const x of [-27, 27]) {
    m.face(window, [[x - 7, 33, d + 0.6], [x - 7, 19, d + 0.6], [x + 7, 19, d + 0.6], [x + 7, 33, d + 0.6]], whole);
    m.box(T, [x - 9, 16.5, d], [x + 9, 18.5, d + 4], {}, R.snowTop);
  }
  m.box(T, [-11, 0, d], [-8, 29, d + 2], {}, R.beam);
  m.box(T, [8, 0, d], [11, 29, d + 2], {}, R.beam);
  m.box(T, [-12, 28, d], [12, 32, d + 5], {}, R.beam);
  m.box(T, [-12, 0, d], [12, 1.4, d + 8], {}, R.planks);
  return m;
}

/** The house's door, hinged on its left edge. */
export function door(): Mesh {
  const swing = (name: string, from: number, to: number): Clip => ({ name, length: 10 / 30, keys: [{ at: 0, turn: [0, from, 0] }, { at: 1, turn: [0, to, 0] }] });
  const m = new Mesh('door', [swing('open', 0, -84), swing('close', -84, 0)], [-8, 0, 0]);
  m.picture(T, [[0, 27, 0], [0, 1, 0], [16, 1, 0], [16, 27, 0]], R.door);
  return m;
}

/** What is behind the open door. */
export const doorway = () => {
  const m = new Mesh();
  m.picture(T, [[-8, 28, 0], [-8, 0, 0], [8, 0, 0], [8, 28, 0]], R.black);
  return m;
};

export function tent(colour: 'canvasRed' | 'canvasBlue'): Mesh {
  const m = new Mesh();
  const [w, d, h] = [19, 20, 27];
  m.picture(T, [[0, h, d], [-w, 0, d + 3], [-w, 0, -d], [0, h, -d]], R[colour], [-0.8, 0.6, 0]);
  m.picture(T, [[0, h, -d], [w, 0, -d], [w, 0, d + 3], [0, h, d]], R[colour], [0.8, 0.6, 0]);
  const g = R.tentDoor;
  m.face(T, [[0, h, d], [-w, 0, d + 3], [w, 0, d + 3]], [[(g.u0 + g.u1) / 2, g.v0], [g.u0, g.v1], [g.u1, g.v1]], [0, 0.4, 0.9]);
  m.post(T, [0, d + 1], [0, 1], [h + 5, 0.8], 5, R.bark);
  // Snow on the ridge and along the foot.
  m.picture(T, [[-0.2, h + 0.8, -d], [-8, h * 0.58 + 1, -d], [-8, h * 0.58 + 1, d], [-0.2, h + 0.8, d]], R.snowTop, [-0.5, 0.9, 0]);
  m.picture(T, [[8, h * 0.58 + 1, -d], [0.2, h + 0.8, -d], [0.2, h + 0.8, d], [8, h * 0.58 + 1, d]], R.snowTop, [0.5, 0.9, 0]);
  return m;
}

export function crates(): Mesh {
  const m = new Mesh();
  m.box(T, [-13, 0, -6], [1, 13, 7], {}, R.crate);
  m.box(T, [2, 0, -5], [13, 10, 6], {}, R.crate);
  m.box(T, [-10, 13, -4], [0, 22, 5], {}, R.crate);
  m.box(T, [-13.4, 12.8, -6.4], [1.4, 14, -3.6], {}, R.snowTop);
  m.box(T, [1.6, 9.8, -5.4], [13.4, 11.4, 6.4], {}, R.snowTop);
  return m;
}

/** The camp's fire, always burning. */
export function campfire(): Mesh {
  const m = new Mesh();
  for (let i = 0; i < 7; i++) m.add(rock(6, 4, 60 + i), [Math.sin((i / 7) * 6.283) * 9, 0, Math.cos((i / 7) * 6.283) * 8], i * 50);
  for (const turn of [20, 80, 140]) {
    const log = new Mesh();
    log.box(T, [-8, 1, -1.6], [8, 4.4, 1.6], {}, R.bark);
    m.add(log, [0, 0, 0], turn);
  }
  m.face('flame', [[-9, 22, -2], [-9, 1, 2], [9, 1, 2], [9, 22, -2]], [[0, 0], [0, 1], [0.25, 1], [0.25, 0]], [0, 0, 1]);
  m.add(decal('pool', 96, 84, 1.4));
  return m;
}

/** The researcher's glass, pointing north. */
export function telescope(): Mesh {
  const m = new Mesh();
  for (const [x, z] of [[-7, 5], [7, 5], [0, -7]] as const) m.face(T, [[-0.8, 18, 0], [x - 0.8, 0, z], [x + 0.8, 0, z], [0.8, 18, 0]], [[R.bark.u0, R.bark.v0], [R.bark.u0, R.bark.v1], [R.bark.u1, R.bark.v1], [R.bark.u1, R.bark.v0]]);
  const tube = new Mesh();
  tube.post(T, [0, 0], [-12, 2.4], [12, 3.6], 8, R.brass, R.lens);
  m.add(tube, [0, 21, 0], 0, 1, -52);
  return m;
}

/** The boatman's boat, moored: a hull, a cabin and a mast. It rocks at its rope. */
export function boat(): Mesh {
  const rock: Clip = { name: 'rock', length: 4, keys: [0, 0.25, 0.5, 0.75, 1].map((at) => ({ at, move: [0, Math.sin(at * 2 * Math.PI) * 1.2, 0] as Vec3, turn: [0, 0, Math.sin(at * 2 * Math.PI + 1) * 2.4] as Vec3 })) };
  const m = new Mesh('boat', [rock]);
  const line = [[-30, 6], [-16, 13], [8, 14], [24, 12], [32, 9]] as const;
  for (const s of [-1, 1]) {
    line.slice(1).forEach(([z1, w1], i) => {
      const [z0, w0] = line[i]!;
      const r = R.hull;
      const [u0, u1] = [r.u0 + ((r.u1 - r.u0) * i) / 4, r.u0 + ((r.u1 - r.u0) * (i + 1)) / 4];
      m.face(T, [[s * w0, 15, z0], [s * w0 * 0.75, -3, z0], [s * w1 * 0.75, -3, z1], [s * w1, 15, z1]], [[u0, r.v0], [u0, r.v1], [u1, r.v1], [u1, r.v0]], [s, 0.2, 0]);
      m.picture(T, [[s * w0, 12, z0], [0, 12, z0], [0, 12, z1], [s * w1, 12, z1]], R.planks, [0, 1, 0]);
    });
  }
  m.picture(T, [[-9, 15, 32], [-7, -3, 32], [7, -3, 32], [9, 15, 32]], R.hull);
  m.picture(T, [[6, 15, -30], [4.5, -3, -30], [-4.5, -3, -30], [-6, 15, -30]], R.hull);
  m.box(T, [-9, 12, 0], [9, 29, 18], {}, R.boards);
  m.box(T, [-10.5, 29, -2], [10.5, 32, 20], {}, R.snowTop);
  m.face('window-lit', [[-5, 27, 18.4], [-5, 19, 18.4], [5, 19, 18.4], [5, 27, 18.4]], whole);
  m.post(T, [0, -8], [12, 1.4], [52, 1], 6, R.bark);
  m.box(T, [-9, 38, -8.6], [9, 39.6, -7.4], {}, R.bark);
  return m;
}

/** One row of the jetty, two tiles wide: planks on posts. */
export function jetty(): Mesh {
  const m = new Mesh();
  m.box(T, [-16, 13, -8], [16, 16, 8], {}, R.planks);
  m.picture(T, [[-16, 16.05, -8], [-16, 16.05, 8], [16, 16.05, 8], [16, 16.05, -8]], R.planks);
  for (const x of [-15, 15]) m.post(T, [x, 0], [-10, 2], [22, 2], 6, R.bark, R.snowTop);
  return m;
}

/** The shut way up to the lamp: a wall of clear ice, a thing a script takes away. */
export function iceWall(): Mesh {
  const m = new Mesh();
  const spike = (x: number, z: number, r: number, h: number, turn: number) => {
    const s = new Mesh();
    s.post('crystal', [0, 0], [-8, r], [h * 0.72, r * 0.8], 5, { u0: 0, v0: 0, u1: 2, v1: 1, width: 32, height: 32 });
    s.post('crystal', [0, 0], [h * 0.72, r * 0.8], [h, 0], 5, { u0: 0, v0: 0, u1: 2, v1: 0.5, width: 32, height: 16 });
    m.add(s, [x, 0, z], turn);
  };
  spike(0, 0, 7.5, 40, 10);
  spike(-7, 3, 5, 26, 40);
  spike(7, 2, 5.5, 31, 70);
  spike(-3, 7, 3.4, 16, 15);
  spike(4.5, 7.5, 3, 13, 33);
  return m;
}

/** A cluster of ice on a cave's floor. */
export function iceCluster(seed: number): Mesh {
  const m = new Mesh();
  for (let i = 0; i < 5; i++) {
    const s = new Mesh();
    const h = 10 + hash(i, 1, seed) * 22;
    const r = 2 + hash(i, 2, seed) * 2.6;
    s.post('crystal', [0, 0], [-2, r], [h * 0.7, r * 0.75], 5, { u0: 0, v0: 0, u1: 1, v1: 1, width: 16, height: 32 });
    s.post('crystal', [0, 0], [h * 0.7, r * 0.75], [h, 0], 5, { u0: 0, v0: 0, u1: 1, v1: 0.5, width: 16, height: 16 });
    m.add(s, [(hash(i, 3, seed) - 0.5) * 11, 0, (hash(i, 4, seed) - 0.5) * 9], i * 40);
  }
  return m;
}

/** What is left of the Petrel, bows down in the ice: ribs, a keel, some planking and her nameplate's place. */
export function wreck(): Mesh {
  const m = new Mesh();
  m.box(T, [-3, 0, -58], [3, 7, 52], {}, R.beam);
  for (let i = 0; i < 8; i++) {
    const z = -50 + i * 14;
    const reach = 26 - Math.abs(i - 3.4) * 4;
    const high = 40 - Math.abs(i - 2.5) * 5 - (i === 5 ? 14 : 0);
    for (const s of [-1, 1]) {
      const at = [[0, 2], [reach * 0.62, 6], [reach, high * 0.5], [reach * 0.92, high]] as const;
      at.slice(1).forEach(([x1, y1], k) => {
        const [x0, y0] = at[k]!;
        if (s === 1 && i === 6 && k === 2) return;
        m.picture(T, [[s * x1, y1, z - 2], [s * x0, y0, z - 2], [s * x0, y0, z + 2], [s * x1, y1, z + 2]], R.beam);
        m.picture(T, [[s * x1, y1, z + 2], [s * x0, y0, z + 2], [s * (x0 + 3), y0, z + 2], [s * (x1 + 3), y1, z + 2]], R.beam);
      });
    }
  }
  // Planking left on the far side.
  for (let i = 0; i < 5; i++) m.picture(T, [[-22 + i, 24 - (i % 2) * 5, -46 + i * 14], [-19 + i, 6, -46 + i * 14], [-19 + i, 6, -34 + i * 14], [-22 + i, 24 - (i % 3) * 4, -34 + i * 14]], R.planks);
  m.post(T, [0, -10], [2, 3], [46, 2], 6, R.bark);
  return m;
}

export function signpost(): Mesh {
  const m = new Mesh();
  m.box(T, [-1.4, 0, -1.4], [1.4, 17, 1.4], {}, R.bark);
  m.box(T, [-11, 9, 1.4], [11, 18, 2.8], { front: R.sign }, R.beam);
  m.box(T, [-11.6, 18, 0], [11.6, 20, 4], {}, R.snowTop);
  return m;
}

/** Someone's idle hour at the camp. */
export function snowman(): Mesh {
  const m = new Mesh();
  const ball = (y: number, r: number) => {
    m.post(T, [0, 0], [y - r, r * 0.55], [y - r * 0.35, r], 8, R.snowTop);
    m.post(T, [0, 0], [y - r * 0.35, r], [y + r * 0.4, r * 0.94], 8, R.snowTop);
    m.post(T, [0, 0], [y + r * 0.4, r * 0.94], [y + r, r * 0.3], 8, R.snowTop, R.snowTop);
  };
  ball(6, 7);
  ball(16.5, 5.2);
  m.box(T, [-2.4, 17.6, 4.4], [-1.2, 18.8, 5.6], {}, R.black);
  m.box(T, [1.2, 17.6, 4.4], [2.4, 18.8, 5.6], {}, R.black);
  m.face(T, [[-0.8, 16.8, 5], [0, 15.8, 9], [0.8, 16.8, 5]], [[R.carrot.u0, R.carrot.v0], [R.carrot.u0, R.carrot.v1], [R.carrot.u1, R.carrot.v1]], [0, 0.6, 0.8]);
  m.post(T, [0, 0], [20.6, 6], [21.6, 6], 8, R.cloth, R.cloth);
  m.post(T, [0, 0], [21.6, 4], [27, 3.6], 8, R.cloth, R.cloth);
  return m;
}

/** The mouth of the cave: a dark opening with ice hanging over it, set into the rock. */
export function caveMouth(): Mesh {
  const m = new Mesh();
  m.picture(T, [[-12, 28, 0], [-13, 0, 6], [13, 0, 6], [12, 28, 0]], R.black, [0, 0, 1]);
  const arch: Vec3[] = [[-15, 0, 9], [-15, 18, 6], [-9, 29, 4], [0, 33, 3], [9, 29, 4], [15, 18, 6], [15, 0, 9]];
  arch.slice(1).forEach((b, i) => {
    const a = arch[i]!;
    const out = (p: Vec3): Vec3 => [p[0] * 1.55, p[1] * 1.3 + 2, p[2] - 5];
    m.picture(T, [out(a), a, b, out(b)], i % 5 === 0 ? R.rock : R.rockTop, [0, 0.4, 0.9]);
  });
  for (let i = 0; i < 6; i++) {
    const x = -9 + i * 3.6;
    const h = 5 + hash(i, 1, 77) * 8;
    m.face('crystal', [[x - 1.4, 28, 4.5], [x, 28 - h, 5.5], [x + 1.4, 28, 4.5]], [[0, 0], [0.5, 1], [1, 0]], [0, 0, 1]);
  }
  return m;
}

/** Furniture of the keeper's one room. */
export const furniture = {
  table(): Mesh {
    const m = new Mesh();
    m.box(T, [-14, 9, -9], [14, 11, 9], {}, R.planks);
    for (const x of [-12, 12]) for (const z of [-7, 7]) m.box(T, [x - 1.2, 0, z - 1.2], [x + 1.2, 9, z + 1.2], { top: null }, R.bark);
    m.picture(T, [[-7, 11.2, -5], [-7, 11.2, 5], [3, 11.2, 5], [3, 11.2, -5]], R.paper);
    m.box(T, [7, 11, -5], [10, 15, -2], {}, R.brass);
    return m;
  },
  stool(): Mesh {
    const m = new Mesh();
    m.post(T, [0, 0], [0, 4], [6.6, 4.6], 7, R.bark, R.planks);
    return m;
  },
  bed(): Mesh {
    const m = new Mesh();
    m.box(T, [-9, 0, -16], [9, 7, 16], {}, R.boards);
    m.box(T, [-8.6, 7, -9], [8.6, 9.4, 15.6], {}, R.quilt);
    m.box(T, [-6.4, 7, -15], [6.4, 10, -9.6], {}, R.snowTop);
    m.box(T, [-9.6, 0, -17], [9.6, 14, -15.4], {}, R.planks);
    return m;
  },
  shelf(): Mesh {
    const m = new Mesh();
    m.box(T, [-16, 0, -5], [16, 30, 4], { front: R.books, top: R.planks }, R.boards);
    return m;
  },
  stove(lit: boolean): Mesh {
    const m = new Mesh();
    m.box(T, [-13, 0, -7], [13, 2, 9], {}, R.stone);
    m.box(T, [-9, 2, -5], [9, 18, 6], {}, R.iron);
    m.picture(T, [[-5, 13, 6.4], [-5, 6, 6.4], [5, 6, 6.4], [5, 13, 6.4]], lit ? R.coal : R.black);
    m.post(T, [0, -1], [18, 2.6], [52, 2.6], 7, R.iron);
    m.post(T, [4, 2], [18, 2.8], [22, 2.2], 7, R.brass, R.brass);
    return m;
  },
  chest(): Mesh {
    const m = new Mesh();
    m.box(T, [-12, 0, -5], [12, 12, 6], {}, R.boards);
    m.box(T, [-12.6, 10.4, -5.6], [12.6, 12, 6.6], {}, R.beam);
    m.box(T, [-2, 6, 6], [2, 9.6, 6.8], {}, R.brass);
    return m;
  },
  /** A small lantern on a hook. */
  lamp(): Mesh {
    const m = new Mesh();
    m.post('glass-lit', [0, 0], [0, 3], [6, 3], 6, { u0: 0, v0: 0, u1: 1, v1: 1, width: 16, height: 16 });
    m.post(T, [0, 0], [6, 3.8], [9, 0.8], 6, R.iron);
    m.post(T, [0, 0], [-1.4, 3.6], [0, 3.6], 6, R.iron);
    return m;
  },
  model(): Mesh {
    // The Petrel as the keeper carved her, on a stand.
    const m = new Mesh();
    m.box(T, [-9, 0, -3], [9, 1.6, 3], {}, R.planks);
    m.face(T, [[-9, 6, 0], [-5, 2, 0], [6, 2, 0], [9, 7, 0]], whole.map(([u, v]): Vec2 => [R.hull.u0 + (R.hull.u1 - R.hull.u0) * u, R.hull.v0 + (R.hull.v1 - R.hull.v0) * v]), [0, 0, 1]);
    m.face(T, [[0, 17, 0.2], [-6, 7, 0.2], [0.4, 7, 0.2]], whole.slice(0, 3).map(([u, v]): Vec2 => [R.paper.u0 + (R.paper.u1 - R.paper.u0) * u * 0.1, R.paper.v0 + (R.paper.v1 - R.paper.v0) * v * 0.1]), [0, 0, 1]);
    m.box(T, [0, 6, -0.4], [0.8, 18, 0.4], {}, R.bark);
    return m;
  },
};

/** A tuft-row of tall grass for one tile: two leaning strips, so it reads from above and from a low camera. */
export function grassTile(seed: number): Mesh {
  const m = new Mesh();
  for (const [i, z] of [-3.5, 4.5].entries()) {
    const shift = Math.floor(hash(seed, i, 88) * 4) / 4;
    const w = 8.4;
    m.face('grass', [[-w, 11, z - 4.5], [-w, 0, z + 2], [w, 0, z + 2], [w, 11, z - 4.5]], [[shift, 0], [shift, 1], [shift + 0.5, 1], [shift + 0.5, 0]], [0, 1, 0.25]);
  }
  return m;
}

/** A curtain of the aurora: a folded ribbon standing over the sea, `points` its foot (x, z), its picture `repeat` times along. */
export function curtain(material: string, points: readonly Vec2[], foot: number, height: number, repeat: number, lean: number): Mesh {
  const m = new Mesh();
  const steps = 90;
  const at = (t: number): Vec2 => {
    // A smooth line through the points.
    const s = t * (points.length - 1);
    const i = Math.min(points.length - 2, Math.floor(s));
    const f = s - i;
    const p = (k: number) => points[Math.min(points.length - 1, Math.max(0, k))]!;
    const spline = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f * f * f);
    return [spline(p(i - 1)[0], p(i)[0], p(i + 1)[0], p(i + 2)[0]), spline(p(i - 1)[1], p(i)[1], p(i + 1)[1], p(i + 2)[1])];
  };
  for (let i = 0; i < steps; i++) {
    const [a, b] = [at(i / steps), at((i + 1) / steps)];
    const wave = (k: number) => Math.sin(k * 0.7) * 26 + Math.sin(k * 0.23 + 1) * 40;
    const [ha, hb] = [height + wave(i), height + wave(i + 1)];
    const [ua, ub] = [(i / steps) * repeat, ((i + 1) / steps) * repeat];
    m.face(material, [[a[0], foot + ha, a[1] - lean], [a[0], foot, a[1]], [b[0], foot, b[1]], [b[0], foot + hb, b[1] - lean]], [[ua, 0], [ua, 1], [ub, 1], [ub, 0]], [0, 0, 1]);
  }
  return m;
}

/** The Petrel's nameplate, propped at the great lamp's foot in the end. */
export function nameplate(): Mesh {
  const m = new Mesh();
  m.picture(T, [[-13, 11, -1], [-13, 1, 2], [13, 1, 2], [13, 11, -1]], R.sign, [0, 0.3, 1]);
  m.box(T, [-13.6, 0, -2], [13.6, 1.2, 3], {}, R.beam);
  return m;
}
