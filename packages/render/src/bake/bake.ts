import type { AssetRef } from '@opensinnoh/contracts';
import { loadOnce, resolvePackPath } from '@opensinnoh/core';
import { cardFoot, cardOf, restCards } from '../cards.ts';
import { caveLight, glowKind, type CaveLight, type GlowKind } from '../enhanced/light-sources.ts';
import type { LightTemplate } from '../lighting.ts';
import { withSkirts, type Side } from '../skirts.ts';
import { compose, meant, moved, multiply, recompose, sphereOf, turned, type Attribute, type Geometry, type Numbers, type Sphere, type Vec3 } from './geometry.ts';
import { readGltf, worldOf, type MapRecord, type MaterialRecord, type Model, type Rig } from './gltf.ts';
import { boundTexture, fadeOf, materialKey, textureAnimation, type AnimationTarget, type Sets } from './material-key.ts';
import { indexOverhead, type Overhead } from './overhead.ts';
import { setList, setTexture } from './set-files.ts';
import { alphasOf, footV, pixelsOf, type TexelAlphas } from './texels.ts';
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
  land: { model: string; sets: Sets; colours: MaterialSource; sides: readonly Side[] };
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
}

/** One mesh of a built chunk: all of it that is drawn with one material, in the chunk's coordinates. */
export interface BakedMesh {
  material: MaterialRecord;
  /** The model it comes from (its texture animations), or the first of them, and what binds its textures. */
  model: string;
  of: 'land' | 'props';
  geometry: Geometry;
  sphere: Sphere;
  lit: Lit | null;
  glow: GlowKind | null;
  cave: CaveLight | null;
  said: boolean;
}
/** The geometry of a moving prop's mesh, in its own space, lit where it stands at rest. */
export type MovingMesh = Pick<BakedMesh, 'geometry' | 'sphere' | 'lit'>;
/** Where the land is, from its cell's corner. */
export interface Land {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
export interface Baked {
  meshes: BakedMesh[];
  /** The meshes of each moving prop, in the order of its model. */
  moving: MovingMesh[][];
  /** The land, where it is smaller than its cell. */
  land: Land | null;
  /** Where the feet of the texture cards rest, and those that found no ground. */
  cardFeet: { rested: Vec3[]; unrested: Vec3[] };
  overhead: Overhead;
}

/** What the page draws with, sent as soon as it is here: an image with what its texels are (`map`: how a model's own is mapped), the names a texture set lists, or what moves a model. */
export type Piece = { image: ImageBitmap; alphas: TexelAlphas; map?: MapRecord } | { names: string[] } | { rig: Rig | null };

/** Half a chunk, world units. */
const HALF = 256;
/**
 * Models whose geometry is copied out at each use (land chunks) stay parsed for this many of the latest: a map visited
 * again (out of a house, back into the town) builds without reading them from storage again, which took 60–400 ms each.
 */
const KEPT_LANDS = 32;

interface Part {
  of: 'land' | 'props';
  model: string;
  material: MaterialRecord;
  key: string;
  geometry: Geometry;
  lit: Lit | null;
  glow: GlowKind | null;
  cave: CaveLight | null;
  said: boolean;
}

/** Builds the chunks of one field, from its files (`read`); hands their textures to the page as they come (`send`). */
export class Baker {
  private readonly models = new Map<AssetRef, Promise<Model>>();
  /** The lands among them, least recently used first. */
  private lands: AssetRef[] = [];
  private readonly rigs = new Map<AssetRef, Promise<void>>();
  private readonly sets = new Map<AssetRef, Promise<ReadonlySet<string>>>();
  /** By the ref it is sent as: the V of its lowest opaque row. */
  private readonly textures = new Map<AssetRef, Promise<number | null>>();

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

  /** Sends what moves a model. */
  rig(ref: AssetRef): Promise<void> {
    return loadOnce(this.rigs, ref, async () => this.send(ref, { rig: (await this.model(ref)).rig }));
  }

  /** Reads a texture, looks at its texels and sends it. `map`: a model's own, `image`. */
  texture(ref: AssetRef, map?: MapRecord, image: () => Promise<Blob> = () => this.read(ref)): Promise<number | null> {
    return loadOnce(this.textures, ref, async () => {
      const bitmap = await createImageBitmap(await image(), { premultiplyAlpha: 'none', ...(map ? { colorSpaceConversion: 'none' as const } : {}) });
      const pixels = pixelsOf(bitmap);
      this.send(ref, { image: bitmap, alphas: alphasOf(pixels.data), ...(map ? { map } : {}) });
      return footV(pixels);
    });
  }

