import type { AssetRef } from '@opensinnoh/contracts';
import { compose, decompose, IDENTITY, meant, multiply, type Attribute, type Geometry, type Mat4, type Numbers, type Pose } from './geometry.ts';
import type { OpenSinnohExtras } from './material-key.ts';

/** A material of a glTF, as far as the renderer reads one (materials.ts `Materials.convert`). */
export interface MaterialRecord {
  name: string;
  /** Linear, as glTF writes it. */
  color: readonly [number, number, number];
  /** alphaMode BLEND. */
  blend: boolean;
  doubleSided: boolean;
  /** `extras.lantern`. */
  extras: OpenSinnohExtras;
  /** Its own texture (a mod's model; those of the ROMs name theirs in the extras). */
  map?: MapRecord;
}
export interface MapRecord {
  /** Which image of which model: the same for every material that shows it the same way. */
  id: AssetRef;
  image: number;
  name: string;
  wrap: readonly [Wrap, Wrap];
  /** Which set of UVs it takes. */
  channel: number;
  transform?: { offset: readonly number[]; scale: readonly number[]; rotation: number };
}
export type Wrap = 'repeat' | 'clamp' | 'mirror';

/** A mesh of a model: its triangles (not indexed) in its node's space, and the matrices of the nodes over it, the outermost first. */
export interface ModelMesh {
  geometry: Geometry;
  nodes: readonly Mat4[];
  material: MaterialRecord;
}
/** Where a mesh stands, its model placed by `root`. */
export const worldOf = ({ nodes }: ModelMesh, root: Mat4 = IDENTITY): Mat4 => nodes.reduce(multiply, root);
export interface Model {
  /** In the order three's GLTFLoader puts them in the scene. */
  meshes: ModelMesh[];
  /** Null for a model that needs more of three than nodes that move: a skinned or morphed one, or one with cubic clips. */
  rig: Rig | null;
  /** Reads an image of its materials' maps. */
  image(index: number): Promise<Blob>;
}

/** What moves a model: its nodes, each after the one it hangs from, and its clips. */
export interface Rig {
  nodes: { parent: number | null; pose: Pose; meshes: { name: string; material: MaterialRecord }[] }[];
  clips: { name: string; tracks: { node: number; moves: Moves; times: Float32Array; values: Float32Array; steps: boolean }[] }[];
}
type Moves = 'position' | 'quaternion' | 'scale';

interface Json {
  skins?: unknown[];
  animations?: { name?: string; channels: { sampler: number; target: { node?: number; path: string } }[]; samplers: { input: number; output: number; interpolation?: string }[] }[];
  extensionsRequired?: string[];
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: { mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  meshes?: { name?: string; primitives: { attributes: Record<string, number>; indices?: number; material?: number; mode?: number; targets?: unknown[] }[] }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; normalized?: boolean; count: number; type: string; sparse?: Sparse }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; extensions?: Record<string, unknown> }[];
  buffers?: { uri?: string; byteLength: number }[];
  materials?: { name?: string; alphaMode?: string; doubleSided?: boolean; extras?: { lantern?: OpenSinnohExtras }; pbrMetallicRoughness?: { baseColorFactor?: number[]; baseColorTexture?: TextureInfo } }[];
  textures?: { name?: string; sampler?: number; source?: number; extensions?: Record<string, { source?: number } | undefined> }[];
  samplers?: { wrapS?: number; wrapT?: number }[];
  images?: { name?: string; uri?: string; bufferView?: number; mimeType?: string }[];
}
interface Sparse {
  count: number;
  indices: { bufferView: number; byteOffset?: number; componentType: number };
  values: { bufferView: number; byteOffset?: number };
}
interface TextureInfo {
  index: number;
  texCoord?: number;
  extensions?: { KHR_texture_transform?: { offset?: number[]; scale?: number[]; rotation?: number; texCoord?: number } };
}

