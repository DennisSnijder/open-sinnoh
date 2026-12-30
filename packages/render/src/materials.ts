import * as THREE from 'three';
import type { AssetRef, StubLog, TextureAnimation } from '@opensinnoh/contracts';
import { loadOnce, type Id } from '@opensinnoh/core';
import { pixelTexture, texelAlphas as scanned, type AssetCache } from './assets.ts';
import type { MapRecord, MaterialRecord } from './bake/gltf.ts';
import { setTexture } from './bake/set-files.ts';
import { boundTexture, fadeOf, materialKey, textureAnimation, type OpenSinnohExtras } from './bake/material-key.ts';
import { alphasOf, pixelsOf, type TexelAlphas } from './bake/texels.ts';
import { fieldOutputs } from './composite.ts';
import { translucentId } from './draw-order.ts';
import type { GlowKind } from './enhanced/light-sources.ts';
import { WATER, waterOf } from './water.ts';

/**
 * A translucent material seen from both sides. three.js draws its mesh twice, back faces first, and asks for the
 * material's program again before each: a third of a field frame's CPU time. An unlit material's program is the same for
 * both sides, so what it asks between the two draws is left out.
 */
class BothSidesMaterial extends THREE.MeshBasicMaterial {
  override set needsUpdate(value: boolean) {
    if (this.side === THREE.DoubleSide) super.needsUpdate = value;
  }
}

const SIDES = { back: THREE.FrontSide, front: THREE.BackSide, none: THREE.DoubleSide } as const;

/**
 * Depth state of a translucent polygon: ties with a coplanar opaque polygon go to the translucent one.
 * Platinum puts translucent overlays in the plane of opaque surfaces: baked prop/object shadows
 * (`h_kage`, 1 unit up) over the white ground patches (`s_snow`, 1 unit up), and the GTS floor
 * shadows (`kage`, alpha 6) in the floor's own plane, which only make sense drawn. No field material
 * sets depth-equal or decal mode. With three.js's less-or-equal test, float rounding made such pairs
 * fight pixel by pixel (the Verity Lakefront sign shadow over the patches). A constant pull forward of
 * 256 depth steps settles it (measured under SwiftShader: 4 and 32 still fought at some sizes, 64 was
 * clean); that is about 0.04 world units at the route camera, under a tenth of the smallest real gap
 * between a translucent and an opaque surface (0.5 units).
 */
export const TRANSLUCENT_DEPTH = (translucent: boolean) => (translucent ? { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -256 } : {});

/** A texture's pixels, RGBA. */
export function texels(texture: THREE.Texture): { data: ArrayLike<number>; width: number; height: number } {
  const image = texture.image as ImageBitmap | { data: ArrayLike<number>; width: number; height: number };
  return 'data' in image ? image : pixelsOf(image);
}

export function texelAlphas(texture: THREE.Texture): TexelAlphas {
  const known = scanned.get(texture.image as object);
  if (known) return known;
  const out = alphasOf(texels(texture).data);
  scanned.set(texture.image as object, out);
  return out;
}

/** The texture name a glTF material binds (extras `texture`, else its image's name), its light mask, and what a mod's model says it is to the enhanced visuals (extras `glow`). */
export function said(from: THREE.Material | MaterialRecord): { texture: string; lights: number | undefined; glow: GlowKind | undefined } {
  const { ex, map } = sourceOf(from);
  return { texture: ex.texture ?? map?.name ?? '', lights: ex.lights, glow: ex.glow };
}

