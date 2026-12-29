import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadOnce, resolvePackPath } from '@opensinnoh/core';
import type { AssetRef, AssetSource } from '@opensinnoh/contracts';
import type { MapRecord, MaterialRecord, Rig } from './bake/gltf.ts';
import type { Decoded } from './bake/bake.ts';
import type { MapWorker } from './bake/client.ts';
import type { TexelAlphas } from './bake/texels.ts';

/** Splits `<pack>:<path>`. */
export function splitRef(ref: AssetRef): { pack: string; path: string } {
  const i = ref.indexOf(':');
  return { pack: ref.slice(0, i), path: ref.slice(i + 1) };
}

/**
 * Pixel-art texture setup: nearest filtering, no mipmaps, glTF UV convention (no flip), and no colour
 * space: the renderer works on display values like the DS (no sRGB decode or encode).
 */
export function pixelTexture(t: THREE.Texture): THREE.Texture {
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.flipY = false;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/**
 * Frees what a model's own copy holds on the GPU: its geometries, and a skinned one's bone texture. Its materials and
 * their textures are shared with other copies (Materials, AssetCache) and stay.
 */
export function disposeGeometries(root: THREE.Object3D): void {
  root.traverse((o) => {
    (o as THREE.Mesh).geometry?.dispose();
    (o as THREE.SkinnedMesh).skeleton?.dispose();
  });
}

/**
 * Frees the GPU side of everything under `root`: geometries, materials and the textures they use. For a Field
 * that is going away (a remount keeps the canvas's WebGLRenderer, so nothing else frees them); shared objects
 * disposed twice are harmless.
 */
export function disposeTree(root: THREE.Object3D): void {
  disposeGeometries(root);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.material) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const v of Object.values(m)) if ((v as THREE.Texture | null)?.isTexture) (v as THREE.Texture).dispose();
      const uniforms = (m as THREE.ShaderMaterial).uniforms;
      if (uniforms) for (const u of Object.values(uniforms)) if ((u.value as THREE.Texture | null)?.isTexture) (u.value as THREE.Texture).dispose();
      m.dispose();
    }
  });
}

/** Maps a texture as its glTF says. */
function mapped(t: THREE.Texture, { name, wrap, channel, transform }: MapRecord): void {
  t.name = name;
  [t.wrapS, t.wrapT] = [WRAPPING[wrap[0]], WRAPPING[wrap[1]]];
  t.channel = channel;
  if (!transform) return;
  t.offset.fromArray(transform.offset as number[]);
  t.repeat.fromArray(transform.scale as number[]);
  t.rotation = transform.rotation;
}

/** A parsed glTF: its scene and animation clips. */
export interface LoadedModel {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

const WRAPPING = { repeat: THREE.RepeatWrapping, clamp: THREE.ClampToEdgeWrapping, mirror: THREE.MirroredRepeatWrapping } as const;

/** What the texels of an image are, where the map's worker has looked (materials.ts looks at the others). */
export const texelAlphas = new WeakMap<object, TexelAlphas>();

/** A rig with its clips as three.js plays them, on nodes called `nodeName`. */
export interface LoadedRig {
  nodes: Rig['nodes'];
  animations: THREE.AnimationClip[];
}
const nodeName = (node: number): string => `node${node}`;

/** A model's nodes as objects under one root; its meshes, in the order of its glTF, are still empty. */
export function objectsOf({ nodes }: LoadedRig): { root: THREE.Object3D; meshes: { mesh: THREE.Mesh; src: MaterialRecord }[] } {
  const root = new THREE.Group();
  const meshes: { mesh: THREE.Mesh; src: MaterialRecord }[] = [];
  const objects: THREE.Object3D[] = [];
  for (const { parent, pose: [position, quaternion, scale], meshes: own } of nodes) {
    const made = own.map(({ material: src }) => {
      const mesh = new THREE.Mesh();
      meshes.push({ mesh, src });
      return mesh;
    });
    const object = made.length === 1 ? made[0]! : new THREE.Object3D();
    if (made.length > 1) object.add(...made);
    object.name = nodeName(objects.length);
    object.position.fromArray(position);
    object.quaternion.fromArray(quaternion);
    object.scale.fromArray(scale);
    (parent === null ? root : objects[parent]!).add(object);
    objects.push(object);
  }
  return { root, meshes };
}

/** Loads PNGs and glTF models from an AssetSource, caching by ref. */
export class AssetCache {
  private textures = new Map<AssetRef, Promise<THREE.Texture>>();
  private models = new Map<AssetRef, Promise<LoadedModel>>();
  private rigs = new Map<AssetRef, Promise<LoadedRig | null>>();
  private sets = new Map<AssetRef, Promise<ReadonlySet<string>>>();

