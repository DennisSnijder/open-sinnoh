import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { cornersOf } from '../lit.ts';
import type { CaveLight, GlowKind } from './light-sources.ts';

/**
 * The light that street lamps and windows throw on the ground, walls and people around them, as a map seen from above:
 * for every place around the camera, the sum of the lamps' light there. Every lamp's light is walked against the heights
 * of the built map, so a house, a fence or a wall shuts it out and none comes through a wall. The map is drawn again only
 * when the lamps, the built chunks or the place change: a frame pays one look-up a pixel, however many lamps there are,
 * and nothing flickers.
 */

export interface SceneLamp {
  /** Where it shines from (world). */
  at: THREE.Vector3;
  color: THREE.Color;
  /** World units. */
  radius: number;
  /** The way a window faces (x, z; unit); (0, 0): all round. */
  facing: THREE.Vector2;
  /** So wide that nobody throws a shadow in it. */
  wide?: boolean;
}

/** A street lamp's reach and a small beacon's (on a roof): a point of light, not a lamp. World units. */
const LAMP = { radius: 96, beacon: 34, beaconSize: 7, beaconShare: 0.12 };
const WINDOW = { radius: 60, color: new THREE.Color(1.3, 0.86, 0.4) };
/**
 * Lava shines from `over` its surface, so over the edge of its pit, one light to every `each` units of the pool each way:
 * the light of many is as even as the pool.
 */
const LAVA = { radius: 150, color: new THREE.Color(2.4, 1.05, 0.2), over: 34, each: 64 };
/** Lamplight is warm, whatever white its texture is. */
const WARM = new THREE.Color(1, 0.8, 0.52);

/** What lights a cave (light-sources.ts `caveLight`): its colour and reach (world units). */
const CAVE: Record<CaveLight, { color: THREE.Color; radius: number }> = {
  daylight: { color: new THREE.Color(0.85, 0.95, 1.1), radius: 150 },
  passage: { color: new THREE.Color(0.5, 0.48, 0.42), radius: 64 },
  crystal: { color: new THREE.Color(0.3, 0.62, 0.7), radius: 80 },
};

interface Cluster {
  box: THREE.Box3;
  normal: THREE.Vector3;
}

/** Triangles that stand together are one light: a lamp's faces, a window's two halves. */
function clusters(mesh: THREE.Mesh, kind: GlowKind): Cluster[] {
  const out: Cluster[] = [];
  const reach = { lamp: 20, window: 26, lava: 60 }[kind];
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  const [mid, m] = [new THREE.Vector3(), new THREE.Vector3()];
  const { index, attributes } = mesh.geometry;
  const [from, to] = cornersOf(mesh.geometry);
  for (let i = from; i + 2 < to; i += 3) {
    corners.forEach((c, k) => c.fromBufferAttribute(attributes.position!, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld));
    const [a, b, c] = corners;
    const box = new THREE.Box3().setFromPoints([a, b, c]);
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    box.getCenter(mid);
    const near = out.find((o) => {
      o.box.getCenter(m);
      return Math.hypot(m.x - mid.x, m.z - mid.z) < reach && (kind !== 'window' || (Math.abs(m.y - mid.y) < reach && o.normal.dot(normal) > 0));
    });
    if (near) {
      near.box.union(box);
      near.normal.add(normal);
    } else out.push({ box, normal });
  }
  return out;
}

/** The lights over a mesh of lava: each pool's box, in equal parts. */
function lavaLamps(mesh: THREE.Mesh): SceneLamp[] {
  return clusters(mesh, 'lava').flatMap(({ box }) => {
    const size = box.getSize(new THREE.Vector3());
    const [across, down] = [size.x, size.z].map((v) => Math.max(1, Math.round(v / LAVA.each))) as [number, number];
    const color = LAVA.color.clone().multiplyScalar(1 / Math.sqrt(across * down));
    return Array.from({ length: across * down }, (_, i) => ({
      at: new THREE.Vector3(box.min.x + (((i % across) + 0.5) * size.x) / across, box.max.y + LAVA.over, box.min.z + ((Math.floor(i / across) + 0.5) * size.z) / down),
      color,
      radius: LAVA.radius,
      facing: new THREE.Vector2(),
      wide: true,
    }));
  });
}