/** What `convert` reads of a source material: a loaded glTF's, or one the map's worker read. */
interface Source {
  name: string;
  color: THREE.Color;
  transparent: boolean;
  side: THREE.Side;
  ex: OpenSinnohExtras;
  map: THREE.Texture | MapRecord | null;
}
function sourceOf(src: THREE.Material | MaterialRecord): Source {
  if (src instanceof THREE.Material) {
    const { map, color } = src as THREE.MeshStandardMaterial;
    return { name: src.name, color: color?.clone() ?? new THREE.Color(1, 1, 1), transparent: src.transparent, side: src.side, ex: (src.userData.lantern ?? {}) as OpenSinnohExtras, map: map ?? null };
  }
  return { name: src.name, color: new THREE.Color().setRGB(...src.color, THREE.LinearSRGBColorSpace), transparent: src.blend, side: src.doubleSided ? THREE.DoubleSide : THREE.FrontSide, ex: src.extras, map: src.map ?? null };
}

/**
 * Translucent parts: the companion of a material whose texture has both opaque and translucent texels
 * (`Materials.convert`), which draws the translucent texels while the material draws the opaque ones. Kept out of
 * userData, which clones copy through JSON.
 */
const parts = new WeakMap<THREE.Material, THREE.Material>();

/**
 * Adds, under each mesh whose material has a translucent part, a mesh drawing that part with the same geometry (as
 * a child, so it moves and hides with the mesh; `userData.translucentPart` marks it). Meshes that have one already
 * are skipped.
 */
export function withTranslucentParts(root: THREE.Object3D): void {
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || !parts.has(mesh.material)) return;
    if (!mesh.children.some((c) => c.userData.translucentPart)) meshes.push(mesh);
  });
  for (const mesh of meshes) {
    const part = new THREE.Mesh(mesh.geometry, parts.get(mesh.material as THREE.Material)!);
    part.name = `${mesh.name}:translucent`;
    part.userData.translucentPart = true;
    if (part.material.userData.first) part.renderOrder = -1;
    mesh.add(part);
  }
}

interface Animated {
  material: THREE.MeshBasicMaterial;
  anim: Exclude<TextureAnimation, { kind: 'alpha' }>;
  /** Pattern frames: what each draws (its texture, or the blend of `patternBlend`) and for how long. */
  frames?: { shown: THREE.Texture | null; ticks: number }[];
}

/** A material whose polygon alpha a map feature poses, or a field effect plays (effects.ts): drawn opaque at 31, by its translucent part below, not at all at 0. */
interface Fading {
  opaque: THREE.MeshBasicMaterial;
  part: THREE.MeshBasicMaterial;
  /** Its texture has translucent texels, which the part draws at 31 too. */
  partial: boolean;
  /** Its polygon alpha until it is posed: 31, or 0 (not drawn). */
  rest: number;
  anim: Extract<TextureAnimation, { kind: 'alpha' }>;
}

/** Shows a faded material (`Fading`) at the polygon alpha `alpha`, 0-31. */
export function showAlpha(opaque: THREE.Material, part: THREE.Material, partial: boolean, alpha: number): void {
  opaque.visible = alpha === 31;
  part.visible = alpha > 0 && (alpha < 31 || partial);
  part.opacity = alpha / 31;
}

/** Moves and turns a texture to a frame of its animation. */
export function moveTexture(map: THREE.Texture, anim: Extract<TextureAnimation, { kind: 'scroll' }>, frame: number): void {
  const at = (v: number[] | number) => (typeof v === 'number' ? v : v[frame]!);
  map.offset.set(at(anim.translateS), at(anim.translateT));
  if (!anim.rotation) return;
  map.center.set(0.5, 0.5);
  map.rotation = THREE.MathUtils.degToRad(anim.rotation[frame]!);
}

/** Index of the pattern frame shown at a tick (frames loop). */
export function patternAt(frames: readonly { ticks: number }[], tick: number): number {
  const total = frames.reduce((n, f) => n + f.ticks, 0);
  let t = tick % total;
  return frames.findIndex((f) => (t -= f.ticks) < 0);
}

/**
 * The frame a pattern frame is blended with, half and half, or null. A frame shown for a single
 * 30 Hz tick is blended with the frame before it: the DS LCD does not resolve one-frame alternations
 * (the bedroom TV's screen swaps two shades every frame, BTP0 `tv01`), and drawn sharp on a fast
 * display they read as a hard flicker. Longer frames draw as they are.
 */