  /** Sends what a material shows on its way, and answers with its own texture's lowest opaque row: undefined where it has no texture. */
  private async shown(m: MaterialRecord, model: Model, { set, own }: Sets, anim: AnimationTarget | undefined): Promise<(() => Promise<number | null>) | undefined> {
    if (m.map) {
      const { id, image } = m.map;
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
    this.usedLand(job.models[job.land.model]!.gltf);

    const add = async (of: 'land' | 'props', id: string, placed: Geometry[]): Promise<void> => {
      const { sets, colours } = job[of];
      const model = models.get(id)!;
      for (const [i, geometry] of placed.entries()) {
        const { material } = model.meshes[i]!;
        const { name, extras } = material;
        // First the light: it is the vertex colours of a model that brings none (a mod's).
        const lit = lightGeometry(name, extras, geometry, null, light, view, colours);
        const texture = extras.texture ?? material.map?.name ?? '';
        const { animations } = job.models[id]!;
        const anim = textureAnimation(name, texture, animations, job.animations);
        const foot = await this.shown(material, model, sets, anim);
        // A card is a whole prop model; one quad of a larger model belongs to that model's shape.
        const card = job.cards && foot && placed.length === 1 ? cardOf(geometry) : null;
        if (card) {
          const v = await foot!();
          if (v === null) throw new Error(`render: texture card ${name} has no opaque pixels`);
          cards.push({ positions: geometry.position!.array, foot: cardFoot(card, v) });
        }
        parts.push({
          of, model: id, material, geometry, lit,
          key: materialKey(name, extras, material.map?.id, material.color.join(), sets, 'color' in geometry, anim, fadeOf(name, animations)),
          // Named after what the ROM's makers called its lights (enhanced/light-sources.ts).
          glow: job.glows ? glowKind(name, texture, extras.lights, extras.glow) : null,
          cave: job.caves ? caveLight(name, texture) : null,
          said: !!extras.glow,
        });
      }
    };
    const ground = models.get(job.land.model)!.meshes.map((m) => moved(m.geometry, worldOf(m)));
    const bounds = landOf(ground);
    if (bounds.maxX - bounds.minX < 2 * HALF || bounds.maxZ - bounds.minZ < 2 * HALF) land = bounds;
    await add('land', job.land.model, withSkirts(ground, job.land.sides, models.get(job.land.model)!.meshes.map((m) => m.material.blend)));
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
    const { meshes, positions } = merged([...groups.values()], chunk);
    const moving = await Promise.all(job.props.moving.map(async ({ model, position, rotation, scale }) => {
      const { gltf, animations } = job.models[model]!;
      const { meshes } = models.get(model)!;
      await Promise.all([this.rig(gltf), ...meshes.map(({ material: m }) => this.shown(m, models.get(model)!, job.props.sets, textureAnimation(m.name, m.extras.texture ?? m.map?.name ?? '', animations, job.animations)))]);
      const root = recompose(compose(position, turned(rotation), scale));
      return meshes.map((m): MovingMesh => {
        const geometry = Object.fromEntries(Object.entries(m.geometry).map(([name, a]) => [name, { ...a, array: a.array.slice() }]));
        const lit = lightGeometry(m.material.name, m.material.extras, geometry, worldOf(m, root), light, view, job.props.colours);
        return { geometry, sphere: sphereOf(geometry.position!.array), lit };
      });
    }));
    return { meshes, moving, land, cardFeet, overhead: indexOverhead(positions, job.origin) };
  }

  /** Keeps the lands used last, and lets go of the oldest. */
  private usedLand(ref: AssetRef): void {
    this.lands = [...this.lands.filter((r) => r !== ref), ref];
    if (this.lands.length > KEPT_LANDS) this.models.delete(this.lands.shift()!);
  }
}

/** Joins the parts of each mesh. All their arrays lie in one buffer, the positions first and one after another, as the overhead index reads them. */
function merged(groups: readonly Part[][], chunk: string): { meshes: BakedMesh[]; positions: Float32Array } {
  const arrays: { from: readonly Attribute[]; keep: (a: Attribute) => void }[] = [];
  const meshes = groups.map((parts): BakedMesh => {
    const { material, model, of, glow, cave, said } = parts[0]!;
    const geometry: Geometry = {};
    let lit = parts[0]!.lit;
    if (lit) {
      const kept = (lit = { ...lit });
      arrays.push({ from: parts.map((p) => ({ array: p.lit!.normals, itemSize: 3, normalized: false })), keep: (a) => (kept.normals = a.array as Float32Array) });
    }
    for (const name of Object.keys(parts[0]!.geometry)) {
      const from = parts.map((p) => p.geometry[name]!);
      const entry = { from, keep: (a: Attribute) => void (geometry[name] = a) };
      if (name !== 'position') arrays.push(entry);
    }
    return { material, model, of, geometry, sphere: [0, 0, 0, 0], lit, glow, cave, said };
  });
  arrays.unshift(...groups.map((parts, i) => ({ from: parts.map((p) => p.geometry.position!), keep: (a: Attribute) => void (meshes[i]!.geometry.position = a) })));

  // Whole numbers stay so, unless a part has another kind of them.
  const kinds = arrays.map(({ from }) => (from.every((a) => a.array.constructor === from[0]!.array.constructor && a.normalized === from[0]!.normalized) ? (from[0]!.array.constructor as new (b: ArrayBuffer, at: number, n: number) => Numbers) : Float32Array));
  const lengths = arrays.map(({ from }) => from.reduce((n, a) => n + a.array.length, 0));
  const starts: number[] = [];
  const size = arrays.reduce((at, { from }, i) => (starts.push(at), at + Math.ceil((lengths[i]! * (kinds[i] === Float32Array ? 4 : from[0]!.array.BYTES_PER_ELEMENT)) / 4) * 4), 0);
  const buffer = new ArrayBuffer(size);
  arrays.forEach(({ from, keep }, i) => {
    const array = new kinds[i]!(buffer, starts[i]!, lengths[i]!);
    const same = array.constructor === from[0]!.array.constructor && from.every((a) => a.array.constructor === array.constructor);
    let at = 0;
    for (const a of from) {
      if (same) array.set(a.array, at);
      else for (let k = 0, value = meant(a); k < a.array.length; k++) array[at + k] = value(k);
      at += a.array.length;
    }
    keep({ array, itemSize: from[0]!.itemSize, normalized: same && from[0]!.normalized });
  });
  for (const mesh of meshes) mesh.sphere = sphereOf(mesh.geometry.position!.array);
  const corners = lengths.slice(0, groups.length).reduce((n, l) => n + l, 0);
  if (corners % 9) throw new Error(`render: chunk ${chunk} has a mesh that is not made of triangles`);
  return { meshes, positions: new Float32Array(buffer, 0, corners) };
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