/** The lights of one light-source mesh (light-sources.ts); `color` is what its texture shines in. */
export function lampsOf(mesh: THREE.Mesh, color: THREE.Color): SceneLamp[] {
  const cave = mesh.userData.said ? undefined : (mesh.userData.cave as CaveLight | undefined);
  const kind = cave ? 'lamp' : (mesh.userData.glow as GlowKind);
  mesh.updateWorldMatrix(true, false);
  if (kind === 'lava') return lavaLamps(mesh);
  return clusters(mesh, kind).flatMap(({ box, normal }): SceneLamp[] => {
    const at = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    if (kind === 'window') {
      // A skylight shines at the sky.
      const facing = new THREE.Vector2(normal.x, normal.z);
      if (facing.length() < Math.abs(normal.y) || facing.length() < 1e-3) return [];
      facing.normalize();
      at.x += facing.x * 3;
      at.z += facing.y * 3;
      return [{ at, color: WINDOW.color, radius: WINDOW.radius, facing }];
    }
    if (cave) return [{ at: at.setY(box.max.y + 12), ...CAVE[cave], facing: new THREE.Vector2() }];
    // The head of a lamp drawn whole (post and lantern in one texture) is its top.
    at.y = box.max.y - Math.min(8, size.y / 2);
    const beacon = Math.max(size.x, size.y) < LAMP.beaconSize;
    return [{ at, color: color.clone().multiply(WARM).multiplyScalar(beacon ? LAMP.beaconShare : 1), radius: beacon ? LAMP.beacon : LAMP.radius, facing: new THREE.Vector2() }];
  });
}

const shine = new WeakMap<object, THREE.Color>();
/** The mean colour of a texture's bright texels, what a lamp drawn with it shines in. */
function brightColor(map: THREE.Texture): THREE.Color {
  const image = map.image as ImageBitmap;
  const have = shine.get(image);
  if (have) return have;
  const c = document.createElement('canvas');
  c.width = image.width;
  c.height = image.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(image, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height).data;
  const sum = [0, 0, 0, 0];
  for (let i = 0; i < px.length; i += 4) {
    const v = Math.max(px[i]!, px[i + 1]!, px[i + 2]!) / 255;
    if (px[i + 3]! < 128 || v < 0.75) continue;
    for (let k = 0; k < 3; k++) sum[k]! += (px[i + k]! / 255) * v * v;
    sum[3]! += v * v;
  }
  const out = sum[3]! ? new THREE.Color(sum[0]! / sum[3]!, sum[1]! / sum[3]!, sum[2]! / sum[3]!) : new THREE.Color(1, 1, 1);
  shine.set(image, out);
  return out;
}

/** The light map's span (world units), and how far the camera may go from its middle before it moves. */
export const SPAN = 1280;
const STRAY = 128;
/** The heights' camera hangs this far over the target and looks as far under it. */
const DEPTH = 512;
/** GLSL: the built map's height at a place seen from above, from the heights' depth (`tHeights`) and the uniform of the map's middle. */
const heightAt = (middle: string) => /* glsl */ `float heightAt(vec2 p) {
  vec2 q = (p - ${middle}.xz) / ${SPAN.toFixed(1)};
  return ${middle}.y + ${DEPTH.toFixed(1)} * (1.0 - 2.0 * texture2D(tHeights, vec2(0.5 + q.x, 0.5 - q.y)).r);
}`;

