import type { AssetRef } from '@opensinnoh/contracts';
import { loadOnce, resolvePackPath } from '@opensinnoh/core';
import { cardFoot, cardOf, restCards } from '../cards.ts';
import { withCaveBacks } from '../cave-backs.ts';
import { caveLight, glowKind, type CaveLight, type GlowKind } from '../enhanced/light-sources.ts';
import { goneOn } from '../goes-on.ts';
import type { LightTemplate } from '../lighting.ts';
import { withSkirts, type Side } from '../skirts.ts';
import { compose, floats, meant, moved, movePositions, multiply, recompose, sphereOf, turned, type Attribute, type Geometry, type Numbers, type Sphere, type Vec3 } from './geometry.ts';
import { readGltf, worldOf, type MapRecord, type MaterialRecord, type Model, type Rig } from './gltf.ts';
import { boundTexture, fadeOf, materialKey, textureAnimation, type AnimationTarget, type Sets } from './material-key.ts';
import { indexOverhead, type Overhead } from './overhead.ts';
import { setList, setTexture } from './set-files.ts';
import { alphasOf, footV, pixelsOf, type TexelAlphas } from './texels.ts';
import { CELLS, raiseTops } from './tops.ts';
import { lightGeometry, type Lit, type MaterialSource, type Turn } from './vertex-light.ts';

interface Placed {
  model: string;
  position: readonly number[];
  /** Degrees about x, y and z. */
  rotation: readonly number[];
  scale: readonly number[];
}
/** A chunk to build: its land and the props on it. */
export interface BakeJob {
  chunk: string;
  /** Where the chunk's middle is in the world. */
  origin: Vec3;
  models: Record<string, { gltf: AssetRef; animations: readonly AnimationTarget[] }>;
  /** Texture animations that apply to every model. */
  animations: readonly AnimationTarget[];
  /** `goesOn`: the land is drawn on past its cut edges (goes-on.ts). */
  land: { model: string; sets: Sets; colours: MaterialSource; sides: readonly Side[]; goesOn: boolean };
  /** `placed`: those that never move, which become part of the chunk; `moving`: those the page draws as objects of their own. */
  props: { sets: Sets; colours: MaterialSource; placed: readonly Placed[]; moving: readonly Placed[] };
  light: LightTemplate;
  /** From view space to the world. */
  view: Turn;
  /** Which way the DS camera looks, where texture cards need their feet on the ground: under a perspective camera (cards.ts). */
  cards: Vec3 | null;
  /** Finds what glows at night, and what lights a cave. */
  glows: boolean;
  caves: boolean;
  /** Looks for its highest points, for the angled camera. */
  tops: boolean;
}