/** What three's GLTFLoader reads without a decoder of its own; a file that cannot be read without another says so. */
const READ = /^(KHR_(mesh_quantization|texture_transform|materials_.*|lights_punctual)|EXT_(texture_webp|texture_avif|materials_bump))$/;
const COMPONENTS: Record<number, new (buffer: ArrayBufferLike, offset?: number, length?: number) => Numbers> = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const NAMES: Record<string, string> = { POSITION: 'position', NORMAL: 'normal', TANGENT: 'tangent', TEXCOORD_0: 'uv', TEXCOORD_1: 'uv1', TEXCOORD_2: 'uv2', TEXCOORD_3: 'uv3', COLOR_0: 'color', WEIGHTS_0: 'skinWeight', JOINTS_0: 'skinIndex' };
const WRAPS: Record<number, Wrap> = { 10497: 'repeat', 33071: 'clamp', 33648: 'mirror' };
const [TRIANGLES, STRIP, FAN] = [4, 5, 6];

function bytesOf(uri: string): Uint8Array {
  const comma = uri.indexOf(',');
  if (!/;base64$/.test(uri.slice(0, comma))) return new TextEncoder().encode(decodeURIComponent(uri.slice(comma + 1)));
  const text = atob(uri.slice(comma + 1));
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

/** Reads a glTF for what the map's worker draws from it. `file`: a file beside it, by the uri it writes. `ref`: what the model is called in errors and in its maps' ids. */
export async function readGltf(text: string, ref: AssetRef, file: (uri: string) => Promise<Blob>): Promise<Model> {
  const json = JSON.parse(text) as Json;
  const unread = (json.extensionsRequired ?? []).filter((e) => !READ.test(e));
  if (unread.length) throw new Error(`glTF ${ref} needs ${unread.join(', ')}, which this renderer does not read`);
  const buffers = await Promise.all((json.buffers ?? []).map(async ({ uri }) => {
    if (!uri) throw new Error(`glTF ${ref} has a buffer without a uri`);
    return uri.startsWith('data:') ? bytesOf(uri) : new Uint8Array(await (await file(uri)).arrayBuffer());
  }));
  /** `count` × `size` numbers of a buffer view, from its stride if it has one. */
  const numbers = (view: number, offset: number, type: number, count: number, size: number): Numbers => {
    const { buffer, byteOffset = 0, byteStride } = json.bufferViews![view]!;
    const Type = COMPONENTS[type]!;
    const bytes = buffers[buffer]!;
    const width = new Type(new ArrayBuffer(0)).BYTES_PER_ELEMENT;
    const start = bytes.byteOffset + byteOffset + offset;
    if (!byteStride || byteStride === width * size) return start % width ? new Type(bytes.slice(byteOffset + offset, byteOffset + offset + width * size * count).buffer) : new Type(bytes.buffer, start, count * size);
    const out = new Type(new ArrayBuffer(width * size * count));
    const to = new Uint8Array(out.buffer);
    for (let i = 0; i < count; i++) to.set(bytes.subarray(byteOffset + offset + i * byteStride, byteOffset + offset + i * byteStride + width * size), i * width * size);
    return out;
  };
  const accessor = (index: number): Attribute => {
    const a = json.accessors![index]!;
    const itemSize = SIZES[a.type]!;
    let array = a.bufferView === undefined ? new COMPONENTS[a.componentType]!(new ArrayBuffer(new COMPONENTS[a.componentType]!(new ArrayBuffer(0)).BYTES_PER_ELEMENT * a.count * itemSize)) : numbers(a.bufferView, a.byteOffset ?? 0, a.componentType, a.count, itemSize);
    if (a.sparse) {
      const { count, indices, values } = a.sparse;
      const at = numbers(indices.bufferView, indices.byteOffset ?? 0, indices.componentType, count, 1);
      const v = numbers(values.bufferView, values.byteOffset ?? 0, a.componentType, count, itemSize);
      array = array.slice();
      for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) array[at[i]! * itemSize + k] = v[i * itemSize + k]!;
    }
    return { array, itemSize, normalized: a.normalized === true };
  };

  const materials = (json.materials ?? []).map((m): MaterialRecord => {
    const [r = 1, g = 1, b = 1] = m.pbrMetallicRoughness?.baseColorFactor ?? [];
    const info = m.pbrMetallicRoughness?.baseColorTexture;
    const map = info && mapOf(json, ref, info);
    return { name: m.name ?? '', color: [r, g, b], blend: m.alphaMode === 'BLEND', doubleSided: m.doubleSided === true, extras: m.extras?.lantern ?? {}, ...(map ? { map } : {}) };
  });
  const plain: MaterialRecord = { name: '', color: [1, 1, 1], blend: false, doubleSided: false, extras: {} };

  const read = new Map<number, Attribute>();
  const once = (index: number) => read.get(index) ?? read.set(index, accessor(index)).get(index)!;
  const meshes = (json.meshes ?? []).map((mesh) =>
    mesh.primitives.flatMap(({ attributes, indices, material, mode = TRIANGLES }) => {
      // Lines and points are no part of a map's surface.
      if (mode < TRIANGLES || attributes.POSITION === undefined) return [];
      const listed = Object.entries(attributes).map(([name, index]) => [NAMES[name] ?? name.toLowerCase(), once(index)] as const);
      const order = corners(mode, indices === undefined ? null : once(indices).array, listed[0]![1].array.length / listed[0]![1].itemSize);
      const geometry = Object.fromEntries(listed.map(([name, a]) => [name, taken(name, a, order)]));
      return [{ geometry, material: material === undefined ? plain : materials[material]! }];
    }),
  );
  const out: ModelMesh[] = [];
  const rigged: Rig['nodes'] = [];
  const places = new Map<number, number>();
  const visit = (index: number, parent: number | null, over: readonly Mat4[]): void => {
    const n = json.nodes![index]!;
    const pose = n.matrix ? decompose(n.matrix) : ([n.translation ?? [0, 0, 0], n.rotation ?? [0, 0, 0, 1], n.scale ?? [1, 1, 1]] as unknown as Pose);
    const nodes = [...over, compose(...pose)];
    const own = n.mesh === undefined ? [] : meshes[n.mesh]!;
    for (const m of own) out.push({ ...m, nodes });
    const place = rigged.push({ parent, pose, meshes: own.map(({ material }) => ({ name: json.meshes![n.mesh!]!.name ?? '', material })) }) - 1;
    places.set(index, place);
    for (const child of n.children ?? []) visit(child, place, nodes);
  };
  for (const node of json.scenes?.[json.scene ?? 0]?.nodes ?? []) visit(node, null, []);
  const rig = rigOf(json, rigged, places, (index) => {
    const a = once(index);
    return a.array instanceof Float32Array ? a.array.slice() : Float32Array.from(a.array, (_, i) => meant(a)(i));
  });
  // Keep only the image data needed by `image()`, extracted into a top-level helper so V8 does not pin `json`/`buffers`.
  const images: ImageEntry[] = (json.images ?? []).map(({ uri, bufferView, mimeType = '' }) => {
    if (uri !== undefined) return { uri };
    const { buffer, byteOffset = 0, byteLength } = json.bufferViews![bufferView!]!;
    return { bytes: buffers[buffer]!.slice(byteOffset, byteOffset + byteLength) as Uint8Array<ArrayBuffer>, mimeType };
  });
  return { meshes: out, rig, image: imageReader(images, file) };
}

