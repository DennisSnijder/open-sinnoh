// Models made by code: triangles collected by material, and a writer for glTF (one .gltf and one .bin).
import type { Region } from './image.ts';

export type Vec3 = readonly [number, number, number];
export type Vec2 = readonly [number, number];

/** A material, as the engine reads it (docs/modding.md, `extras.lantern`). */
export interface Material {
  /** Its texture's file, beside the model. */
  texture: string;
  /** Lit by the area's lights (with the colours in MATTE); else drawn as it is painted. */
  lit?: boolean;
  /** Which of the area's four lights reach it, a bit each. */
  lights?: number;
  /** The DS's polygon alpha, 1-31. */
  alpha?: number;
  /** The texture's own alpha blends (else it only cuts out). */
  blend?: boolean;
  bothSides?: boolean;
  /** Surfaces with different ids get the DS's dark edge between them. */
  polygonId?: number;
  fog?: boolean;
  /** Glows by itself: added to every colour it is lit with. */
  emission?: Vec3;
  /** A light: the Subtle and Cinematic looks light the ground and the people around it, in the colour of its texture. */
  glow?: 'lamp' | 'window';
}

/** How a lit surface answers the light. The land takes the same numbers from the area's light, so all of it matches. */
export const MATTE = { diffuse: [0.62, 0.62, 0.62], ambient: [0.34, 0.34, 0.34], specular: [0, 0, 0], emission: [0.06, 0.06, 0.08] } as const;

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function unit(a: Vec3): Vec3 {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
}

interface Part {
  position: number[];
  uv: number[];
  normal: number[];
  index: number[];
}

/** An animation of one node: a pose (translation, turn about y in degrees, scale) at each key. */
export interface Clip {
  name: string;
  /** Seconds (30 ticks each). */
  length: number;
  keys: { at: number; move?: Vec3; turn?: Vec3; scale?: Vec3 }[];
}

export class Mesh {
  readonly parts = new Map<string, Part>();
  constructor(readonly name = 'root', readonly clips: Clip[] = [], readonly origin: Vec3 = [0, 0, 0]) {}

  part(material: string): Part {
    let p = this.parts.get(material);
    if (!p) this.parts.set(material, (p = { position: [], uv: [], normal: [], index: [] }));
    return p;
  }

  vertex(material: string, at: Vec3, uv: Vec2, normal: Vec3): number {
    const p = this.part(material);
    p.position.push(...at);
    p.uv.push(...uv);
    p.normal.push(...unit(normal));
    return p.position.length / 3 - 1;
  }

  /** A face through its corners, anticlockwise seen from its front. */
  face(material: string, corners: readonly Vec3[], uvs: readonly Vec2[], normal?: Vec3 | readonly Vec3[]): void {
    const flat = cross(sub(corners[1]!, corners[0]!), sub(corners[2]!, corners[0]!));
    const own = normal ?? flat;
    const ids = corners.map((c, i) => this.vertex(material, c, uvs[i]!, (Array.isArray(own[0]) ? own[i] : own) as Vec3));
    for (let i = 2; i < ids.length; i++) this.part(material).index.push(ids[0]!, ids[i - 1]!, ids[i]!);
  }

  /** A four-cornered face showing one picture of the atlas: top left, bottom left, bottom right, top right. */
  picture(material: string, [tl, bl, br, tr]: readonly [Vec3, Vec3, Vec3, Vec3], r: Region, normal?: Vec3): void {
    this.face(material, [tl, bl, br, tr], [[r.u0, r.v0], [r.u0, r.v1], [r.u1, r.v1], [r.u1, r.v0]], normal);
  }

  /** Copies another mesh in: scaled, tipped forward (`pitch`, degrees about x), turned (degrees about y) and moved. */
  add(other: Mesh, at: Vec3 = [0, 0, 0], turn = 0, size: number | Vec3 = 1, pitch = 0): this {
    const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
    const [cp, sp] = [Math.cos((pitch * Math.PI) / 180), Math.sin((pitch * Math.PI) / 180)];
    const place = (x: number, y: number, z: number): Vec3 => {
      const [ty, tz] = [y * cp - z * sp, y * sp + z * cp];
      return [x * c + tz * s, ty, -x * s + tz * c];
    };
    const k: Vec3 = typeof size === 'number' ? [size, size, size] : size;
    for (const [material, from] of other.parts) {
      const to = this.part(material);
      const base = to.position.length / 3;
      for (let i = 0; i < from.position.length; i += 3) {
        to.position.push(...add(at, place(from.position[i]! * k[0], from.position[i + 1]! * k[1], from.position[i + 2]! * k[2])));
        to.normal.push(...unit(place(from.normal[i]! / k[0], from.normal[i + 1]! / k[1], from.normal[i + 2]! / k[2])));
      }
      to.uv.push(...from.uv);
      to.index.push(...from.index.map((n) => n + base));
    }
    return this;
  }