/** A mesh of a built chunk: `count` corners of its `buffers`, from `start` on. */
interface Slice {
  buffers: number;
  start: number;
  count: number;
  sphere: Sphere;
  /** How it is lit (`Lit`): its normals are those of its corners in the buffers. */
  lit: Omit<Lit, 'normals'> | null;
}
/** All of a chunk that is drawn with one material, in the chunk's coordinates. */
export interface BakedMesh extends Slice {
  /** Which of the materials sent so far (`Baked.materials`). */
  material: number;
  glow: GlowKind | null;
  cave: CaveLight | null;
  said: boolean;
}
/** A mesh of a moving prop, in its own space, lit where it stands at rest. */
export type MovingMesh = Slice;
/** A material of the chunks: the glTF's, its model (whose texture animations it has) and what binds its textures. */
export interface BakedMaterial {
  material: MaterialRecord;
  model: string;
  of: 'land' | 'props';
  vertexColors: boolean;
}
/** What the meshes of a chunk share: the attributes of all that have the same ones, one mesh after another, and their normals in the world where they are lit. */
export interface Buffers {
  attributes: Geometry;
  normals: Float32Array | null;
}
/** Where the land is, from its cell's corner. */
export interface Land {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
export interface Baked {
  buffers: Buffers[];
  /** The materials that no chunk of the field had before. */
  materials: { id: number; made: BakedMaterial }[];
  meshes: BakedMesh[];
  /** The meshes of each moving prop, in the order of its model. */
  moving: MovingMesh[][];
  /** The land, where it is smaller than its cell. */
  land: Land | null;
  /** Where the feet of the texture cards rest, and those that found no ground. */
  cardFeet: { rested: Vec3[]; unrested: Vec3[] };
  overhead: Overhead;
  tops: Float32Array | null;
}

/** A texture's image, what its texels are and, for a model's own, how it is mapped. */
export interface Decoded {
  image: ImageBitmap;
  alphas: TexelAlphas;
  map?: MapRecord;
}
/** What the page draws with, sent as soon as it is here: a texture, the names a texture set lists, or what moves a model. */
export type Piece = Decoded | { names: string[] } | { rig: Rig | null };

/** Half a chunk, world units. */
const HALF = 256;
/**
 * Models whose geometry is copied out at each use (land chunks and props) stay parsed for this many of the latest:
 * a map visited again (out of a house, back into the town) builds without reading them from storage again, which took
 * 60–400 ms each, while capping worker heap over long sessions.
 */
const KEPT_LANDS = 32;
const KEPT_PROPS = 96;

/** What the bake asks of a texture: its texels' alphas, and the V of its lowest opaque row. */
interface Looked {
  alphas: TexelAlphas;
  foot: number | null;
}

interface Part extends BakedMaterial {
  key: string;
  geometry: Geometry;
  lit: Lit | null;
  glow: GlowKind | null;
  cave: CaveLight | null;
  said: boolean;
  /** Whether its faces are cards (`Overhead.cards`). */
  card: Promise<boolean>;
}

/** Builds the chunks of one field, from its files (`read`); hands their textures to the page as they come (`send`). */
export class Baker {
  private readonly models = new Map<AssetRef, Promise<Model>>();
  /** The lands and props among them, least recently used first. */
  private lands: AssetRef[] = [];
  private props: AssetRef[] = [];
  /** The materials sent, by key: their numbers. */
  private readonly materials = new Map<string, number>();
  private readonly sentRigs = new Set<AssetRef>();
  private readonly sendingRigs = new Map<AssetRef, Promise<void>>();
  private readonly sets = new Map<AssetRef, Promise<ReadonlySet<string>>>();
  /** By the ref it is sent as: looked-up texel metadata and in-flight sends. */
  private readonly textures = new Map<AssetRef, Promise<Looked>>();
  private readonly sendingTextures = new Map<AssetRef, Promise<Looked>>();
  /** Embedded model textures, so an evicted texture can be re-read from its glTF even after the model was evicted. */
  private readonly embedded = new Map<AssetRef, { gltf: AssetRef; map: MapRecord }>();

  constructor(
    private readonly read: (ref: AssetRef) => Promise<Blob>,
    private readonly send: (ref: AssetRef, piece: Piece) => void,
  ) {}

  private model(ref: AssetRef): Promise<Model> {
    const [pack, path] = [ref.slice(0, ref.indexOf(':')), ref.slice(ref.indexOf(':') + 1)];
    return loadOnce(this.models, ref, async () => readGltf(await (await this.read(ref)).text(), ref, (uri) => this.read(`${pack}:${resolvePackPath(path, decodeURIComponent(uri))}` as AssetRef)));
  }

  /** The `<texture>__<palette>` names a texture set lists. */
  set(set: AssetRef): Promise<ReadonlySet<string>> {
    return loadOnce(this.sets, set, async () => {
      const names = JSON.parse(await (await this.read(setList(set))).text()) as unknown;
      if (!Array.isArray(names) || !names.every((x) => typeof x === 'string')) throw new Error(`texture set ${set}: index.json is not a list of names`);
      this.send(setList(set), { names });
      return new Set<string>(names);
    });
  }

  /** Sends what moves a model, once while the page still holds it (or always when `force` is set). */
  rig(ref: AssetRef, force = false): Promise<void> {
    if (!force && this.sentRigs.has(ref)) return Promise.resolve();
    const inflight = this.sendingRigs.get(ref);
    if (inflight) return inflight;
    const promise = (async () => {
      const model = await this.model(ref);
      if (!this.lands.includes(ref)) this.usedModel(ref, 'prop', new Set([ref]));
      this.send(ref, { rig: model.rig });
      this.sentRigs.add(ref);
    })();
    this.sendingRigs.set(ref, promise);
    const clear = () => {
      if (this.sendingRigs.get(ref) === promise) this.sendingRigs.delete(ref);
    };
    promise.then(clear, clear);
    return promise;
  }

