/**
 * The maps the bench loads: the repository's own (Aurora Isle, the demo's village and route) and a made-up city in the
 * shape the ROM importer writes (packages/g3d gltf.ts): indexed glTFs with their buffer inside as base64, byte colours,
 * normals, textures bound by name from an area's texture set, doors with joints, a looping prop and texture cards.
 * All of it is generated from numbers here; nothing comes from a ROM.
 */
export interface BenchScene {
  matrix: string;
  area: string;
  camera: string;
  /** Where the camera stands after a load, and the way it walks from there (world units). */
  from: [number, number, number];
  to: [number, number, number];
  /** Another map to leave for, so that coming back is a revisit. */
  away: { matrix: string; area: string; camera: string; from: [number, number, number] };
}
type Rec = { id: string } & Record<string, unknown>;
export type Data = Record<string, Rec[]>;

const N = 512;

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

class Gltf {
  private readonly bytes: Uint8Array[] = [];
  private length = 0;
  readonly json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] as number[] }], nodes: [] as object[], meshes: [] as object[], materials: [] as object[], accessors: [] as object[], bufferViews: [] as object[], buffers: [] as object[], animations: undefined as object[] | undefined };

  view(data: Float32Array | Uint8Array | Uint16Array): number {
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) this.bytes.push(new Uint8Array(pad));
    this.length += pad;
    const b = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    this.json.bufferViews.push({ buffer: 0, byteOffset: this.length, byteLength: b.length });
    this.bytes.push(b);
    this.length += b.length;
    return this.json.bufferViews.length - 1;
  }

  accessor(data: Float32Array | Uint8Array | Uint16Array, type: string, size: number, more: object = {}): number {
    const componentType = data instanceof Float32Array ? 5126 : data instanceof Uint16Array ? 5123 : 5121;
    return this.json.accessors.push({ bufferView: this.view(data), componentType, count: data.length / size, type, ...more }) - 1;
  }

  /** Quads (four corners, a normal and a colour each) as one primitive. */
  primitive(quads: readonly Quad[], material: number): object {
    const n = quads.length * 4;
    const [pos, nrm, uv, col, index] = [new Float32Array(n * 3), new Float32Array(n * 3), new Float32Array(n * 2), new Uint8Array(n * 4), new Uint16Array(quads.length * 6)];
    quads.forEach((q, i) => {
      q.at.forEach((p, k) => {
        pos.set(p, (i * 4 + k) * 3);
        nrm.set(q.normal, (i * 4 + k) * 3);
        uv.set(q.uv[k]!, (i * 4 + k) * 2);
        col.set([255, 255, 255, 255], (i * 4 + k) * 4);
      });
      index.set([0, 1, 2, 0, 2, 3].map((k) => i * 4 + k), i * 6);
    });
    const [min, max] = [[0, 1, 2].map((k) => Math.min(...quads.flatMap((q) => q.at.map((p) => p[k]!)))), [0, 1, 2].map((k) => Math.max(...quads.flatMap((q) => q.at.map((p) => p[k]!))))];
    return {
      attributes: { POSITION: this.accessor(pos, 'VEC3', 3, { min, max }), COLOR_0: this.accessor(col, 'VEC4', 4, { normalized: true }), NORMAL: this.accessor(nrm, 'VEC3', 3), TEXCOORD_0: this.accessor(uv, 'VEC2', 2) },
      indices: this.accessor(index, 'SCALAR', 1),
      material,
      mode: 4,
    };
  }

  text(): string {
    const all = new Uint8Array(this.length);
    let at = 0;
    for (const b of this.bytes) {
      all.set(b, at);
      at += b.length;
    }
    let s = '';
    for (let i = 0; i < all.length; i += 0x8000) s += String.fromCharCode(...all.subarray(i, i + 0x8000));
    this.json.buffers = [{ byteLength: all.length, uri: `data:application/octet-stream;base64,${btoa(s)}` }];
    return JSON.stringify(this.json);
  }
}