export function patternBlend(frames: readonly { ticks: number }[], frame: number): number | null {
  return frames.length > 1 && frames[frame]!.ticks === 1 ? (frame + frames.length - 1) % frames.length : null;
}

/** Half-and-half mix of two same-size pattern frames (a texel opaque in only one of them keeps that one). */
function blendTextures(a: THREE.Texture, b: THREE.Texture): THREE.Texture {
  const ia = a.image as ImageBitmap;
  const ib = b.image as ImageBitmap;
  if (ia.width !== ib.width || ia.height !== ib.height) throw new Error(`pattern frames ${a.name} and ${b.name} differ in size`);
  const pa = pixelsOf(ia).data;
  const pb = pixelsOf(ib).data;
  const out = new Uint8Array(pa.length);
  for (let i = 0; i < pa.length; i += 4) {
    const oa = pa[i + 3]! >= 128;
    const ob = pb[i + 3]! >= 128;
    for (let c = 0; c < 4; c++) out[i + c] = oa && ob ? Math.round((pa[i + c]! + pb[i + c]!) / 2) : oa ? pa[i + c]! : pb[i + c]!;
  }
  const t = pixelTexture(new THREE.DataTexture(out, ia.width, ia.height));
  t.wrapS = a.wrapS;
  t.wrapT = a.wrapT;
  t.name = `${a.name}+${b.name}`;
  return t;
}

/**
 * Converts glTF materials to plain three.js materials with the DS state (alpha, cull, vertex colours) and binds textures by name from an area texture set. Materials are shared by key.
 */
export class Materials {
  private cache = new Map<string, Promise<THREE.Material>>();
  private animated: Animated[] = [];
  private fading: Fading[] = [];
  /** Counts what `animate` changed. */
  changes = 0;
  /** Textures made here (an animated material's own copy, blended pattern frames); the others are the AssetCache's. */
  private readonly made: THREE.Texture[] = [];

  /**
   * `textureAnimations`: those that apply to every model by texture name (Platinum map frame swaps).
   * A model's own animations (`Model.animations`) are passed to `convert` and apply only to it.
   */
  constructor(
    private readonly assets: AssetCache,
    readonly textureAnimations: readonly TextureAnimation[],
    private readonly log: StubLog,
  ) {}

  /**
   * A texture bound by name from a set, or null when the set does not list it (`index.json`): the DS
   * binds the names its texture set holds and leaves the others unbound, so those polygons draw
   * untextured (logged once; `boundTexture`). A listed texture that fails to load is an error.
   *
   * `own`: the set of the area of the chunk's own zone, for a chunk of another area than the loaded one
   * (the matrix cell's zone). A name the loaded set does not list binds from it: the DS binds the loaded
   * area's set to every chunk, but shows only the chunks next to the player; a wider view also shows
   * chunks of the neighbouring area that the DS only ever draws from that area (Cycling Road's deck
   * seen from Eterna City). Names the loaded set lists keep its texture, as on the DS.
   */
  private async setTexture(set: AssetRef | undefined, texture: string, palette: string | undefined, material: string, own?: AssetRef): Promise<THREE.Texture | null> {
    if (!palette) throw new Error(`material ${material} binds texture "${texture}" by name without a palette`);
    if (!set) {
      this.log.stub('render:unbound-texture', `${texture}/${palette}: the area has no texture set (drawn untextured)`);
      return null;
    }
    const name = `${texture}__${palette}`;
    const at = boundTexture(name, texture, set, await this.assets.textureSet(set), own, own && (await this.assets.textureSet(own)));
    if (!at || at.other) this.log.stub('render:unbound-texture', `${set} does not list ${name} (drawn ${at ? `as ${at.name}` : 'untextured'})`);
    return at && this.assets.texture(setTexture(at.from, at.name));
  }