  /** Explicit rig request from the page: always sends even if sent before (safe after page-side eviction). */
  sendRig(ref: AssetRef): Promise<void> {
    return this.rig(ref, true);
  }

  /** Reads a texture, looks at its texels and sends it. `map`: a model's own, `image`. */
  texture(ref: AssetRef, map?: MapRecord, image?: () => Promise<Blob>, force = false): Promise<Looked> {
    const inflight = this.sendingTextures.get(ref);
    if (inflight) return inflight;
    if (!force && this.textures.has(ref)) return this.textures.get(ref)!;
    const readBlob =
      image ??
      (() => {
        const emb = this.embedded.get(ref);
        if (!emb) return this.read(ref);
        return this.model(emb.gltf).then((m) => {
          if (!this.lands.includes(emb.gltf)) this.usedModel(emb.gltf, 'prop', new Set([emb.gltf]));
          return m.image(emb.map.image);
        });
      });
    const resolvedMap = map ?? this.embedded.get(ref)?.map;
    const promise = (async () => {
      const bitmap = await createImageBitmap(await readBlob(), { premultiplyAlpha: 'none', ...(resolvedMap ? { colorSpaceConversion: 'none' as const } : {}) });
      const pixels = pixelsOf(bitmap);
      const alphas = alphasOf(pixels.data);
      this.send(ref, { image: bitmap, alphas, ...(resolvedMap ? { map: resolvedMap } : {}) });
      return { alphas, foot: footV(pixels) };
    })();
    this.sendingTextures.set(ref, promise);
    this.textures.set(ref, promise);
    promise.then(
      () => {
        if (this.sendingTextures.get(ref) === promise) this.sendingTextures.delete(ref);
      },
      () => {
        if (this.sendingTextures.get(ref) === promise) this.sendingTextures.delete(ref);
        if (this.textures.get(ref) === promise) this.textures.delete(ref);
      },
    );
    return promise;
  }

  /** Explicit texture request from the page: always sends even if sent before (safe after page-side eviction). */
  sendTexture(ref: AssetRef): Promise<Looked> {
    return this.texture(ref, undefined, undefined, true);
  }

  /** The page evicted these textures or rigs from its caches, so future bakes must send them again. */
  forget({ textures, rigs }: { textures?: readonly AssetRef[]; rigs?: readonly AssetRef[] }): void {
    for (const ref of textures ?? []) this.textures.delete(ref);
    for (const ref of rigs ?? []) this.sentRigs.delete(ref);
  }

  /** Sends what a material shows on its way, and answers with a look at its own texture: undefined where it has no texture. */
  private async shown(m: MaterialRecord, gltf: AssetRef, model: Model, { set, own }: Sets, anim: AnimationTarget | undefined): Promise<(() => Promise<Looked>) | undefined> {
    if (m.map) {
      const { id, image } = m.map;
      this.embedded.set(id, { gltf, map: m.map });
      const sent = this.texture(id, m.map, () => model.image(image));
      sent.catch(() => {}); // The page hears of it as it asks for the texture.
      return () => sent;
    }
    const { texture, palette } = m.extras;
    if (!texture || !palette || !set) return undefined;
    const listed = await this.set(set);
    const ownListed = own ? await this.set(own) : undefined;
    const send = (name: string) => {
      const at = boundTexture(`${name}__${palette}`, name, set, listed, own, ownListed);
      const sent = at && this.texture(setTexture(at.from, at.name));
      sent?.catch(() => {});
      return sent;
    };
    const sent = send(texture);
    if (anim && Array.isArray(anim.frames)) for (const f of anim.frames as readonly { texture: string }[]) send(f.texture);
    return sent ? () => sent : undefined;
  }