  /** A box between two corners; each side shows its picture whole. `null` leaves a side out. */
  box(material: string, [x0, y0, z0]: Vec3, [x1, y1, z1]: Vec3, sides: { front?: Region | null; back?: Region | null; left?: Region | null; right?: Region | null; top?: Region | null }, all?: Region): void {
    const side = (r: Region | null | undefined, corners: readonly [Vec3, Vec3, Vec3, Vec3]) => {
      const region = r === undefined ? all : r;
      if (region) this.picture(material, corners, region);
    };
    side(sides.front, [[x0, y1, z1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1]]);
    side(sides.back, [[x1, y1, z0], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0]]);
    side(sides.left, [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]]);
    side(sides.right, [[x1, y1, z1], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0]]);
    side(sides.top, [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]);
  }

  /** A round post or cone of `n` sides from `y0` to `y1`; its picture goes round it once. `cap`: the top's picture. */
  post(material: string, [cx, cz]: Vec2, [y0, r0]: Vec2, [y1, r1]: Vec2, n: number, r: Region, cap?: Region, offset = 0): void {
    const ring = (y: number, radius: number, i: number): Vec3 => {
      const a = ((i + offset) / n) * 2 * Math.PI;
      return [cx + Math.sin(a) * radius, y, cz + Math.cos(a) * radius];
    };
    for (let i = 0; i < n; i++) {
      const [u0, u1] = [r.u0 + ((r.u1 - r.u0) * i) / n, r.u0 + ((r.u1 - r.u0) * (i + 1)) / n];
      const [tl, bl, br, tr] = [ring(y1, r1, i), ring(y0, r0, i), ring(y0, r0, i + 1), ring(y1, r1, i + 1)];
      const corners = r1 > 0 ? [tl, bl, br, tr] : [tl, bl, br];
      this.face(material, corners, r1 > 0 ? [[u0, r.v0], [u0, r.v1], [u1, r.v1], [u1, r.v0]] : [[(u0 + u1) / 2, r.v0], [u0, r.v1], [u1, r.v1]]);
    }
    if (cap) {
      const mid: Vec2 = [(cap.u0 + cap.u1) / 2, (cap.v0 + cap.v1) / 2];
      const corners = Array.from({ length: n }, (_, i) => ring(y1, r1, i));
      const uvs = corners.map((c): Vec2 => [mid[0] + (((c[0] - cx) / r1) * (cap.u1 - cap.u0)) / 2, mid[1] + (((c[2] - cz) / r1) * (cap.v1 - cap.v0)) / 2]);
      this.face(material, corners, uvs, [0, 1, 0]);
    }
  }
}