type V3 = [number, number, number];
interface Quad { at: [V3, V3, V3, V3]; normal: V3; uv: [number, number][] }
const UV: [number, number][] = [[0, 0], [0, 1], [1, 1], [1, 0]];
function quad(a: V3, b: V3, c: V3, d: V3): Quad {
  const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]] as [V3, V3];
  const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(...n) || 1;
  return { at: [a, b, c, d], normal: [n[0] / l, n[1] / l, n[2] / l], uv: UV };
}
/** A box's five sides that show, each cut in `cut` × `cut` quads. */
function box(x: number, y: number, z: number, w: number, h: number, d: number, cut = 1): Quad[] {
  const face = (o: V3, u: V3, v: V3) =>
    Array.from({ length: cut * cut }, (_, i) => {
      const [p, q] = [(i % cut) / cut, Math.floor(i / cut) / cut];
      const at = (s: number, t: number): V3 => [o[0] + u[0] * s + v[0] * t, o[1] + u[1] * s + v[1] * t, o[2] + u[2] * s + v[2] * t];
      return quad(at(p, q + 1 / cut), at(p, q), at(p + 1 / cut, q), at(p + 1 / cut, q + 1 / cut));
    });
  return [...face([x, y, z + d], [w, 0, 0], [0, h, 0]), ...face([x + w, y, z + d], [0, 0, -d], [0, h, 0]), ...face([x + w, y, z], [-w, 0, 0], [0, h, 0]), ...face([x, y, z], [0, 0, d], [0, h, 0]), ...face([x, y + h, z + d], [w, 0, 0], [0, 0, -d])];
}

const material = (name: string, over: object = {}, blend = false) => ({
  name,
  pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1, baseColorFactor: [1, 1, 1, 1] },
  ...(blend ? { alphaMode: 'BLEND' } : { alphaMode: 'MASK', alphaCutoff: 0.5 }),
  extras: { lantern: { alpha: 31, cull: 'back', fog: true, lit: true, polygonId: 8, depthUpdate: false, diffuse: [0.8, 0.8, 0.8], ambient: [0.4, 0.4, 0.4], specular: [0, 0, 0], emission: [0, 0, 0], lights: 3, texture: name, palette: 'p', ...over } },
});

const LANDS = 9;
const PROPS = 14;
/** Textures of the area's set; every eighth has translucent texels, as the ROM's shadows and glass do. */
const TEXTURES = 40;