  async bake(job: BakeJob): Promise<Baked> {
    const { chunk, light, view } = job;
    const parts: Part[] = [];
    const cards: { positions: Numbers; foot: Vec3 }[] = [];
    let land: Land | null = null;
    const all = await Promise.all(Object.entries(job.models).map(async ([id, { gltf }]) => [id, await this.model(gltf)] as const));
    const models = new Map(all);
    const pinned = new Set(Object.values(job.models).map((m) => m.gltf));
    const landGltf = job.models[job.land.model]!.gltf;
    this.usedModel(landGltf, 'land', pinned);
    for (const [id, { gltf }] of Object.entries(job.models)) if (id !== job.land.model && gltf !== landGltf) this.usedModel(gltf, 'prop', pinned);

    const add = async (of: 'land' | 'props', id: string, placed: Geometry[]): Promise<void> => {
      const { sets, colours } = job[of];
      const model = models.get(id)!;
      const { gltf, animations } = job.models[id]!;
      for (const [i, geometry] of placed.entries()) {
        const { material } = model.meshes[i]!;
        const { name, extras } = material;
        // First the light: it is the vertex colours of a model that brings none (a mod's).
        const lit = lightGeometry(name, extras, geometry, null, light, view, colours);
        const texture = extras.texture ?? material.map?.name ?? '';
        const anim = textureAnimation(name, texture, animations, job.animations);
        const look = await this.shown(material, gltf, model, sets, anim);
        // A card is a whole prop model; one quad of a larger model belongs to that model's shape.
        const card = job.cards && look && placed.length === 1 ? cardOf(geometry) : null;
        if (card) {
          const { foot: v } = await look!();
          if (v === null) throw new Error(`render: texture card ${name} has no opaque pixels`);
          cards.push({ positions: geometry.position!.array, foot: cardFoot(card, v) });
        }
        const seenThrough = isCard(material, look);
        seenThrough.catch(() => {}); // The build stops on it once the rest is put together.
        parts.push({
          of, model: id, material, geometry, lit, vertexColors: 'color' in geometry,
          key: materialKey(name, extras, material.map?.id, material.color.join(), sets, 'color' in geometry, anim, fadeOf(name, animations)),
          // Named after what the ROM's makers called its lights (enhanced/light-sources.ts).
          glow: job.glows ? glowKind(name, texture, extras.lights, extras.glow) : null,
          cave: job.caves ? caveLight(name, texture) : null,
          said: !!extras.glow,
          card: seenThrough,
        });
      }
    };
    const ground = models.get(job.land.model)!.meshes.map((m) => moved(m.geometry, worldOf(m)));
    const bounds = landOf(ground);
    if (bounds.maxX - bounds.minX < 2 * HALF || bounds.maxZ - bounds.minZ < 2 * HALF) land = bounds;
    const landMaterials = models.get(job.land.model)!.meshes.map((m) => m.material);
    const textures = landMaterials.map((m) => m.extras.texture);
    const closed = withCaveBacks(ground, textures);
    const whole = job.land.goesOn ? goneOn(closed, textures) : closed;
    await add('land', job.land.model, withSkirts(whole, job.land.sides, landMaterials.map((m) => m.blend)));
    for (const { model, position, rotation, scale } of job.props.placed) {
      const placement = compose(position, turned(rotation), scale);
      await add('props', model, models.get(model)!.meshes.map((m) => moved(m.geometry, multiply(placement, worldOf(m)))));
    }

    // Texture cards rest their art on the map (cards.ts), on any other static geometry of the chunk.
    const ofCards = new Set(cards.map((c) => c.positions));
    const cardFeet = job.cards ? restCards(cards, parts.map((p) => p.geometry.position!.array).filter((p) => !ofCards.has(p)), job.cards) : { rested: [], unrested: [] };

    // One mesh per material, attribute set, light mask and glow; a lit mesh keeps its parts' normals in order.
    const groups = new Map<string, Part[]>();
    for (const part of parts) {
      const { key, geometry, lit, glow, cave, said } = part;
      const attributes = Object.keys(geometry).sort().map((name) => name + geometry[name]!.itemSize);
      const group = JSON.stringify([key, attributes, lit && [lit.mask, lit.own ?? null], glow, cave, said]);
      const same = groups.get(group);
      if (same) same.push(part);
      else groups.set(group, [part]);
    }
    const tops = job.tops ? new Float32Array(CELLS * CELLS).fill(-Infinity) : null;
    const joined = new Joined();
    const still = [...groups.values()].map((same) => joined.add(same));
    const moving = await Promise.all(job.props.moving.map(async ({ model, position, rotation, scale }) => {
      const { gltf, animations } = job.models[model]!;
      const { meshes } = models.get(model)!;
      await Promise.all([this.rig(gltf), ...meshes.map(({ material: m }) => this.shown(m, gltf, models.get(model)!, job.props.sets, textureAnimation(m.name, m.extras.texture ?? m.map?.name ?? '', animations, job.animations)))]);
      const root = recompose(compose(position, turned(rotation), scale));
      return meshes.map((m) => {
        const geometry = { ...m.geometry };
        const world = worldOf(m, root);
        if (tops) raiseTops(tops, movePositions(geometry.position!.array, world), job.origin[1]);
        const lit = lightGeometry(m.material.name, m.material.extras, geometry, world, light, view, job.props.colours);
        return joined.add([{ geometry, lit }], true);
      });
    }));
    const { buffers, positions, still: laid } = joined.done();
    if (positions.length % 9) throw new Error(`render: chunk ${chunk} has a mesh that is not made of triangles`);
    if (tops) raiseTops(tops, positions, job.origin[1]);
    const cardFaces = new Uint8Array(positions.length / 9);
    let face = 0;
    for (const { geometry, card } of laid) cardFaces.fill(Number(await card!), face, (face += geometry.position!.array.length / 9));
    const overhead = indexOverhead(positions, job.origin, cardFaces);
    const materials: Baked['materials'] = [];
    const meshes = [...groups.values()].map((parts, i): BakedMesh => {
      const { key, material, model, of, vertexColors, glow, cave, said } = parts[0]!;
      let id = this.materials.get(key);
      if (id === undefined) {
        this.materials.set(key, (id = this.materials.size));
        materials.push({ id, made: { material, model, of, vertexColors } });
      }
      return { ...still[i]!, material: id, glow, cave, said };
    });
    return { buffers, materials, meshes, moving, land, cardFeet, overhead, tops };
  }