type ImageEntry = { uri: string } | { bytes: Uint8Array<ArrayBuffer>; mimeType: string };

function imageReader(images: readonly ImageEntry[], file: (uri: string) => Promise<Blob>): Model['image'] {
  return async (index) => {
    const entry = images[index]!;
    if ('bytes' in entry) return new Blob([entry.bytes], { type: entry.mimeType });
    return entry.uri.startsWith('data:') ? new Blob([bytesOf(entry.uri) as Uint8Array<ArrayBuffer>], { type: entry.uri.slice(5, entry.uri.search(/[;,]/)) }) : file(entry.uri);
  };
}

const MOVES: Record<string, Moves> = { translation: 'position', rotation: 'quaternion', scale: 'scale' };
function rigOf(json: Json, nodes: Rig['nodes'], places: ReadonlyMap<number, number>, numbers: (accessor: number) => Float32Array): Rig | null {
  const samplers = json.animations?.flatMap((a) => a.samplers) ?? [];
  const channels = json.animations?.flatMap((a) => a.channels) ?? [];
  if (json.skins?.length || json.meshes?.some((m) => m.primitives.some((p) => p.targets)) || samplers.some((s) => s.interpolation === 'CUBICSPLINE') || channels.some((c) => !MOVES[c.target.path])) return null;
  const clips = (json.animations ?? []).map(({ name, channels, samplers }, i) => ({
    name: name || `animation_${i}`,
    tracks: channels.flatMap(({ sampler, target: { node, path } }) => {
      const place = node === undefined ? undefined : places.get(node);
      const { input, output, interpolation } = samplers[sampler]!;
      return place === undefined ? [] : [{ node: place, moves: MOVES[path]!, times: numbers(input), values: numbers(output), steps: interpolation === 'STEP' }];
    }),
  }));
  return { nodes, clips };
}