/** Writes meshes (one node each) as a glTF document and its buffer. */
export function gltf(meshes: readonly Mesh[], materials: Record<string, Material>, binName: string): { json: object; bin: Buffer } {
  const chunks: Buffer[] = [];
  let length = 0;
  const bufferViews: object[] = [];
  const accessors: object[] = [];
  const put = (data: Buffer, accessor: object, target?: number) => {
    const pad = Buffer.alloc((4 - (length % 4)) % 4);
    chunks.push(pad, data);
    bufferViews.push({ buffer: 0, byteOffset: length + pad.length, byteLength: data.length, ...(target ? { target } : {}) });
    length += pad.length + data.length;
    accessors.push({ bufferView: bufferViews.length - 1, ...accessor });
    return accessors.length - 1;
  };
  const floats = (data: number[], size: 1 | 2 | 3 | 4, bounds: boolean, target?: number) => {
    const column = (i: number) => data.filter((_, k) => k % size === i).map(Math.fround);
    const range = bounds ? { min: Array.from({ length: size }, (_, i) => Math.min(...column(i))), max: Array.from({ length: size }, (_, i) => Math.max(...column(i))) } : {};
    return put(Buffer.from(new Float32Array(data).buffer), { componentType: 5126, count: data.length / size, type: size === 1 ? 'SCALAR' : `VEC${size}`, ...range }, target);
  };
  const used = [...new Set(meshes.flatMap((m) => [...m.parts.keys()]))];
  const images = [...new Set(used.map((name) => {
    const m = materials[name];
    if (!m) throw new Error(`gltf: no material ${name}`);
    return m.texture;
  }))];
  const nodes: object[] = [];
  const clips = new Map<string, { channels: object[]; samplers: object[] }>();
  const gltfMeshes = meshes.map((mesh, node) => {
    nodes.push({ name: mesh.name, mesh: node, ...(mesh.origin.some(Boolean) ? { translation: mesh.origin } : {}) });
    for (const clip of mesh.clips) {
      const animation = clips.get(clip.name) ?? { channels: [], samplers: [] };
      clips.set(clip.name, animation);
      const input = floats(clip.keys.map((k) => k.at * clip.length), 1, true);
      const channel = (path: string, values: number[], size: 3 | 4) => {
        animation.samplers.push({ input, output: floats(values, size, false), interpolation: 'LINEAR' });
        animation.channels.push({ sampler: animation.samplers.length - 1, target: { node, path } });
      };
      if (clip.keys[0]!.move) channel('translation', clip.keys.flatMap((k) => add(mesh.origin, k.move!)), 3);
      if (clip.keys[0]!.turn) channel('rotation', clip.keys.flatMap((k) => quaternion(k.turn!)), 4);
      if (clip.keys[0]!.scale) channel('scale', clip.keys.flatMap((k) => [...k.scale!]), 3);
    }
    return {
      name: mesh.name,
      primitives: [...mesh.parts].map(([name, p]) => ({
        attributes: {
          POSITION: floats(p.position, 3, true, 34962),
          TEXCOORD_0: floats(p.uv, 2, false, 34962),
          ...(materials[name]!.lit ? { NORMAL: floats(p.normal, 3, false, 34962) } : {}),
        },
        indices: put(Buffer.from(new Uint16Array(p.index).buffer), { componentType: 5123, count: p.index.length, type: 'SCALAR' }, 34963),
        material: used.indexOf(name),
      })),
    };
  });
  const json = {
    asset: { version: '2.0', generator: 'aurora-isle/source' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes: gltfMeshes,
    materials: used.map((name) => {
      const m = materials[name]!;
      return {
        name,
        pbrMetallicRoughness: { baseColorTexture: { index: images.indexOf(m.texture) }, metallicFactor: 0 },
        ...(m.bothSides ? { doubleSided: true } : {}),
        ...(m.blend ? { alphaMode: 'BLEND' } : {}),
        extras: { lantern: { alpha: m.alpha ?? 31, cull: m.bothSides ? 'none' : 'back', fog: m.fog ?? true, lit: !!m.lit, polygonId: m.polygonId ?? 0, ...(m.glow ? { glow: m.glow } : {}), ...(m.lit ? { lights: m.lights ?? 0b0111, ...MATTE, ...(m.emission ? { emission: m.emission } : {}) } : {}) } },
      };
    }),
    textures: images.map((_, i) => ({ source: i, sampler: 0 })),
    images: images.map((uri) => ({ uri })),
    samplers: [{ magFilter: 9728, minFilter: 9728, wrapS: 10497, wrapT: 10497 }],
    ...(clips.size ? { animations: [...clips].map(([name, a]) => ({ name, ...a })) } : {}),
    accessors,
    bufferViews,
    buffers: [{ uri: binName, byteLength: length }],
  };
  return { json, bin: Buffer.concat(chunks) };
}

/** Degrees about x, y and z (in that order) as a quaternion. */
function quaternion([x, y, z]: Vec3): number[] {
  const h = Math.PI / 360;
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(x * h), Math.sin(x * h), Math.cos(y * h), Math.sin(y * h), Math.cos(z * h), Math.sin(z * h)];
  return [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz + sx * sy * cz, cx * cy * cz - sx * sy * sz];
}