  /** Keeps the lands and props used last, and lets go of the oldest not pinned by the current bake. */
  private usedModel(ref: AssetRef, kind: 'land' | 'prop', pin: ReadonlySet<AssetRef>): void {
    const list = kind === 'land' ? this.lands : this.props;
    const limit = kind === 'land' ? KEPT_LANDS : KEPT_PROPS;
    const i = list.indexOf(ref);
    if (i >= 0) list.splice(i, 1);
    list.push(ref);
    while (list.length > limit) {
      const evict = list.findIndex((r) => !pin.has(r));
      if (evict < 0) break;
      const [dropped] = list.splice(evict, 1);
      // Keep the parsed model if the other LRU list still tracks the same glTF.
      const other = kind === 'land' ? this.props : this.lands;
      if (!other.includes(dropped!)) this.models.delete(dropped!);
    }
  }
}

type Piled = Pick<Part, 'geometry' | 'lit'> & Partial<Pick<Part, 'card'>>;
/**
 * Lays the meshes of a chunk into shared buffers: a few to hand over and to upload, not a few for each mesh. The meshes with the
 * same attributes share theirs, and all the arrays lie in one block of memory, first the positions of what never moves, as the
 * overhead index reads them.
 */
class Joined {
  private readonly kinds = new Map<string, { moves: boolean; parts: Piled[]; corners: number; slices: Slice[] }>();

  /** A mesh of these parts, which have the same attributes. */
  add(parts: readonly Piled[], moves = false): Slice {
    const { geometry, lit } = parts[0]!;
    const kind = [moves, !!lit, ...Object.keys(geometry).sort().map((name) => name + kindOf(parts.map((p) => p.geometry[name]!)))].join();
    let same = this.kinds.get(kind);
    if (!same) this.kinds.set(kind, (same = { moves, parts: [], corners: 0, slices: [] }));
    const count = parts.reduce((n, p) => n + p.geometry.position!.array.length / 3, 0);
    const slice: Slice = { buffers: -1, start: same.corners, count, sphere: [0, 0, 0, 0], lit: lit && { mask: lit.mask, ...(lit.own ? { own: lit.own } : {}) } };
    same.parts.push(...parts);
    same.corners += count;
    same.slices.push(slice);
    return slice;
  }