  /** `worker`: reads the textures of a field off the page's thread; the other scenes, with a few of them, do without. */
  constructor(
    private readonly source: AssetSource,
    readonly worker?: MapWorker,
  ) {}

  /** A PNG; or a model's own image, by the id the map's worker sent it with (`MapRecord.id`). */
  texture(ref: AssetRef): Promise<THREE.Texture> {
    return loadOnce(this.textures, ref, async () => {
      const { image, alphas, map } = await (this.worker ? this.worker.texture(ref) : this.decoded(ref));
      const t = pixelTexture(new THREE.Texture(image));
      if (alphas) texelAlphas.set(image, alphas);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.name = ref;
      if (map) mapped(t, map);
      return t;
    });
  }

  private async decoded(ref: AssetRef): Promise<Partial<Decoded> & Pick<Decoded, 'image'>> {
    const blob = await this.source.get(ref);
    return { image: await createImageBitmap(blob, { premultiplyAlpha: 'none' }) };
  }

  /** glTF scene and clips; external buffers and images are read through the AssetSource as blob URLs. */
  model(ref: AssetRef): Promise<LoadedModel> {
    return loadOnce(this.models, ref, () => this.loadGltf(ref));
  }

  /** What moves a model (one built off the page's thread): its nodes and clips; null for one that takes three's own loader (`model`). */
  rig(ref: AssetRef): Promise<LoadedRig | null> {
    return loadOnce(this.rigs, ref, async () => {
      const rig = await this.worker!.rig(ref);
      return rig && { nodes: rig.nodes, animations: rig.clips.map(({ name, tracks }) => new THREE.AnimationClip(name, undefined, tracks.map(({ node, moves, times, values, steps }) => new (moves === 'quaternion' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack)(`${nodeName(node)}.${moves}`, times, values, steps ? THREE.InterpolateDiscrete : THREE.InterpolateLinear)))) };
    });
  }

  /** The `<texture>__<palette>` names a texture set lists (`<set dir>/index.json`). */
  textureSet(set: AssetRef): Promise<ReadonlySet<string>> {
    return loadOnce(this.sets, set, async () => {
      if (this.worker) return new Set(await this.worker.set(set));
      const list = JSON.parse(await (await this.source.get(`${set}/index.json`)).text()) as unknown;
      if (!Array.isArray(list) || !list.every((x) => typeof x === 'string')) throw new Error(`texture set ${set}: index.json is not a list of names`);
      return new Set(list as string[]);
    });
  }

  /** Frees every cached texture and model on the GPU (the Field that owns the cache is going away). */
  dispose(): void {
    this.worker?.close();
    for (const p of this.textures.values()) void p.then((t) => t.dispose(), () => {});
    for (const p of this.models.values()) void p.then((m) => disposeTree(m.scene), () => {});
  }

  /** Cached parsed models and textures (for memory reports). */
  sizes(): { models: number; textures: number } {
    return { models: this.models.size + this.rigs.size, textures: this.textures.size };
  }

  private async loadGltf(ref: AssetRef): Promise<LoadedModel> {
    const { pack, path } = splitRef(ref);
    const json = JSON.parse(await (await this.source.get(ref)).text()) as { buffers?: { uri?: string }[]; images?: { uri?: string }[] };
    const urls: string[] = [];
    const rewrite = async (item: { uri?: string }) => {
      if (!item.uri || item.uri.startsWith('data:')) return;
      const blob = await this.source.get(`${pack}:${resolvePackPath(path, decodeURIComponent(item.uri))}`);
      item.uri = URL.createObjectURL(blob);
      urls.push(item.uri);
    };
    await Promise.all([...(json.buffers ?? []), ...(json.images ?? [])].map(rewrite));
    try {
      const gltf = await new GLTFLoader().parseAsync(JSON.stringify(json), '');
      return { scene: gltf.scene, animations: gltf.animations };
    } finally {
      for (const u of urls) URL.revokeObjectURL(u);
    }
  }
}
