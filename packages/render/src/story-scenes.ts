import * as THREE from 'three';
import type { BillboardSprite, Registries, StoryAssets, StorySceneView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { Ships } from './ships.ts';
import { disposeTree, type AssetCache, type TextureSource } from './assets.ts';
import type { LightTemplate, Vec3 } from './lighting.ts';

const unit = (x: number, y: number, z: number): Vec3 => new THREE.Vector3(x, y, z).normalize().toArray();
/** The summoning's own two lights, set every frame (decomp overlay100 ov100_021D47A0), whatever the hour. */
export const SUMMONING_LIGHTS: LightTemplate['lights'] = [
  { direction: unit(0, -1, -1), color: [1, 1, 1] },
  { direction: unit(-2043, -3548, 110), color: [23 / 31, 23 / 31, 25 / 31] },
  null,
  null,
];

/** The summit and the material of its sky (other models have one of that name), whose texture's rows are one colour each. */
const SUMMIT = '46';
const SKY = 'lambert2';
/** How much further up the sky goes (world units). */
const SKY_UP = 2000;

/**
 * The sky of the summit's own model ends just over the DS's view, on the other screen's picture (a hard line across a
 * phone's sky). It goes on past its top in the colour of its top row, and to the sides for a very wide view.
 */
export function extendSky(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    if (!mesh.isMesh || mesh.material.name !== SKY) return;
    mesh.geometry = mesh.geometry.clone();
    const { position, uv } = mesh.geometry.attributes as Record<'position' | 'uv', THREE.BufferAttribute>;
    mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox!;
    for (let i = 0; i < position.count; i++) {
      position.setX(i, position.getX(i) * 3);
      if (position.getY(i) < max.y) continue;
      position.setY(i, max.y + SKY_UP);
      uv.setY(i, -SKY_UP / (max.y - min.y));
    }
    const map = mesh.material.uniforms.map!.value as THREE.Texture;
    map.wrapT = THREE.ClampToEdgeWrapping;
  });
}

/** How many of a model stand in a scene at once: two of the summoning's and the replacements', four of its orbs and of the bell's corners. */
const placements = (asset: string) => (asset === '65' || asset === 'bell-corner' ? 4 : 2);