const VERTEX = /* glsl */ `
attribute vec4 lamp;
attribute vec3 shine;
attribute vec2 facing;
uniform vec3 uMiddle;
varying vec2 vAt;
varying vec4 vLamp;
varying vec3 vShine;
varying vec2 vFacing;
void main() {
  vAt = lamp.xz + position.xy * lamp.w;
  vLamp = lamp;
  vShine = shine;
  vFacing = facing;
  vec2 p = (vAt - uMiddle.xz) / ${(SPAN / 2).toFixed(1)};
  gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D tHeights;
uniform vec3 uMiddle;
varying vec2 vAt;
varying vec4 vLamp;
varying vec3 vShine;
varying vec2 vFacing;
${heightAt('uMiddle')}
void main() {
  bool window = dot(vFacing, vFacing) > 0.5;
  float ground = heightAt(vAt);
  // The eaves lie over the strip of ground before a window.
  if (window && ground > vLamp.y) ground = vLamp.y - 12.0;
  vec2 way = vLamp.xz - vAt;
  float flat_ = length(way);
  float far = length(vec3(way, (vLamp.y - ground) * 0.6)) / vLamp.w;
  if (far >= 1.0) discard;
  // What lies over the lamp (a roof, a canopy) gets none on its upper side.
  float light = min(0.42, (1.0 - far) * (1.0 - far)) * smoothstep(-8.0, 4.0, vLamp.y - ground);
  if (window) light *= smoothstep(0.0, 0.5, dot(-way / max(1.0, flat_), vFacing));
  // Toward the lamp, up to its own head, or to the eaves over a window.
  float own = window ? 22.0 : 15.0;
  float reach = max(0.0, 1.0 - own / max(own, flat_));
  float open = 1.0;
  for (int i = 0; i < 16; i++) {
    float t = (float(i) + 1.0) / 16.0 * reach;
    float over = heightAt(vAt + way * t) - mix(ground, vLamp.y, t);
    open = min(open, 1.0 - smoothstep(1.0, 8.0, over));
  }
  vec3 c = vShine * light * open;
  gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)) * (vLamp.y - uMiddle.y));
}`;

/** The heights over the map's middle, each mixed with its neighbours: a rock's edge has no stairs of texels. */
const SMOOTH_FRAGMENT = /* glsl */ `
uniform highp sampler2D tHeights;
void main() {
  ivec2 last = textureSize(tHeights, 0) - 1;
  float sum = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    sum += texelFetch(tHeights, clamp(ivec2(gl_FragCoord.xy) + ivec2(i, j), ivec2(0), last), 0).r * float((2 - abs(i)) * (2 - abs(j)));
  }
  gl_FragColor = vec4(${DEPTH.toFixed(1)} * (1.0 - sum / 8.0), 0.0, 0.0, 1.0);
}`;

