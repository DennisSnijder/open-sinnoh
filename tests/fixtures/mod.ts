/**
 * An original test mod for the fixture base (no ROM content): a tiny glTF character written here (three boxes: a
 * body, a head and a nose on its +Z front, with `stand` and `walk` clips), the mod's manifest and records, and the
 * mod as a zip as a player would install it. Used by the install, asset and render unit tests and the browser spec.
 */
import { strToU8, zipSync } from 'fflate';

/** A unit cube: 24 vertices (flat normals per face) and 36 indices. */
function cube(): { positions: number[]; normals: number[]; indices: number[] } {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  // Each face: its normal axis and sign, and two in-plane axes.
  for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]] as const) {
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;
    const base = positions.length / 3;
    for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      const p = [0, 0, 0];
      p[axis] = sign * 0.5;
      p[u] = a!;
      p[v] = b!;
      positions.push(...p);
      const n = [0, 0, 0];
      n[axis] = sign;
      normals.push(...n);
    }
    indices.push(...(sign > 0 ? [base, base + 1, base + 2, base, base + 2, base + 3] : [base, base + 2, base + 1, base, base + 3, base + 2]));
  }
  return { positions, normals, indices };
}

const WALK_TIMES = [0, 0.25, 0.5, 0.75, 1];
const STAND_TIMES = [0, 1, 2];
/** The body's height above the ground in the walk clip: one bob per step (two steps per clip). */
export const WALK_BODY_Y = [7, 8, 7, 8, 7];
export const BODY_Y = 7;

/** The character: a glTF 2.0 JSON and its buffer (`<name>.bin`, referenced by a relative URI). */
export function characterGltf(bin = 'character.bin'): { gltf: string; bin: Uint8Array } {
  const { positions, normals, indices } = cube();
  const floats = (xs: number[]) => new Uint8Array(new Float32Array(xs).buffer);
  const parts = [
    floats(positions),
    floats(normals),
    new Uint8Array(new Uint16Array(indices).buffer),
    floats(WALK_TIMES),
    floats(WALK_BODY_Y.flatMap((y) => [0, y, 0])),
    floats([17, 18, 17, 18, 17].flatMap((y) => [0, y, 0])),
    floats(STAND_TIMES),
    floats([17, 17.5, 17].flatMap((y) => [0, y, 0])),
  ];
  const offsets: number[] = [];
  let length = 0;
  for (const p of parts) {
    offsets.push(length);
    length += p.byteLength;
  }
  const bytes = new Uint8Array(length);
  parts.forEach((p, i) => bytes.set(p, offsets[i]!));
  const view = (i: number, target?: number) => ({ buffer: 0, byteOffset: offsets[i]!, byteLength: parts[i]!.byteLength, ...(target ? { target } : {}) });
  const FLOAT = 5126;
  const material = (name: string, rgb: [number, number, number]) => ({ name, pbrMetallicRoughness: { baseColorFactor: [...rgb, 1], metallicFactor: 0, roughnessFactor: 1 } });
  const mesh = (name: string, mat: number) => ({ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: mat }] });
  const gltf = {
    asset: { version: '2.0', generator: 'OpenSinnoh test fixture (original)' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'character', children: [1, 2] },
      { name: 'body', mesh: 0, translation: [0, BODY_Y, 0], scale: [10, 14, 8] },
      { name: 'head', translation: [0, 17, 0], children: [3, 4] },
      { name: 'face', mesh: 1, scale: [8, 6, 8] },
      { name: 'nose', mesh: 2, translation: [0, 0, 5.5], scale: [3, 3, 3] },
    ],
    meshes: [mesh('body', 0), mesh('face', 1), mesh('nose', 2)],
    materials: [material('teal', [0.1, 0.55, 0.55]), material('cream', [0.95, 0.9, 0.75]), material('gold', [0.95, 0.7, 0.15])],
    accessors: [
      { bufferView: 0, componentType: FLOAT, count: 24, type: 'VEC3', min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { bufferView: 1, componentType: FLOAT, count: 24, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' },
      { bufferView: 3, componentType: FLOAT, count: 5, type: 'SCALAR', min: [0], max: [1] },
      { bufferView: 4, componentType: FLOAT, count: 5, type: 'VEC3' },
      { bufferView: 5, componentType: FLOAT, count: 5, type: 'VEC3' },
      { bufferView: 6, componentType: FLOAT, count: 3, type: 'SCALAR', min: [0], max: [2] },
      { bufferView: 7, componentType: FLOAT, count: 3, type: 'VEC3' },
    ],
    bufferViews: [view(0, 34962), view(1, 34962), view(2, 34963), view(3), view(4), view(5), view(6), view(7)],
    buffers: [{ uri: bin, byteLength: length }],
    animations: [
      {
        name: 'walk',
        samplers: [{ input: 3, output: 4 }, { input: 3, output: 5 }],
        channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }, { sampler: 1, target: { node: 2, path: 'translation' } }],
      },
      { name: 'stand', samplers: [{ input: 6, output: 7 }], channels: [{ sampler: 0, target: { node: 2, path: 'translation' } }] },
    ],
  };
  return { gltf: JSON.stringify(gltf), bin: bytes };
}

export const MOD_ID = 'lantern-folk';

/** The mod's manifest (pack.json), with `edit` applied. */
export const modManifest = (edit: Record<string, unknown> = {}) => ({
  id: MOD_ID,
  name: 'Lantern folk',
  version: '1.2.0',
  engine: '^1.0.0',
  base: 'fixture',
  author: 'The OpenSinnoh tests',
  description: 'The helper in the room as a 3D character, and a new table.',
  dependencies: { fixture: '^0.1.0' },
  loadAfter: ['fixture'],
  ...edit,
});

/**
 * The mod's files: the room's helper becomes a turning 3D character playing its clips (a `sprites` record replaced by
 * a model sprite), and the fixture's table model is patched to the same glTF (model replacement), both from the mod's
 * own `models/` folder.
 */
export function modFiles(manifest: Record<string, unknown> = modManifest()): Record<string, Uint8Array> {
  const id = manifest.id as string;
  const { gltf, bin } = characterGltf();
  const data = {
    models: [{ id: `${id}:MODEL_CHARACTER`, gltf: `${id}:models/character.gltf` }],
    sprites: [{ id: 'fixture:SPRITE_HELPER', model: `${id}:MODEL_CHARACTER`, turns: true, clips: { stand: 'stand', walk: 'walk' } }],
  };
  const patches = [{ registry: 'models', id: 'fixture:MODEL_TABLE', operations: [{ op: 'test', path: '/gltf', value: 'fixture:models/table.gltf' }, { op: 'replace', path: '/gltf', value: `${id}:models/character.gltf` }] }];
  return {
    'pack.json': strToU8(JSON.stringify(manifest, null, 2)),
    'data.json': strToU8(JSON.stringify(data)),
    'patches.json': strToU8(JSON.stringify(patches)),
    'models/character.gltf': strToU8(gltf),
    'models/character.bin': bin,
  };
}

/** The mod as a zip: its files at the root, or in one folder (`folder`), as an archiving tool makes it. */
export function modZip(files: Record<string, Uint8Array> = modFiles(), folder?: string): Uint8Array {
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, bytes]) => [folder ? `${folder}/${path}` : path, bytes])));
}