  /** The textures of a pattern's frames for a material binding them by name (null = unbound in the set). */
  patternTextures(from: THREE.Material | MaterialRecord, set: AssetRef | undefined, anim: Extract<TextureAnimation, { kind: 'frames' }>): Promise<(THREE.Texture | null)[]> {
    const { ex, name } = sourceOf(from);
    return Promise.all(anim.frames.map((f) => this.setTexture(set, f.texture, ex.palette, name)));
  }

  /** `whole`: of a character or a sign, which the cutaway never opens (cutaway.ts). */
  convert(from: THREE.Material | MaterialRecord, set: AssetRef | undefined, vertexColors: boolean, modelAnimations: readonly TextureAnimation[] = [], own?: AssetRef, whole = false): Promise<THREE.Material> {
    if (own === set) own = undefined;
    const src = sourceOf(from);
    const { map, name, ex } = src;
    const anim = textureAnimation(name, ex.texture ?? map?.name ?? '', modelAnimations, this.textureAnimations);
    const fade = fadeOf(name, modelAnimations);
    const key = materialKey(name, ex, map ? ('id' in map && typeof map.id === 'string' ? map.id : (map as THREE.Texture).uuid) : undefined, src.color.getHexString(), { set, own }, vertexColors, anim, fade);
    return loadOnce(this.cache, whole ? `whole|${key}` : key, () => this.build(src, set, anim, fade, own, !whole));
  }

  private async build(
    { name, color, transparent, side, ex, map: glMap }: Source,
    set: AssetRef | undefined,
    anim: Animated['anim'] | undefined,
    fade: Fading['anim'] | undefined,
    own: AssetRef | undefined,
    cutaway: boolean,
  ): Promise<THREE.Material> {
    let map = glMap ? (glMap instanceof THREE.Texture ? pixelTexture(glMap) : await this.assets.texture(glMap.id)) : ex.texture ? await this.setTexture(set, ex.texture, ex.palette, name, own) : null;
    if (map && anim) this.made.push((map = map.clone()));
    const alpha = ex.alpha ?? 31;
    const opacity = alpha === 0 ? 1 : alpha / 31; // DS alpha 0 = wireframe; drawn opaque for now
    // A frame the set lacks is unbound like the base texture: that frame draws untextured.
    const frameTextures = anim?.kind === 'frames' && map ? await Promise.all(anim.frames.map((f) => this.setTexture(set, f.texture, ex.palette, name, own))) : [];
    // Per-texel alpha (glTF BLEND at polygon alpha 31: a3i5/a5i3): the DS sorts the polygon as translucent, but draws
    // its alpha-31 pixels as opaque ones (depth, polygon ID and fog flag), its alpha-0 pixels not at all.
    let texels: TexelAlphas | null = null;
    if (transparent && alpha === 31 && map) {
      texels = { opaque: false, partial: false, clear: false };
      for (const t of [map, ...frameTextures]) {
        if (!t) continue;
        const k = texelAlphas(t);
        texels.opaque ||= k.opaque;
        texels.partial ||= k.partial;
      }
    }
    const base = {
      map,
      color,
      side: ex.cull ? SIDES[ex.cull] : side,
      opacity,
    };
    const polygonId = ex.polygonId ?? 0;
    const fog = ex.fog ?? false;
    const water = waterOf(name);
    const marks = water === WATER.none ? {} : { water };
    // Lit materials are lit per vertex when the chunk is built (lighting.ts), so every material is unlit here.
    const opaque = (texelsOnly: boolean) =>
      fieldOutputs(new THREE.MeshBasicMaterial({ ...base, transparent: false, depthWrite: true, alphaTest: 0.5 }), { polygonId, fog, cutaway, ...marks, ...(texelsOnly ? { texels: 'opaque' as const } : {}) });
    // Translucent pixels keep the depth under them unless the material sets depth update.
    const translucent = () =>
      translucentId(
        fieldOutputs(new (base.side === THREE.DoubleSide ? BothSidesMaterial : THREE.MeshBasicMaterial)({ ...base, transparent: true, depthWrite: ex.depthUpdate ?? false, ...TRANSLUCENT_DEPTH(true) }), { polygonId, fog, texels: 'blend', cutaway }),
        polygonId,
      );
    let material: THREE.MeshBasicMaterial;
    let part: THREE.MeshBasicMaterial | null = null;
    if (fade) {
      if (alpha !== 0 && alpha !== 31) throw new Error(`render: material ${name} is translucent before ${fade.id} fades it`);
      const partial = texels?.partial ?? false;
      material = opaque(partial);
      part = translucent();
      material.visible = alpha === 31;
      part.visible = alpha === 31 && partial;
      // The DS draws translucent polygons by their lowest edge on the screen: a fall comes before the pool under it, whose
      // polygon ID it shares (`translucentId` draws only the first of them).
      part.userData.first = true;
      part.userData.partial = partial;
      parts.set(material, part);
      this.fading.push({ opaque: material, part, partial, rest: alpha, anim: fade });
    } else if (opacity < 1 || (texels?.partial && !texels.opaque)) material = translucent();
    else if (texels?.partial) {
      material = opaque(true);
      part = translucent();
      parts.set(material, part);
    } else material = opaque(false);
    material.name = name;
    if (part) part.name = `${name}:translucent`;
    if (anim && map) {
      const frames =
        anim.kind === 'frames'
          ? anim.frames.map((f, k) => {
              const texture = frameTextures[k]!;
              const blend = patternBlend(anim.frames, k);
              const before = blend === null ? null : frameTextures[blend]!;
              const blended = texture && before ? blendTextures(before, texture) : null;
              if (blended) this.made.push(blended);
              return { shown: blended ?? texture, ticks: f.ticks };
            })
          : undefined;
      for (const m of part ? [material, part] : [material]) this.animated.push(frames ? { material: m, anim, frames } : { material: m, anim });
    }
    return material;
  }