function mapOf(json: Json, ref: AssetRef, { index, texCoord = 0, extensions }: TextureInfo): MapRecord {
  const { name, sampler, source, extensions: other } = json.textures![index]!;
  const image = other?.EXT_texture_webp?.source ?? other?.EXT_texture_avif?.source ?? source;
  if (image === undefined) throw new Error(`glTF ${ref}: texture ${index} has no image this renderer reads`);
  const { wrapS = 10497, wrapT = 10497 } = json.samplers?.[sampler ?? -1] ?? {};
  const t = extensions?.KHR_texture_transform;
  const channel = t?.texCoord ?? texCoord;
  const transform = t && { offset: t.offset ?? [0, 0], scale: t.scale ?? [1, 1], rotation: t.rotation ?? 0 };
  return {
    id: `${ref}#${index}${channel || transform ? JSON.stringify([channel, transform]) : ''}`,
    image,
    name: name || json.images![image]!.name || '',
    wrap: [WRAPS[wrapS] ?? 'repeat', WRAPS[wrapT] ?? 'repeat'],
    channel,
    ...(transform ? { transform } : {}),
  };
}

/** Which vertex each corner of each triangle is; null: one after another. */
function corners(mode: number, index: Numbers | null, count: number): ArrayLike<number> | null {
  if (mode === TRIANGLES) return index;
  const n = (index?.length ?? count) - 2;
  const at = (i: number) => index?.[i] ?? i;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (mode === FAN) out.push(at(0), at(i + 1), at(i + 2));
    else if (mode === STRIP && i % 2) out.push(at(i + 2), at(i + 1), at(i));
    else out.push(at(i), at(i + 1), at(i + 2));
  }
  return out;
}

/** An attribute's values, corner by corner. What moves with the mesh is in floats, whatever the file keeps it in. */
function taken(name: string, a: Attribute, order: ArrayLike<number> | null): Attribute {
  const { itemSize } = a;
  const moves = name === 'position' || name === 'normal' || name === 'tangent';
  const from = moves && !(a.array instanceof Float32Array) ? { array: Float32Array.from(a.array, (_, i) => meant(a)(i)), itemSize, normalized: false } : a;
  if (!order) return from;
  const array = new (from.array.constructor as new (n: number) => Numbers)(order.length * itemSize);
  for (let i = 0, to = 0; i < order.length; i++) for (let k = 0, at = order[i]! * itemSize; k < itemSize; k++) array[to++] = from.array[at++]!;
  return { ...from, array };
}