/** Shares the ROM-model/material posing path with ships; the authoritative scene view owns the clock. */
export class StoryScenes {
  private readonly models: Ships;
  private readonly data: StoryAssets | undefined;
  private readonly keys: string[];
  private readonly indices = new Map<string, number>();
  private readonly backgrounds = new Map<string, THREE.Texture>();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera();
  /** The atlases of the field sprites cards show (`StoryActor.sprite`); null while loading. */
  private readonly atlases = new Map<Id, THREE.Texture | null>();
  private pendingBackgrounds = false;
  private startBackgrounds: (() => void) | null = null;
  private readonly backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 v; void main(){v=uv;gl_Position=vec4(position.xy,0.9999,1.0);}',
      // The second output: the field target's rear plane (composite.ts), without which the browser drops the draw.
      fragmentShader:
        'layout(location = 1) out highp vec4 field; uniform sampler2D map; uniform float tick, amplitude; varying vec2 v; void main(){field=vec4(1.0,0.0,0.0,0.0);vec2 uv=v;uv.y += sin(v.y*192.0/8.0+tick*.1)*amplitude/192.0;gl_FragColor=texture2D(map,uv);}',
      uniforms: { map: { value: null }, tick: { value: 0 }, amplitude: { value: 0 } },
      depthTest: false,
      depthWrite: false,
    }),
  );
  private previous: THREE.FramebufferTexture | null = null;
  private captureTick = -1;
  private readonly feedbackScene = new THREE.Scene();
  private readonly feedbackCamera = new THREE.Camera();
  private readonly feedbackMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0.75,
    depthTest: false,
    depthWrite: false,
  });
  private readonly overlayScene = new THREE.Scene();
  private readonly overlayPlanes: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  constructor(private readonly reg: Registries, private readonly assets: AssetCache, private readonly failed: (e: unknown) => void, data: StoryAssets | undefined) {
    this.backdrop.frustumCulled = false;
    this.backdrop.renderOrder = -10000;
    this.feedbackScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.feedbackMaterial));
    this.data = data;
    this.keys = Object.keys(this.data?.models ?? {});
    const records = this.keys.flatMap((k) => {
      this.indices.set(
        k,
        [...this.indices.keys()].reduce((n, key) => n + placements(key), 0),
      );
      return Array.from({ length: placements(k) }, () => this.data!.models[k]!);
    });
    this.models = new Ships(reg, assets, failed, records, ({ record, root }) => {
      if (record === this.data!.models[SUMMIT]) extendSky(root);
    });
    if (data) {
      this.startBackgrounds = () => {
        this.pendingBackgrounds = true;
        void Promise.all(
          Object.entries(data.backgrounds).map(async ([k, id]) => this.backgrounds.set(k, await assets.texture(id))),
        ).then(() => {
          this.pendingBackgrounds = false;
        }, failed);
      };
    }
  }
  /** Starts the load on first use (as Ships); true once the scenes can be posed. */
  ready(): boolean {
    if (this.startBackgrounds) {
      const start = this.startBackgrounds;
      this.startBackgrounds = null;
      start();
    }
    return this.models.ready() && !this.pendingBackgrounds;
  }
  loading(): boolean {
    return this.models.loading() || this.pendingBackgrounds || [...this.atlases.values()].includes(null);
  }
  liveRefs(sources: Set<TextureSource>, geometries: Set<THREE.BufferGeometry>): void {
    this.models.liveRefs(sources, geometries);
    for (const t of [...this.backgrounds.values(), ...this.atlases.values()]) if (t) sources.add(t.source);
  }
  /** The atlas of a field sprite, loaded when a card first shows it; null until then. */
  private atlas(id: Id): THREE.Texture | null {
    const loaded = this.atlases.get(id);
    if (loaded !== undefined) return loaded;
    this.atlases.set(id, null);
    void this.assets.texture((this.reg.sprites.get(id) as BillboardSprite).atlas).then((t) => this.atlases.set(id, t), this.failed);
    return null;
  }
  /** `area`: the zone's area light, which lights the effects on the field; the summoning has its own. Neither changes the models' colours. */
  pose(view: StorySceneView, aspect: number, area: LightTemplate): { scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null {
    const atlases = view.actors.map((a) => (a.sprite ? this.atlas(a.sprite) : undefined));
    if (!this.ready() || atlases.includes(null)) return null;
    const lights = view.kind === 'spear-app' ? SUMMONING_LIGHTS : area.lights;
    this.scene.clear();
    this.scene.background = null;
    if (view.background) {
      const u = this.backdrop.material.uniforms;
      u.map!.value = this.backgrounds.get(view.background)!;
      u.tick!.value = view.tick;
      u.amplitude!.value = view.scanline ?? 0;
      this.scene.add(this.backdrop);
    }
    const instances = new Map<string, number>();
    for (const [i, a] of view.actors.entries()) {
      const n = instances.get(a.asset) ?? 0;
      instances.set(a.asset, n + 1);
      if (n >= placements(a.asset)) throw new Error(`story: too many instances of ${a.asset}`);
      const key = this.indices.get(a.asset);
      if (key === undefined) throw new Error(`story: missing asset ${a.asset}`);
      const p = this.models.pose({ direction: key + n, tick: a.tick, frames: this.data!.models[a.asset]!.frames }, aspect, { lights });
      if (!p) return null;
      p.root.position.set(...a.position);
      p.root.scale.set(...(a.scale ?? [1, 1, 1]));
      const r = a.rotation ?? [0, 0, 0];
      p.root.rotation.set(...(r.map((v) => (v * Math.PI) / 180) as [number, number, number]));
      for (const m of p.materials) m.uniforms.actorAlpha!.value = a.alpha ?? 1;
      const atlas = atlases[i];
      if (atlas) {
        const { frameSize, animations } = this.reg.sprites.get(a.sprite!) as BillboardSprite;
        const { width, height } = atlas.image as { width: number; height: number };
        const cols = width / frameSize;
        const frame = animations['stand-up']![0]!.frame;
        for (const m of p.materials) {
          m.uniforms.map!.value = atlas;
          (m.uniforms.uvMatrix!.value as THREE.Matrix3).setUvTransform((frame % cols) / cols, (Math.floor(frame / cols) * frameSize) / height, 1 / cols, frameSize / height, 0, 0, 0);
        }
      }
      this.scene.add(p.root);
    }
    if (view.camera) {
      const c = view.camera;
      this.camera.position.set(...c.position);
      this.camera.lookAt(...c.target);
      this.camera.near = c.near;
      this.camera.far = c.far;
      this.camera.aspect = aspect;
      this.camera.fov = THREE.MathUtils.radToDeg(
        2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(c.fovY / 2)) * Math.max(1, 4 / 3 / aspect)),
      );
      this.camera.updateProjectionMatrix();
    }
    return { scene: this.scene, camera: this.camera };
  }
  /** The view's overlays over the picture just drawn; `height`: the DS pixels the picture is high. */
  overlay(renderer: THREE.WebGLRenderer, view: StorySceneView, aspect: number, height: number): void {
    if (!view.overlays?.length || !this.ready()) return;
    this.overlayScene.clear();
    for (const [i, o] of view.overlays.entries()) {
      const plane = (this.overlayPlanes[i] ??= new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false })));
      const map = this.backgrounds.get(o.image);
      if (!map) throw new Error(`story: missing overlay ${o.image}`);
      const { width, height: h } = map.image as { width: number; height: number };
      if (map.wrapS !== THREE.RepeatWrapping) {
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.needsUpdate = true;
      }
      // The DS's screen in the middle; the picture's top left corner stands at −x, −y of it.
      map.repeat.set((height * aspect) / width, height / h);
      map.offset.set((128 - (height * aspect) / 2 + o.x) / width, 1 - (96 + height / 2 + o.y) / h);
      plane.material.map = map;
      plane.renderOrder = -i;
      this.overlayScene.add(plane);
    }
    renderer.render(this.overlayScene, this.feedbackCamera);
  }
  feedback(renderer: THREE.WebGLRenderer, view: StorySceneView): void {
    if (!view.feedback) {
      this.captureTick = -1;
      return;
    }
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!this.previous || this.previous.image.width !== size.x || this.previous.image.height !== size.y) {
      this.previous?.dispose();
      this.previous = new THREE.FramebufferTexture(size.x, size.y);
      this.captureTick = -1;
    }
    if (this.captureTick >= 0 && view.tick >= this.captureTick) {
      this.feedbackMaterial.map = this.previous;
      renderer.render(this.feedbackScene, this.feedbackCamera);
    }
    if (this.captureTick !== view.tick) {
      renderer.copyFramebufferToTexture(this.previous);
      this.captureTick = view.tick;
    }
  }
  dispose(): void {
    this.models.dispose();
    this.scene.clear();
    this.previous?.dispose();
    disposeTree(this.feedbackScene);
    for (const plane of this.overlayPlanes) disposeTree(plane);
    this.backdrop.material.dispose();
    this.backdrop.geometry.dispose();
  }
}