  /**
   * Applies texture animations for a simulation tick; `held` ones (a test switch) stay at tick 0, `posed` ones
   * (a map feature's: `FeaturesView.propPoses`) show the frame at their own tick, `stopped` ones stand.
   */
  animate(simTick: number, held: readonly string[] = [], posed: ReadonlyMap<Id, number> = new Map(), stopped: ReadonlySet<Id> = new Set()): void {
    for (const { opaque, part, partial, rest, anim } of this.fading) {
      const tick = posed.get(anim.id);
      const alpha = tick === undefined ? rest : anim.alpha[tick]!;
      if (part.opacity !== alpha / 31) this.changes++;
      showAlpha(opaque, part, partial, alpha);
    }
    for (const { material, anim, frames } of this.animated) {
      const tick = posed.get(anim.id) ?? (held.includes(anim.id) ? 0 : simTick);
      if (anim.kind === 'scroll') {
        if (!material.map) continue;
        const { offset: { x, y }, rotation } = material.map;
        if (stopped.has(anim.id) && anim.stopped) material.map.offset.set(...anim.stopped);
        else moveTexture(material.map, anim, tick % anim.frames);
        if (material.map.offset.x !== x || material.map.offset.y !== y || material.map.rotation !== rotation) this.changes++;
      } else if (frames) {
        const { shown } = frames[patternAt(frames, tick)]!;
        if (material.map !== shown) {
          // Another program only where a frame has no texture.
          if (!material.map !== !shown) material.needsUpdate = true;
          material.map = shown;
          this.changes++;
        }
      }
    }
  }

  /**
   * Frees the textures made here. The materials are left to the garbage collector: disposing them would drop their
   * compiled programs, which the next Field on the canvas draws with (renderer.ts `rendererFor`).
   */
  dispose(): void {
    for (const t of this.made) t.dispose();
  }
}