export async function city(put: (path: string, data: Uint8Array) => void, data: Data): Promise<void> {
  const text = (path: string, s: string) => put(path, new TextEncoder().encode(s));
  const names: string[] = [];
  for (let i = 0; i < TEXTURES; i++) {
    const canvas = new OffscreenCanvas(64, 64);
    const ctx = canvas.getContext('2d')!;
    const r = rng(i + 1);
    for (let y = 0; y < 64; y += 4)
      for (let x = 0; x < 64; x += 4) {
        const edge = i >= 32 && (x < 8 || x > 52 || y < 8 || y > 52);
        ctx.fillStyle = `rgba(${Math.floor(r() * 256)},${Math.floor(r() * 256)},${Math.floor(r() * 256)},${edge ? 0 : i % 8 === 7 && r() < 0.5 ? 0.5 : 1})`;
        ctx.fillRect(x, y, 4, 4);
      }
    names.push(`t${i}__p`);
    put(`city/set/t${i}__p.png`, new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()));
  }
  text('city/set/index.json', JSON.stringify(names));

  for (let l = 0; l < LANDS; l++) {
    const r = rng(100 + l);
    const g = new Gltf();
    const parts: Quad[][] = Array.from({ length: 18 }, () => []);
    const step = N / 24;
    const h = (x: number, z: number) => (x % 6 === 0 || z % 6 === 0 ? 0 : Math.floor(((x * 7 + z * 13 + l * 5) % 5) / 4) * 8);
    for (let z = 0; z < 24; z++) for (let x = 0; x < 24; x++) {
      const [x0, z0] = [x * step - N / 2, z * step - N / 2];
      parts[Math.floor(r() * 6)]!.push(quad([x0, h(x, z), z0], [x0, h(x, z + 1), z0 + step], [x0 + step, h(x + 1, z + 1), z0 + step], [x0 + step, h(x + 1, z), z0]));
    }
    for (let b = 0; b < 42; b++) parts[6 + Math.floor(r() * 12)]!.push(...box((r() - 0.5) * 460, 0, (r() - 0.5) * 460, 16 + r() * 40, 8 + r() * 60, 16 + r() * 40, 1 + Math.floor(r() * 2)));
    g.json.nodes.push({ name: `land${l}`, mesh: 0 });
    g.json.meshes.push({ primitives: parts.map((q, m) => g.primitive(q, m)) });
    g.json.materials = parts.map((_, m) => material(`t${(m + l) % 24}`, { polygonId: m % 5, lit: m % 5 !== 4, ...(m % 5 === 4 ? { lights: 0 } : {}) }, (m + l) % 8 === 7));
    text(`city/land${l}.gltf`, g.text());
    data.models!.push({ id: `city:land${l}`, gltf: `bench:city/land${l}.gltf` });
  }
  for (let p = 0; p < PROPS; p++) {
    const r = rng(500 + p);
    const g = new Gltf();
    const card = p >= 12;
    const parts: Quad[][] = card ? [[quad([-12, 26, -10], [-12, 6, 4], [12, 6, 4], [12, 26, -10])]] : Array.from({ length: 3 + (p % 3) }, () => box((r() - 0.5) * 30, 0, (r() - 0.5) * 30, 20 + r() * 40, 20 + r() * 50, 20 + r() * 40, 1 + (p % 3)));
    g.json.nodes.push({ name: `root${p}`, children: [1] }, { name: `body${p}`, mesh: 0, ...(p < 2 ? { translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] } : { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 2, 0, 1] }) });
    g.json.meshes.push({ primitives: parts.map((q, m) => g.primitive(q, m)) });
    g.json.materials = parts.map((_, m) => material(card ? `t${32 + p}` : `t${(p * 3 + m) % 32}`, {}, !card && (p * 3 + m) % 8 === 7));
    if (p < 3) {
      const clip = (name: string) => {
        const input = g.accessor(Float32Array.from({ length: 10 }, (_, i) => i / 30), 'SCALAR', 1, { min: [0], max: [9 / 30] });
        const output = g.accessor(Float32Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? i / 3 : 0)), 'VEC3', 3);
        return { name, samplers: [{ input, output, interpolation: 'LINEAR' }], channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }] };
      };
      g.json.animations = p < 2 ? [clip('open'), clip('close')] : [clip('turn')];
    }
    text(`city/prop${p}.gltf`, g.text());
    data.models!.push({ id: `city:prop${p}`, gltf: `bench:city/prop${p}.gltf` });
    const clip = (name: string, loop = false) => ({ clip: name, ticks: 10, ...(loop ? { loop } : {}) });
    data.props!.push({ id: `city:prop${p}`, model: `city:prop${p}`, ...(p < 2 ? { animations: { open: clip('open'), close: clip('close') } } : p === 2 ? { animations: { loop: clip('turn', true) } } : {}) });
  }
  const side = 5;
  for (let c = 0; c < side * side; c++) {
    const r = rng(900 + c);
    const props = Array.from({ length: 30 }, (_, i) => ({ prop: `city:prop${i < 3 ? i % 2 : i < 4 ? 2 : i < 8 ? 12 + (i % 2) : 3 + Math.floor(r() * 9)}`, position: [(r() - 0.5) * 440, i >= 4 && i < 8 ? 20 : 0, (r() - 0.5) * 440], rotation: [0, i >= 4 && i < 8 ? 0 : Math.floor(r() * 4) * 90, 0], scale: [1, 1, 1] }));
    data.chunks!.push({ id: `city:chunk${c}`, model: `city:land${c % LANDS}`, props });
  }
  data.matrices!.push({ id: 'city:matrix', width: side, height: side, chunks: Array.from({ length: side * side }, (_, c) => `city:chunk${c}`) });
  data.areas!.push({ id: 'city:area', light: 'demo:LIGHT_OUTDOOR', mapTextures: 'bench:city/set', propTextures: 'bench:city/set' });
}

const HOME = { matrix: 'demo:MATRIX_HOME', area: 'demo:AREA_INDOOR', camera: 'demo:CAM_INTERIOR', from: [256, 0, 256] as V3 };
export const SCENES: Record<string, BenchScene> = {
  city: { matrix: 'city:matrix', area: 'city:area', camera: 'demo:CAM_OUTDOOR', from: [768, 0, 768], to: [1792, 0, 1792], away: HOME },
  isle: { matrix: 'aurora-isle:MATRIX_LIT', area: 'aurora-isle:AREA_LIT', camera: 'aurora-isle:CAMERA_ISLE', from: [1000, 32, 1290], to: [1100, 96, 700], away: HOME },
  demo: { matrix: 'demo:MATRIX_MAIN', area: 'demo:AREA_OUTDOOR', camera: 'demo:CAM_OUTDOOR', from: [256, 0, 768], to: [256, 0, 300], away: HOME },
};