  /** `positions`: those of what never moves, of `still` one after another. */
  done(): { buffers: Buffers[]; positions: Float32Array; still: Piled[] } {
    const kinds = [...this.kinds.values()].sort((a, b) => Number(a.moves) - Number(b.moves));
    const arrays: { from: Attribute[]; corners: number; at: number; keep: (a: Attribute) => void }[] = [];
    const buffers = kinds.map(({ parts, corners }): Buffers => {
      const { geometry, lit } = parts[0]!;
      const made: Buffers = { attributes: {}, normals: null };
      for (const name of Object.keys(geometry)) arrays.push({ from: parts.map((p) => p.geometry[name]!), corners, at: 0, keep: (a) => void (made.attributes[name] = a) });
      if (lit) arrays.push({ from: parts.map((p) => floats(p.lit!.normals, 3)), corners, at: 0, keep: (a) => void (made.normals = a.array as Float32Array) });
      return made;
    });
    const positions = new Set(kinds.map(({ parts }) => parts[0]!.geometry.position!));
    arrays.sort((a, b) => Number(positions.has(b.from[0]!)) - Number(positions.has(a.from[0]!)));
    let size = 0;
    for (const a of arrays) {
      a.at = size;
      size += Math.ceil((a.corners * a.from[0]!.itemSize * sizeOf(a.from)) / 4) * 4;
    }
    const buffer = new ArrayBuffer(size);
    for (const { from, corners, at, keep } of arrays) keep(joinedArray(from, buffer, at, corners));
    kinds.forEach(({ slices }, i) => {
      const { array } = buffers[i]!.attributes.position!;
      for (const s of slices) {
        s.buffers = i;
        s.sphere = sphereOf(array.subarray(s.start * 3, (s.start + s.count) * 3));
      }
    });
    return { buffers, positions: new Float32Array(buffer, 0, kinds.reduce((n, k) => n + (k.moves ? 0 : k.corners * 3), 0)), still: kinds.flatMap((k) => (k.moves ? [] : k.parts)) };
  }
}

/** Whether the arrays joined keep their type: whole numbers stay so, unless a part has another kind of them. */
const alike = (from: readonly Attribute[]) => from.every((a) => a.array.constructor === from[0]!.array.constructor && a.normalized === from[0]!.normalized);
const kindOf = (from: readonly Attribute[]) => (alike(from) ? `${from[0]!.itemSize}${from[0]!.array.constructor.name}${from[0]!.normalized}` : `${from[0]!.itemSize}Float32Arrayfalse`);
const sizeOf = (from: readonly Attribute[]) => (alike(from) ? from[0]!.array.BYTES_PER_ELEMENT : 4);

function joinedArray(from: readonly Attribute[], buffer: ArrayBuffer, start: number, corners: number): Attribute {
  const { itemSize, array: first, normalized } = from[0]!;
  const same = alike(from);
  const array = new (same ? (first.constructor as new (b: ArrayBuffer, at: number, n: number) => Numbers) : Float32Array)(buffer, start, corners * itemSize);
  let at = 0;
  for (const a of from) {
    if (same) array.set(a.array, at);
    else for (let k = 0, value = meant(a); k < a.array.length; k++) array[at + k] = value(k);
    at += a.array.length;
  }
  return { array, itemSize, normalized: same && normalized };
}

/** Whether a material is seen through somewhere (`Overhead.cards`): all over (its converted material is translucent), or where its texture has nothing. */
async function isCard({ extras, blend }: MaterialRecord, look: (() => Promise<Looked>) | undefined): Promise<boolean> {
  const alpha = extras.alpha ?? 31;
  if (alpha > 0 && alpha < 31) return true;
  if (!look) return false;
  const { opaque, partial, clear } = (await look()).alphas;
  return clear || (blend && partial && !opaque);
}

/** Where a chunk's land is in its cell. A few chunks are smaller than it (Mt. Coronet's slopes). Plain black land is a cave's dark, not ground (Turnback Cave's rooms). */
export function landOf(land: readonly Geometry[]): Land {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const g of land) {
    if (black(g)) continue;
    const p = g.position!.array;
    for (let i = 0; i < p.length; i += 3) {
      minX = Math.min(minX, p[i]!);
      maxX = Math.max(maxX, p[i]!);
      minZ = Math.min(minZ, p[i + 2]!);
      maxZ = Math.max(maxZ, p[i + 2]!);
    }
  }
  const from = (v: number) => Math.max(0, Math.min(2 * HALF, v + HALF));
  return { minX: from(minX), maxX: from(maxX), minZ: from(minZ), maxZ: from(maxZ) };
}

function black({ color }: Geometry): boolean {
  if (!color) return false;
  for (let i = 0; i < color.array.length; i++) if (color.array[i] && i % color.itemSize < 3) return false;
  return true;
}
