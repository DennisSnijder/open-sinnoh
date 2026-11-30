/**
 * The title screen's 3D: the model (Giratina on the ROM; HeartGold's Ho-Oh, with its sparkles as effects drawn in
 * the model's frame and depth, and its camera's flight) and, behind it with its own camera, the
 * background scene (the intro's portal). Each is a glTF with its loop clip and texture scrolls, lit per
 * vertex with the DS formula (emission + Σ light × (diffuse · max(0, −L·N) + ambient), clamped) from
 * its record's lights. One full-frame canvas, drawn at DS-pixel size and upscaled crisply.
 */
import * as THREE from 'three';
import type { AssetSource, TitleModel } from '@opensinnoh/contracts';
import { AssetCache } from '@opensinnoh/render';

interface OpenSinnohExtras {
  alpha?: number;
  cull?: 'back' | 'front' | 'none';
  lit?: boolean;
  lights?: number;
  diffuse?: [number, number, number];
  ambient?: [number, number, number];
  emission?: [number, number, number];
}

const VERTEX = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
uniform vec3 lightDir[4];
uniform vec3 lightColor[4];
uniform float lightMask[4];
uniform vec3 diffuse;
uniform vec3 ambient;
uniform vec3 emission;
uniform float lit;
uniform vec2 uvOffset;
varying vec3 vColor;
varying vec2 vUv;
void main() {
  #include <skinbase_vertex>
  #include <beginnormal_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vec3 n = normalize(transformedNormal);
  vec3 c = emission;
  for (int i = 0; i < 4; i++) {
    vec3 l = normalize((viewMatrix * vec4(lightDir[i], 0.0)).xyz);
    c += lightMask[i] * lightColor[i] * (diffuse * max(0.0, -dot(l, n)) + ambient);
  }
  vColor = lit > 0.5 ? min(c, vec3(1.0)) : vec3(1.0);
  vUv = uv + uvOffset;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform float hasMap;
uniform vec3 color;
uniform float opacity;
uniform float alphaTest;
uniform float shade;
varying vec3 vColor;
varying vec2 vUv;
void main() {
  vec4 t = hasMap > 0.5 ? texture2D(map, vUv) : vec4(1.0);
  if (t.a < alphaTest) discard;
  gl_FragColor = vec4(t.rgb * color * vColor * shade, t.a * opacity);
}`;

const SIDES = { back: THREE.FrontSide, front: THREE.BackSide, none: THREE.DoubleSide } as const;

type Scroll = NonNullable<TitleModel['scroll']>[number];
type Pattern = NonNullable<TitleModel['patterns']>[number];

/**
 * Replaces every mesh material of a converted DS model (or a flat-coloured fixture model) with the DS
 * vertex-lighting shader: texture × base colour × (emission + Σ light × (diffuse · max(0, −L·N) + ambient)),
 * from the material's `extras.lantern`. `lights` are shared vectors.
 */
export function dsMaterials(
  root: THREE.Object3D,
  lights: { dir: THREE.Vector3[]; color: THREE.Vector3[] },
  shade: number,
  onMaterial: (material: THREE.ShaderMaterial, src: THREE.MeshStandardMaterial) => void = () => {},
): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = mesh.material as THREE.MeshStandardMaterial;
    const ex = (src.userData.lantern ?? {}) as OpenSinnohExtras;
    const map = src.map;
    if (map) {
      map.magFilter = THREE.NearestFilter;
      map.minFilter = THREE.NearestFilter;
      map.generateMipmaps = false;
      map.colorSpace = THREE.NoColorSpace;
      map.needsUpdate = true;
    }
    const mask = ex.lights ?? 0;
    const alpha = (ex.alpha ?? 31) / 31;
    const blended = src.transparent || alpha < 1;
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        map: { value: map },
        hasMap: { value: map ? 1 : 0 },
        // glTF base colour (the fixture's flat-coloured model; white on converted DS models).
        color: { value: src.color ? new THREE.Vector3(src.color.r, src.color.g, src.color.b) : new THREE.Vector3(1, 1, 1) },
        opacity: { value: alpha },
        shade: { value: shade },
        alphaTest: { value: src.alphaTest || (blended ? 0.01 : map ? 0.5 : 0) },
        lightDir: { value: lights.dir },
        lightColor: { value: lights.color },
        lightMask: { value: [0, 1, 2, 3].map((i) => (mask >> i) & 1) },
        diffuse: { value: new THREE.Vector3(...(ex.diffuse ?? [1, 1, 1])) },
        ambient: { value: new THREE.Vector3(...(ex.ambient ?? [0, 0, 0])) },
        emission: { value: new THREE.Vector3(...(ex.emission ?? [0, 0, 0])) },
        lit: { value: ex.lit ? 1 : 0 },
        uvOffset: { value: new THREE.Vector2() },
      },
      side: ex.cull ? SIDES[ex.cull] : src.side,
      transparent: blended,
      depthWrite: !blended,
    });
    material.name = src.name;
    onMaterial(material, src);
    mesh.material = material;
    mesh.frustumCulled = false;
  });
}

/** One model with its camera, clip, scrolls and lights. */
class Pass {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly root = new THREE.Group();
  private readonly mixer: THREE.AnimationMixer;
  private readonly materials: { material: THREE.ShaderMaterial; scroll?: Scroll; pattern?: Pattern }[] = [];
  private readonly duration: number;
  private readonly hfov4x3: number;
  /** The camera's positions over one loop of its flight (`record.path`), a frame each. */
  private readonly flight: [number, number, number][] | null;

  /** `shade` darkens the whole pass (the background sits back behind the model). */
  constructor(
    private readonly record: TitleModel,
    loaded: { scene: THREE.Group; animations: THREE.AnimationClip[] },
    shade: number,
    /** The patterns' images, loaded. */
    private readonly textures: Map<string, THREE.Texture>,
  ) {
    const cam = record.camera;
    this.camera = new THREE.PerspectiveCamera(cam.fovY, 4 / 3, cam.near, cam.far);
    this.camera.position.set(...cam.position);
    this.camera.lookAt(...cam.target);
    this.hfov4x3 = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fovY / 2)) * (4 / 3));
    const lights = record.lights.slice(0, 4);
    const lightColor = [0, 1, 2, 3].map((i) => new THREE.Vector3(...(lights[i]?.color ?? [0, 0, 0])));
    const lightDir = [0, 1, 2, 3].map((i) => new THREE.Vector3(...(lights[i]?.direction ?? [0, 0, -1])));
    this.root.add(loaded.scene);
    this.scene.add(this.root);
    dsMaterials(loaded.scene, { dir: lightDir, color: lightColor }, shade, (material, src) => {
      const scroll = record.scroll?.find((sc) => sc.material === src.name);
      const pattern = record.patterns?.find((pt) => pt.material === src.name);
      this.materials.push({ material, ...(scroll ? { scroll } : {}), ...(pattern ? { pattern } : {}) });
    });
    this.mixer = new THREE.AnimationMixer(loaded.scene);
    const clip = record.clip ? loaded.animations.find((a) => a.name === record.clip) : undefined;
    if (record.clip && !clip) throw new Error(`title model: no clip ${record.clip}`);
    this.duration = clip?.duration ?? 0;
    if (clip) this.mixer.clipAction(clip).play();
    this.flight = record.path ? flight(cam.position, record.path) : null;
  }

  /** The frame's size (DS px), how far to raise the picture (share of the height) and how far to pull back (FOV factor). */
  frame(width: number, height: number, lift: number, zoom: number): void {
    const aspect = width / height;
    this.camera.aspect = aspect;
    // Keep at least the DS's 4:3 horizontal view on narrow screens (the wings stay in frame).
    const vfovForH = 2 * Math.atan(Math.tan(this.hfov4x3 / 2) / aspect);
    this.camera.fov = Math.max(this.record.camera.fovY, THREE.MathUtils.radToDeg(vfovForH)) * zoom;
    if (lift) this.camera.setViewOffset(width, height, 0, Math.round(lift * height), width, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  /** Draws only the lit meshes (a creature's body, not the unlit sky and clouds around it), or all again. */
  litOnly(on: boolean): void {
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.visible = !on || (mesh.material as THREE.ShaderMaterial).uniforms.lit!.value === 1;
    });
  }

  /** Clip and scrolls at DS frame `frame`, hover `y`. */
  pose(frame: number, y: number): void {
    if (this.duration) this.mixer.setTime((frame / 30) % this.duration);
    for (const { material, pattern } of this.materials) {
      if (!pattern) continue;
      const t = frame % pattern.frames;
      material.uniforms.map!.value = this.textures.get(pattern.keys.filter((k) => k.frame <= t).at(-1)!.image)!;
      material.uniforms.hasMap!.value = 1;
    }
    for (const { material, scroll } of this.materials) {
      if (!scroll) continue;
      const i = frame % scroll.frames;
      const at = (v: number[] | number) => (typeof v === 'number' ? v : v[i]!);
      (material.uniforms.uvOffset!.value as THREE.Vector2).set(at(scroll.translateS), at(scroll.translateT));
    }
    this.root.position.y = this.record.still ? 0 : y;
    if (this.flight) {
      this.camera.position.set(...this.flight[frame % this.flight.length]!);
      this.camera.lookAt(...this.record.camera.target);
    }
  }
}

/**
 * The camera's positions over one loop of its flight (TitleScreenAnim_GetCameraNextPosition): each frame the leg's timer
 * counts; past `hold` the camera moves `speed` on every axis more than a unit from the leg's end; within a unit on all
 * three, the next leg starts (its timer at 0). The loop ends where it began: leg 0, timer 0, the start position.
 */
export function flight(start: [number, number, number], path: NonNullable<TitleModel['path']>): [number, number, number][] {
  const out: [number, number, number][] = [];
  let p: [number, number, number] = [...start];
  let leg = 0;
  let timer = 0;
  for (let f = 0; f < 100_000; f++) {
    out.push([...p]);
    const { hold, to } = path.legs[leg]!;
    if (++timer > hold) {
      const d = to.map((v, i) => v - p[i]!);
      p = p.map((v, i) => (d[i]! > 1 ? v + path.speed : d[i]! < -1 ? v - path.speed : v)) as [number, number, number];
      if (d.every((v) => Math.abs(v) <= 1)) [timer, leg] = [0, (leg + 1) % path.legs.length];
    }
    if (leg === 0 && timer === 0 && p.every((v, i) => v === start[i])) return out;
  }
  throw new Error('title: the camera flight does not come back to its start');
}

export interface TitleScene3dParts {
  model?: { record: TitleModel; gltf: string };
  background?: { record: TitleModel; gltf: string };
  effects?: { record: TitleModel; gltf: string }[];
}

export class TitleScene3d {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;

  private constructor(
    private readonly model: Pass | null,
    private readonly background: Pass | null,
    private readonly effects: Pass[],
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'title-3d';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: true, preserveDrawingBuffer: true });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.autoClear = false;
  }

  static async load(parts: TitleScene3dParts, assets: AssetSource): Promise<TitleScene3d> {
    const cache = new AssetCache(assets);
    const load = async (p: TitleScene3dParts['model'], shade: number) => {
      if (!p) return null;
      const textures = new Map<string, THREE.Texture>();
      await Promise.all((p.record.patterns ?? []).flatMap((pt) => pt.keys.map(async (k) => {
        const t = await cache.texture(k.image);
        t.magFilter = t.minFilter = THREE.NearestFilter;
        t.colorSpace = THREE.NoColorSpace;
        textures.set(k.image, t);
      })));
      return new Pass(p.record, await cache.model(p.gltf as never), shade, textures);
    };
    const [model, background, ...effects] = await Promise.all([load(parts.model, 1), load(parts.background, 0.45), ...(parts.effects ?? []).map((e) => load(e, 1))]);
    return new TitleScene3d(model, background, effects as Pass[]);
  }

  /** CSS size and DS-pixel scale (drawn at width/scale × height/scale); `lift` raises and `zoom` pulls back the model's picture. */
  resize(width: number, height: number, scale: number, lift: number, zoom: number): void {
    const w = Math.max(1, Math.round(width / scale));
    const h = Math.max(1, Math.round(height / scale));
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    for (const p of [this.model, ...this.effects]) p?.frame(w, h, lift, zoom);
    this.background?.frame(w, h, 0, 1);
  }

  /** Both passes at DS frame `frame`, the model hovering at `y`. */
  render(frame: number, y: number): void {
    this.renderer.clear();
    if (this.background) {
      this.background.pose(frame, 0);
      this.renderer.render(this.background.scene, this.background.camera);
      this.renderer.clearDepth();
    }
    for (const p of [this.model, ...this.effects]) {
      if (!p) continue;
      p.pose(frame, y);
      this.renderer.render(p.scene, p.camera);
    }
  }

  /**
   * The share of a box (CSS px in the canvas) the model's lit meshes cover at `frame` (its body: HeartGold's sky and
   * clouds are unlit parts of the model; the effects' sparkles are left out): they are drawn alone, their pixels in the box counted, then the
   * frame is drawn again in full (browser specs check the title's composition).
   */
  modelCover(box: { x: number; y: number; w: number; h: number }, frame: number): number {
    const k = this.canvas.width / this.canvas.clientWidth;
    this.renderer.clear();
    if (this.model) {
      this.model.litOnly(true);
      this.model.pose(frame, 0);
      this.renderer.render(this.model.scene, this.model.camera);
      this.model.litOnly(false);
    }
    const gl = this.renderer.getContext();
    const x0 = Math.max(0, Math.floor(box.x * k));
    const x1 = Math.min(this.canvas.width, Math.ceil((box.x + box.w) * k));
    const y0 = Math.max(0, Math.floor(box.y * k));
    const y1 = Math.min(this.canvas.height, Math.ceil((box.y + box.h) * k));
    const [w, h] = [x1 - x0, y1 - y0];
    let covered = 0;
    if (w > 0 && h > 0) {
      const px = new Uint8Array(w * h * 4);
      gl.readPixels(x0, this.canvas.height - y1, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (let i = 3; i < px.length; i += 4) if (px[i]! > 0) covered++;
    }
    this.render(frame, 0);
    return w > 0 && h > 0 ? covered / (w * h) : 0;
  }

  dispose(): void {
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