export class LampLight {
  /** Light (rgb) and, in alpha, the lamps' height over the middle times that light; null before the first night. */
  private light: THREE.WebGLRenderTarget | null = null;
  private heights: THREE.WebGLRenderTarget | null = null;
  /** The heights for the cave's light (`smoothHeights`), and whether they are the last drawn. */
  private smooth: THREE.WebGLRenderTarget | null = null;
  private smoothed = false;
  private readonly smoothing = new FullScreenQuad(
    new THREE.ShaderMaterial({ vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: SMOOTH_FRAGMENT, uniforms: { tHeights: { value: null } }, depthTest: false, depthWrite: false }),
  );
  readonly middle = new THREE.Vector3(Infinity, 0, Infinity);
  private readonly camera = new THREE.OrthographicCamera(-SPAN / 2, SPAN / 2, SPAN / 2, -SPAN / 2, 0, 2 * DEPTH);
  private readonly quads = new THREE.InstancedBufferGeometry();
  private readonly material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    side: THREE.DoubleSide,
    uniforms: { tHeights: { value: null }, uMiddle: { value: this.middle } },
  });
  private readonly mesh = new THREE.Mesh(this.quads, this.material);
  private readonly found = new WeakMap<THREE.Mesh, SceneLamp[]>();
  private source: readonly THREE.Mesh[] | null = null;
  private ground: readonly THREE.Object3D[] = [];
  /** The lights of the built chunks. */
  lamps: readonly SceneLamp[] = [];

  /** `size`: texels across. */
  constructor(private readonly size: number) {
    this.quads.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.quads.setIndex([0, 1, 2, 0, 2, 3]);
    this.mesh.frustumCulled = false;
    this.camera.rotation.x = -Math.PI / 2;
  }

  /** What it draws with, for the programs asked for ahead (programs.ts). */
  get materials(): THREE.Material[] {
    return [this.material, this.smoothing.material];
  }

  /** Frees geometries while keeping the rehearsed materials alive (programs.ts). */
  disposeUnused(): void {
    this.quads.dispose();
    this.smoothing.dispose();
  }

  get texture(): THREE.Texture | null {
    return this.light?.texture ?? null;
  }

  /** The heights of the built map from above, over the middle's, smooth between texels; after `update`. */
  smoothHeights(renderer: THREE.WebGLRenderer): THREE.Texture {
    this.smooth ??= new THREE.WebGLRenderTarget(this.size, this.size, { format: THREE.RedFormat, type: THREE.HalfFloatType, depthBuffer: false });
    if (!this.smoothed) {
      const before = renderer.getRenderTarget();
      (this.smoothing.material as THREE.ShaderMaterial).uniforms.tHeights!.value = this.heights!.depthTexture;
      renderer.setRenderTarget(this.smooth);
      this.smoothing.render(renderer);
      renderer.setRenderTarget(before);
      this.smoothed = true;
    }
    return this.smooth.texture;
  }

  /** The lamps of the light-source meshes `glows` over the built chunks `ground`, around `target`. */
  update(renderer: THREE.WebGLRenderer, glows: readonly THREE.Mesh[], ground: readonly THREE.Object3D[], target: THREE.Vector3): void {
    const strayed = Math.max(Math.abs(target.x - this.middle.x), Math.abs(target.z - this.middle.z)) > STRAY;
    const built = ground.length !== this.ground.length || ground.some((g, i) => g !== this.ground[i]);
    if (glows === this.source && !built && !strayed) return;
    if (glows !== this.source) {
      this.source = glows;
      this.lamps = glows.flatMap((mesh) => {
        let have = this.found.get(mesh);
        if (!have) {
          const map = (mesh.material as THREE.MeshBasicMaterial).map;
          this.found.set(mesh, (have = map ? lampsOf(mesh, brightColor(map)) : []));
        }
        return have;
      });
    }
    this.ground = [...ground];
    if (strayed) this.middle.set(Math.round(target.x / 64) * 64, target.y, Math.round(target.z / 64) * 64);
    this.draw(renderer);
  }

  private draw(renderer: THREE.WebGLRenderer): void {
    const { size } = this;
    this.smoothed = false;
    this.light ??= new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false });
    this.heights ??= new THREE.WebGLRenderTarget(size, size, { magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedIntType) });
    const lamps = this.lamps;
    const at = new Float32Array(lamps.length * 4);
    const shine = new Float32Array(lamps.length * 3);
    const facing = new Float32Array(lamps.length * 2);
    lamps.forEach((l, i) => {
      at.set([l.at.x, l.at.y, l.at.z, l.radius], i * 4);
      l.color.toArray(shine, i * 3);
      l.facing.toArray(facing, i * 2);
    });
    // Buffers of the last count: their GPU copies go with the geometry's.
    this.quads.dispose();
    this.quads.setAttribute('lamp', new THREE.InstancedBufferAttribute(at, 4));
    this.quads.setAttribute('shine', new THREE.InstancedBufferAttribute(shine, 3));
    this.quads.setAttribute('facing', new THREE.InstancedBufferAttribute(facing, 2));
    this.quads.instanceCount = lamps.length;

    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.heights);
    renderer.clear();
    this.camera.position.set(this.middle.x, this.middle.y + DEPTH, this.middle.z);
    this.camera.updateMatrixWorld();
    for (const g of this.ground) if (g.visible) renderer.render(g as THREE.Scene, this.camera);
    renderer.setRenderTarget(this.light);
    const color = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.setClearColor(color, alpha);
    if (lamps.length) {
      this.material.uniforms.tHeights!.value = this.heights.depthTexture;
      renderer.render(this.mesh as unknown as THREE.Scene, this.camera);
    }
    renderer.setRenderTarget(before);
  }

  dispose(): void {
    this.light?.dispose();
    this.heights?.depthTexture?.dispose();
    this.heights?.dispose();
    this.smooth?.dispose();
    this.smoothing.material.dispose();
    this.smoothing.dispose();
    this.quads.dispose();
    this.material.dispose();
  }
}
