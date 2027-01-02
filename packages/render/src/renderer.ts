import { reducedMotion } from './motion.ts';
import { StoryScenes } from './story-scenes.ts';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { Ships, shipFade } from './ships.ts';
import { DistortionWarp, warpFade } from './distortion/warp.ts';
import * as THREE from 'three';
import type { Id } from '@opensinnoh/core';
import { storyOnField, type Area, type Camera as CameraRecord, type FieldRenderer, type GameState, type MountFieldRenderer, type Registries, type StubLog, type TextureAnimation } from '@opensinnoh/contracts';
import { MapGrid, TILE, gridOffset, type FieldView, type OpenSinnohWorld, type Vec3 } from '@opensinnoh/world';
import { Actors, lerp3, type DrawnActor, LOCALID_PLAYER } from './actors.ts';
import { MapWorker } from './bake/client.ts';
import { AssetCache, collectTreeRefs, disposeGeometries, disposeTree, type TextureSource } from './assets.ts';
import { Chunks } from './chunks.ts';
import { billboardMatrix, faceCameraNodes, nodeBillboard } from './billboard.ts';
import { actorsFogged, Composite, topDepth } from './composite.ts';
import { angledPitch, type EnhancedConfig, enhancedVisuals, FOV_SCALE, lightsLamps, needsPost } from './enhanced/config.ts';
import { Cutaway, type Hole } from './cutaway.ts';
import { clearFieldTarget } from './field-target.ts';
import { Sight } from './sight.ts';
import type { EnhancedPipeline } from './enhanced/pipeline.ts';
import { endsHeld, isCavern, placeOf, underSky, type Place, roomCamera } from './enhanced/place.ts';
import { FieldEffects } from './effects.ts';
import { FeatureModels } from './gyms/index.ts';
import { DISTORTION_FOG, DistortionProps, DistortionSky, distortionCamera } from './distortion/index.ts';
import { cameraOffset, DEG, groundReach, viewToWorld } from './camera.ts';
import { CameraRegions } from './camera-regions.ts';
import { CameraRise } from './camera-rise.ts';
import { keepInBounds } from './camera-bounds.ts';
import { CameraHold } from './camera-hold.ts';
import { allowedView, emptyPart, groundAt, photoAim, PHOTO_LIMITS, photoMode, type Lens, type PhotoMode, type PhotoView, type Ray } from './photo.ts';
import { showsLand } from './photo-land.ts';
import { WeatherOverlay, weatherCameraScale } from './weather.ts';
import { FlashLimiter } from './flash.ts';
import { billboardLight, lightAt, type LightTemplate } from './lighting.ts';
import { lightMesh, meshesOf, relight, singleMaterial, type MaterialSource } from './lit.ts';
import { Materials, said, withTranslucentParts } from './materials.ts';
import { fieldPrograms } from './field-programs.ts';
import { Programs } from './programs.ts';
import { setBedShift } from './water.ts';
import { need } from './records.ts';

/** The DS screen is 256×192. Wider screens show more world; narrower ones keep the DS width. */
const DS_ASPECT = 4 / 3;
/**
 * Test switches (`window.openSinnohRenderDebug`). `spritesOnly` leaves the map chunks (models, props,
 * doors) and the shadows and reflections out of the frame, so a browser test can tell what the map
 * covers or marks on a character.
 */
export interface RenderDebug {
  spritesOnly: boolean;
  /** Texture animations (ids) held at their first frame, so a test can tell what one animation changes. */
  heldTextureAnimations: string[];
  /** Edge marking on (default); off lets a test find the edge pixels. */
  edges: boolean;
  /** Draws the field's polygon ID buffer (red = ID / 63) instead of the picture. */
  polygonIds: boolean;
  /** The weather's 2D layers over the field (default); off lets a test find the particle pixels. */
  weather: boolean;
  /** A field that looks the same is kept between frames (default, `fieldAs`); off lets a test change its objects or its code by hand. */
  kept: boolean;
  /**
   * Perf runs: each frame waits for the GPU (a one-pixel read) before `RenderStats.renderMs` times it, and the field's
   * GPU time is measured with a timer query where the browser has one (`RenderStats.gpuMs`).
   */
  syncTiming: boolean;
}

const sameVec = (a: Vec3, b: Vec3) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/** Nothing in the view is drawn between its last two ticks: `render`'s alpha changes no part of the picture. */
export function stillBetweenTicks(view: FieldView): boolean {
  if (view.distortion || view.viewCamera || view.doors?.length) return false;
  if (!sameVec(view.camera.prev, view.camera.cur)) return false;
  if ((view.cameraFov && view.cameraFov.prev !== view.cameraFov.cur) || view.darkness?.opening) return false;
  for (const m of [...(view.features?.models ?? []), ...(view.props ?? [])]) if (m.prev && !sameVec(m.prev, m.position)) return false;
  if (view.leaving) return false;
  for (const a of view.actors) if (!sameVec(a.prev, a.cur) || a.jump || a.arrival) return false;
  for (const a of view.previews) if (!sameVec(a.prev, a.cur)) return false;
  // An effect's frame, fade and bob follow its tick; between two ticks only its position moves.
  for (const e of view.effects) if (!sameVec(e.prev, e.cur)) return false;
  return true;
}

/** The view holds something of its own that may look different in the next tick: only a frame without one can repeat it. */
function animates(view: FieldView): boolean {
  return !!(view.distortion || view.viewCamera || view.doors?.length || view.features || view.elevatorLights || view.healMachine || view.platformLift);
}

/** Frame timings and scene sizes, for perf runs (`window.openSinnohRenderStats`). */
export interface RenderStats {
  frames: number;
  /** Milliseconds per `render` call, most recent last (at most 2048). */
  renderMs: number[];
  /** GPU milliseconds per field frame while `RenderDebug.syncTiming` is on (EXT_disjoint_timer_query_webgl2), most recent last. */
  gpuMs: number[];
  chunks: number;
  chunkBuilds: number;
  /** Door props in built chunks, and those posed by `FieldView.doors` this frame. */
  doors: number;
  doorsPosed: number;
  geometries: number;
  textures: number;
  cachedModels: number;
  /** The actors drawn in the last frame. */
  actors: DrawnActor[];
  /** The enhanced visuals drawn in the last frame (enhanced/config.ts), null for the DS look (or while their chunk loads). */
  enhanced: EnhancedConfig | null;
  /**
   * The enhanced visuals' last field frame: whether the angled camera drew it, the lamp glows in the scene and the
   * post chain's quality (enhanced/pipeline.ts `quality`); null for the DS look.
   */
  enhancedFrame: { angled: boolean; lamps: number; quality: 'full' | 'phone' } | null;
  /** The weathers on screen in their fades (render/weather.ts): phase, live particles, and the fog's farthest density. */
  weather: { id: Id; phase: 'in' | 'steady' | 'out'; particles: number; fog: number | null }[];
  /** The DS camera preset of the last field frame (a camera region's blend: `render:camera-region`), null before one. */
  camera: { id: Id; distance: number; pitch: number; fovY: number; zoom: number } | null;
}

/**
 * One WebGLRenderer per canvas, kept across remounts (a load or a reset mounts a new Field on the same canvas).
 * three.js keeps module-level placeholder textures that every renderer subscribes a dispose listener to, and
 * those are never disposed: each disposed renderer stayed reachable through them with all its programs and GL
 * state (heap and GL objects grew with every load). A kept renderer also reuses its compiled programs.
 */
const renderers = new WeakMap<HTMLCanvasElement, { renderer: THREE.WebGLRenderer; programs: Programs }>();
function rendererFor(canvas: HTMLCanvasElement): { renderer: THREE.WebGLRenderer; programs: Programs } {
  let r = renderers.get(canvas);
  if (!r) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
    // DS colour maths happens on display values: textures, vertex colours and lighting are not gamma-decoded.
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 1);
    renderers.set(canvas, (r = { renderer, programs: new Programs(renderer) }));
  }
  return r;
}

/**
 * How much farther than the DS's camera a larger view's reaches: from a height the DS's own far plane, just past its
 * picture, cuts off the low land beyond.
 */
const FARTHER = 1.8;

/**
 * Soft LRU limits for session-lifetime field caches (`Field.pruneCaches`). Pruned only when idle, keeping every
 * material, texture source, and geometry currently referenced by the scene or active subsystems.
 */
const CACHE_LIMITS = { textures: 256, models: 24, rigs: 64, materials: 256 } as const;

class Field implements FieldRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  readonly programs: Programs;
  readonly scene = new THREE.Scene();
  /** The map's geometry around the camera target (chunks.ts). */
  readonly chunks: Chunks;
  /** Sprites already reported as not drawn (model objects without a model, missing poses). */
  private readonly undrawn = new Set<string>();
  /** The characters: sprites, shadows, reflections, emotes (actors.ts). */
  private readonly actors: Actors;
  private readonly fadeScene = new THREE.Scene();
  private readonly fadeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly fadeMaterial = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false });
  /** Reduce flashing (flash.ts): the story scenes' white brightness and the field's white fades are eased and capped. */
  private readonly storyFlash = new FlashLimiter();
  readonly materials: Materials;
  /** Texture animations by model (`Model.animations`). */
  readonly modelAnimations = new Map<Id, TextureAnimation[]>();
  private readonly composite = new Composite();
  private readonly cutaway = new Cutaway();
  private readonly sight = new Sight();
  private readonly weather: WeatherOverlay;
  private readonly effects: FieldEffects;
  /** Models the map's dynamic features place (gyms/). */
  private readonly featureModels: FeatureModels;
  /** Props the world draws itself (`FieldView.props`: the boat's ship and bridges). */
  private readonly worldProps: FeatureModels;
  private readonly ships: Ships;
  private readonly dwWarp: DistortionWarp;
  /** The Distortion World (distortion/): its sky and props, made on the first frame in a room. */
  private dwSky: DistortionSky | null = null;
  private lights: readonly THREE.Mesh[] = [];
  private dwProps: DistortionProps | null = null;
  /** The player sprite's roll this frame (degrees; the map object rotator), 0 outside the Distortion World. */
  playerRoll = 0;
  private readonly stories: StoryScenes;
  private readonly legends: StoryScenes;
  grid: MapGrid | null = null;
  /** Device pixels per DS pixel. */
  private dsPixel = 1;
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = new THREE.PerspectiveCamera();
  private cameraRecord: CameraRecord | null = null;
  /** What the DS's camera would look at this frame, and how much further away it stands. */
  private dsTarget = { at: new THREE.Vector3(), zoom: 0 };
  /**
   * The preset the field is built and lit for (view-space lights baked into vertex colours, cards rested toward it): the
   * zone's, the binoculars' or the Distortion World's. A camera region (`cameraRegions`) changes only `cameraRecord`,
   * so chunks built during its blend match the others.
   */
  fieldCamera: CameraRecord | null = null;
  private readonly cameraRegions = new CameraRegions();
  private readonly calm = reducedMotion();
  private readonly cameraRise = new CameraRise();
  private readonly cameraHold = new CameraHold();
  private aspect = DS_ASPECT;
  /** The DS camera sees `FARTHER` than on the DS: the view is larger, and the place under the sky. */
  private farther = false;
  /** The view's height in DS px (192 when the DS view just fits; more when zoomed out or on a narrow screen). */
  private viewHeight = 192;
  /** How far the view reaches on the ground from the camera target (world units, x and z), for chunk loading. */
  reach = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  /** The DS camera's own reach and FOV (`applyProjection`); the enhanced camera reaches farther. */
  private baseReach = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  private dsFov = 0;
  /**
   * Enhanced visuals (enhanced/; prototype): the lazy pipeline once a config (`enhancedVisuals`) turns an effect on,
   * and the config it draws with. Null: the DS look, untouched.
   */
  private enhanced: EnhancedPipeline | null = null;
  /** The pipeline while the DS look is drawn, kept for the next style (`everyLook`). */
  private parked: EnhancedPipeline | null = null;
  /** The last frame's view (`render`). */
  private lastView: FieldView | null = null;
  /** What the field's target holds (`fieldAs`); empty: not this field. */
  private drawnAs: unknown[] = [];
  private enhancedConfig: EnhancedConfig | null = null;
  /** `enhancedVisuals` as last seen: the look being made ready, or the one drawn. */
  private wantedConfig: EnhancedConfig | null = null;
  private pipeline: typeof import('./enhanced/pipeline.ts') | null = null;
  private pipelineLoading = false;
  /** The enhanced camera replaced the DS camera's projection last frame. */
  enhancedCamera = false;
  /** Photo mode drew the last frame (photo.ts), and what its view was last checked against. */
  private photo = false;
  private photoChecked = '';
  /** `RenderDebug.syncTiming`'s GPU timer queries in flight (null: the browser has no timer query). */
  private gpuQueries: { ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null; pending: WebGLQuery[] } | null = null;
  private matrix: Id | null = null;
  /**
   * The area chunks bind to, fixed at each map load: the DS loads area data (textures, props, lights)
   * when a map is entered and keeps it while the player walks across zone borders.
   */
  private area: Area | null = null;
  /**
   * The area light template in use (decomp AreaLightManager's active template, by the clock): every lit
   * mesh is lit with it; `lightKey` (light id and schedule index) changes when the clock passes its end.
   */
  lightTemplate: LightTemplate = { lights: [], diffuse: [0, 0, 0], ambient: [0, 0, 0], specular: [0, 0, 0], emission: [0, 0, 0] };
  lightKey = '';
  /** The colour billboards take under `lightTemplate` (lighting.ts billboardLight). */
  readonly billboardColor = new THREE.Color(1, 1, 1);
  private loads = -1;
  /** The zone's platform lift prop, drawn at `FieldView.platformLift` (null while loading or absent). */
  private lift: { prop: Id; loads: number; root: THREE.Object3D | null } | null = null;
  /** A chunk build that threw: `loading()` rethrows it, so a broken scene fails instead of loading forever. */
  private failure: Error | null = null;
  private disposed = false;
  /** Materials currently in `this.scene`, rebuilt only when `this.scene.children` changes. */
  private activeMaterials = new Set<THREE.Material>();
  private sceneChildren: THREE.Object3D[] = [];
  /** Whether a map load or chunk drop happened since the last prune attempt. */
  private pruneCheck = false;
  private lastChunkDrops = 0;
  private lastCacheSizes = { textures: 0, models: 0, rigs: 0, materials: 0 };
  readonly debug: RenderDebug = { spritesOnly: false, heldTextureAnimations: [], edges: true, polygonIds: false, weather: true, kept: true, syncTiming: false };
  readonly stats: RenderStats = { frames: 0, renderMs: [], gpuMs: [], enhanced: null, enhancedFrame: null, chunks: 0, chunkBuilds: 0, doors: 0, doorsPosed: 0, geometries: 0, textures: 0, cachedModels: 0, actors: [], weather: [], camera: null };

  constructor(
    canvas: HTMLCanvasElement,
    private readonly world: OpenSinnohWorld,
    readonly reg: Registries,
    readonly state: GameState,
    readonly assets: AssetCache,
    private readonly log: StubLog,
    /** The visual styles are changed back and forth here (`MountFieldRenderer`). */
    readonly everyLook: boolean,
  ) {
    ({ renderer: this.renderer, programs: this.programs } = rendererFor(canvas));
    // The browser links them while the map loads.
    this.programs.ask('field', fieldPrograms);
    const byId = new Map([...reg.textureAnimations.values()].map((a) => [a.id, a]));
    const owned = new Set<Id>();
    // Door pattern clips (a clip naming a texture animation) play only through their door, never by texture name.
    for (const p of reg.props.values()) for (const a of Object.values(p.animations ?? {})) if (byId.has(a.clip as Id)) owned.add(a.clip as Id);
    for (const m of reg.models.values())
      if (m.animations)
        this.modelAnimations.set(
          m.id,
          m.animations.map((id) => {
            owned.add(id);
            return need(byId, id, 'textureAnimation');
          }),
        );
    // Animations no model lists apply by texture name everywhere (Platinum map frame swaps).
    this.materials = new Materials(assets, [...byId.values()].filter((a) => !owned.has(a.id)), log);
    this.effects = new FieldEffects(this.scene, reg, assets, (id) => this.modelObject(id, 'own', this.modelAnimations.get(id)?.filter((a) => a.kind === 'alpha')), log, (what) => this.failed(what));
    // A feature loads its props itself (MapPropManager_LoadOne): MapPropManager_Render2 leaves their colours alone,
    // outdoors too (the Great Marsh tram).
    this.featureModels = new FeatureModels(this.scene, (prop, zone) => this.loadProp(prop, this.area!, 'own', zone), (id) => this.modelObject(id), (what) => this.failed(what));
    // The map's own props, drawn apart because they move (honey trees, the boat): lit as the chunks' (chunks.ts).
    this.worldProps = new FeatureModels(this.scene, (prop, zone) => this.loadProp(prop, this.area!, need(this.reg.lights, this.area!.light, 'light').indoor ? 'own' : 'stamped', zone), (id) => this.modelObject(id), (what) => this.failed(what));
    this.ships = new Ships(reg, assets, this.failed('ship cinematics'));
    this.dwWarp = new DistortionWarp(reg, assets, this.failed('DW warp'));
    this.stories = new StoryScenes(reg, assets, this.failed('story scenes'), [...reg.newGame.values()][0]?.spearPillar);
    this.legends = new StoryScenes(reg, assets, this.failed('the legends\' scenes'), [...reg.gameTables.values()].find((t) => t.legendScenes)?.legendScenes);
    this.weather = new WeatherOverlay((ref) => assets.texture(ref), (what) => this.failed(what));
    this.fadeScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.fadeMaterial));
    this.chunks = new Chunks(this);
    this.actors = new Actors(this);
    canvas.addEventListener('webglcontextrestored', this.restored);
  }

  /** The browser gave the graphics back, the field's target empty. */
  private readonly restored = () => {
    this.drawnAs = [];
  };

  /** The texture animations a map feature poses (`FeaturesView.propPoses`): each prop's model's own, at the pose's tick. */
  private posedAnimations(poses: { prop: Id; tick: number }[] | undefined): Map<Id, number> {
    const out = new Map<Id, number>();
    for (const { prop, tick } of poses ?? []) {
      const model = need(this.reg.props, prop, 'prop').model;
      for (const a of this.modelAnimations.get(model) ?? []) out.set(a.id, tick);
    }
    return out;
  }

  /** The texture animations of the props a map feature has stopped (`FeaturesView.stoppedProps`). */
  private stoppedAnimations(props: readonly Id[] = []): Set<Id> {
    return new Set(props.flatMap((prop) => this.modelAnimations.get(need(this.reg.props, prop, 'prop').model)?.map((a) => a.id) ?? []));
  }

  /** A rejection handler for a scene load: kept for `loading()` to rethrow, and rethrown here (unhandled = reported). */
  failed(what: string): (e: unknown) => never {
    return (e) => {
      this.failure ??= new Error(`render: ${what} failed to load: ${(e as Error).message}`, { cause: e });
      throw e;
    };
  }

  // ---------- model objects ----------

  /**
   * The platform lift (decomp platform_lift.c moves the map prop): one object per map load, lit with the
   * area's light, placed at the world's lift position every frame.
   */
  private updateLift(view: FieldView): void {
    const want = view.platformLift;
    if (this.lift && (!want || this.lift.prop !== want.prop || this.lift.loads !== view.loads)) {
      if (this.lift.root) {
        this.scene.remove(this.lift.root);
        disposeGeometries(this.lift.root);
      }
      this.lift = null;
    }
    if (!want) return;
    if (!this.lift) {
      const entry: { prop: Id; loads: number; root: THREE.Object3D | null } = { prop: want.prop, loads: view.loads, root: null };
      this.lift = entry;
      void this.loadProp(want.prop, need(this.reg.areas, view.area, 'area'), 'own')
        .then((root) => {
          if (this.lift !== entry || this.disposed) {
            disposeGeometries(root);
            return;
          }
          entry.root = root;
          this.scene.add(root);
        })
        .catch(this.failed(`platform lift ${want.prop}`));
    }
    this.lift.root?.position.set(...want.position);
  }

  private async loadProp(propId: Id, area: Area, source: MaterialSource, zone?: Id): Promise<THREE.Object3D> {
    const prop = need(this.reg.props, propId, 'prop');
    const own = zone && need(this.reg.areas, need(this.reg.zones, zone, 'zone').area, 'area').propTextures;
    const template = this.lightTemplate;
    const { scene, animations } = await this.assets.model(need(this.reg.models, prop.model, 'model').gltf);
    const root = cloneSkeleton(scene);
    // Joint clips a view may pose (FeatureModelView.clip).
    root.userData.animations = animations;
    root.updateMatrixWorld(true);
    for (const mesh of meshesOf(root)) {
      const src = singleMaterial(mesh, prop.model);
      const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      const lit = lightMesh(src, geometry, mesh.matrixWorld, template, this.viewToWorld(), source);
      if (lit) mesh.userData.lit = lit;
      mesh.geometry = geometry;
      mesh.material = await this.materials.convert(src, area.propTextures, 'color' in geometry.attributes, this.modelAnimations.get(prop.model), own);
    }
    withTranslucentParts(root);
    this.relit(root, template);
    return root;
  }

  /** The light may have changed while a model lit by `template` loaded: the scene's relight did not reach it. */
  private relit(root: THREE.Object3D, template: LightTemplate): void {
    if (template !== this.lightTemplate) relight(root, this.lightTemplate, this.viewToWorld());
  }

  reportOnce(key: string, stub: string, detail: string): void {
    if (this.undrawn.has(key)) return;
    this.undrawn.add(key);
    this.log.stub(stub, detail);
  }

  /** A model object with its glTF's clips (`userData.animations`), for joint-animated Distortion World props. */
  private async animatedModel(modelId: Id): Promise<THREE.Object3D> {
    const root = await this.modelObject(modelId);
    root.userData.animations = (await this.assets.model(need(this.reg.models, modelId, 'model').gltf)).animations;
    return root;
  }

  /**
   * The light sources in the scene: the built chunks' and those of the objects drawn as models; where there is no sky, only
   * those a model calls so itself (a cave's `dun_light` is none), and in a dark cavern what lights it (light-sources.ts
   * `caveLight`). The same list while they stay.
   */
  private lightSources(place: Place, cavern: boolean): readonly THREE.Mesh[] {
    const all = [...this.chunks.glowList(), ...this.actors.glows()].filter((m) => m.userData.said || (cavern ? m.userData.cave : underSky(place) && m.userData.glow));
    if (all.length !== this.lights.length || all.some((m, i) => m !== this.lights[i])) this.lights = all;
    return this.lights;
  }

  /**
   * A model that carries its textures: the glTF with DS materials under the area light's lights. The DS draws them
   * with Simple3D, which keeps their materials' own colours (signposts, field effects, the Distortion World's and
   * the gyms' pieces); `global`: a model in a billboard's place takes the area light's. `whole`:
   * the cutaway leaves it whole, as it does a billboard (a signpost).
   */
  async modelObject(modelId: Id, source: MaterialSource = 'own', fades: readonly TextureAnimation[] = [], whole = false): Promise<THREE.Object3D> {
    const { scene } = await this.assets.model(need(this.reg.models, modelId, 'model').gltf);
    const root = scene.clone(true);
    root.updateMatrixWorld(true);
    const template = this.lightTemplate;
    const view = this.viewToWorld();
    for (const mesh of meshesOf(root)) {
      const src = singleMaterial(mesh, modelId);
      const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      // A billboard node's normals turn with it to the camera (G3D SBC BB: lit in view space by its local normals).
      let node: THREE.Object3D | null = mesh;
      while (node && !nodeBillboard(node)) node = node.parent;
      const world = node ? billboardMatrix(mesh.matrixWorld, nodeBillboard(node)!, view) : mesh.matrixWorld;
      const lit = lightMesh(src, geometry, world, template, view, source);
      if (lit) mesh.userData.lit = lit;
      mesh.geometry = geometry;
      mesh.material = await this.materials.convert(src, undefined, 'color' in geometry.attributes, fades, undefined, whole);
      const glow = said(src).glow;
      if (glow) Object.assign(mesh.userData, { glow, said: true });
    }
    withTranslucentParts(root);
    faceCameraNodes(root);
    this.relit(root, template);
    return root;
  }

  // ---------- camera ----------

  private setCamera(rec: CameraRecord): void {
    if (this.cameraRecord?.id === rec.id) return;
    this.cameraRecord = rec;
    this.camera = rec.projection === 'perspective' ? new THREE.PerspectiveCamera() : new THREE.OrthographicCamera();
    this.camera.near = rec.near;
    this.applyProjection();
  }

  /**
   * The DS camera's framing, widened to the view: the DS's 192 rows span its FOV, so a view `viewHeight`
   * DS px high spans `viewHeight / 192` times its tangent (same centre, same DS px size at the target).
   */
  private applyProjection(): void {
    const rec = this.cameraRecord;
    if (!rec) return;
    this.camera.zoom = 1;
    this.camera.far = rec.far * (this.farther ? FARTHER : 1);
    const tanV = Math.tan((rec.fovY / 2) * DEG) * (this.viewHeight / 192);
    if (this.camera instanceof THREE.PerspectiveCamera) {
      this.camera.fov = (2 * Math.atan(tanV)) / DEG;
      this.camera.aspect = this.aspect;
    } else {
      const h = tanV * rec.distance;
      const w = h * this.aspect;
      Object.assign(this.camera, { left: -w, right: w, top: h, bottom: -h });
    }
    this.camera.updateProjectionMatrix();
    this.baseReach = this.reach = groundReach(this.camera, rec);
    if (this.camera instanceof THREE.PerspectiveCamera) this.dsFov = this.camera.fov;
  }

  /** How far out a place lies in the DS's 16×12 tiles and in this view: 0 in the middle, 1 on the edge of the picture. */
  reachOf(at: THREE.Vector3): { ds: number; view: number } {
    const rec = this.cameraRecord!;
    const tan = Math.tan((rec.fovY / 2) * DEG);
    const [w, h] = [tan * rec.distance * DS_ASPECT, tan * rec.distance];
    const ds = rec.projection === 'perspective' ? new THREE.PerspectiveCamera(rec.fovY, DS_ASPECT) : new THREE.OrthographicCamera(-w, w, h, -h);
    cameraOffset(rec, ds.position, this.dsTarget.zoom).add(this.dsTarget.at);
    ds.quaternion.copy(viewToWorld(rec));
    ds.updateMatrixWorld();
    const [a, b] = [ds, this.camera].map((c) => at.clone().project(c));
    return { ds: Math.max(Math.abs(a!.x), Math.abs(a!.y)), view: Math.max(Math.abs(b!.x), Math.abs(b!.y)) };
  }

  /**
   * FieldView.cameraFov, as a magnification of the placed view: the DS's change of its own FOV, for a wider view and the
   * angled camera alike. The chunk reach and the zone's bounds stay those of the full view, which it pulls back to.
   */
  private magnify(degrees: number): void {
    const half = this.cameraRecord!.fovY / 2;
    const zoom = Math.tan(half * DEG) / Math.tan((half + degrees / 2) * DEG);
    if (this.camera.zoom === zoom) return;
    this.camera.zoom = zoom;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Follows the enhanced config. Its look is drawn once its code (loaded on first use) and its programs are there; until
   * then the one before stays. The DS look drops the pipeline and its camera.
   */
  private syncEnhanced(): void {
    const config = enhancedVisuals();
    if (config !== this.wantedConfig) {
      const before = this.wantedConfig;
      this.wantedConfig = config;
      // The night's lights read the chunks' light sources, found only while a config is on: build the chunks again.
      if (!this.everyLook && ((lightsLamps(config) && !lightsLamps(before)) || (config?.caves && !before?.caves))) this.chunks.clear();
    }
    if (config === this.enhancedConfig || (config && !this.lookReady(config))) return;
    // The DS camera again: rebuilt from its record on this frame.
    if ((this.enhancedConfig?.camera ?? 'off') !== 'off' && (config?.camera ?? 'off') === 'off') {
      this.cameraRecord = null;
      this.enhancedCamera = false;
    }
    this.enhancedConfig = config;
    this.reach = this.baseReach;
    if (!config) {
      if (this.everyLook) {
        this.enhanced?.dropShadows();
        this.parked = this.enhanced ?? this.parked;
      } else this.enhanced?.dispose();
      this.enhanced = null;
      return;
    }
    this.enhanced ??= this.parked;
    this.parked = null;
    if (this.enhanced) return this.enhanced.setConfig(config);
    this.enhanced = new this.pipeline!.EnhancedPipeline(this.renderer, config);
    const buffer = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.enhanced.setSize(buffer.x, buffer.y, this.dsPixel);
  }

  private lookReady(config: EnhancedConfig): boolean {
    const { pipeline } = this;
    if (pipeline) {
      const key = JSON.stringify(config);
      this.programs.ask(key, () => pipeline.enhancedPrograms(this.renderer, config));
      return this.programs.ready(key);
    }
    if (this.pipelineLoading) return false;
    this.pipelineLoading = true;
    // A dropped connection gets a second try (as app chunk.ts).
    const load = () => import('./enhanced/pipeline.ts');
    void load()
      .catch(load)
      .then((module) => (this.pipeline = module))
      .catch(this.failed('enhanced visuals'));
    return false;
  }

  /**
   * The clock's effects on the scene: the light template (switched, not blended, when the clock passes a
   * template's end or the weather changes it: every lit mesh is relit) and the shadow look. The lights turn with
   * the Distortion World's camera, so its turns relight too.
   */
  private updateClock(view: FieldView): void {
    // The weather's own light, or the area's.
    const light = need(this.reg.lights, need(this.reg.weathers, view.weather, 'weather').light ?? this.area!.light, 'light');
    const { template, index } = lightAt(light, view.clock.seconds);
    const key = `${light.id}#${index}${view.distortion ? `@${this.fieldCamera!.angle.join()}` : ''}`;
    if (key !== this.lightKey) {
      const relit = this.lightKey !== '';
      this.lightKey = key;
      this.lightTemplate = template;
      this.billboardColor.setRGB(...billboardLight(template));
      if (relit) {
        relight(this.scene, template, this.viewToWorld());
        // The shadow model is not in the scene; its clones under the actors share its geometry (sharedLightClone).
        if (this.actors.shadowModel) relight(this.actors.shadowModel, template, this.viewToWorld());
      }
    }
    this.actors.easeShadow(view.clock.period);
  }

  /** Rotation from view space to world space for the current camera preset (it only translates in the field). */
  viewToWorld(): THREE.Quaternion {
    return viewToWorld(this.fieldCamera!);
  }

  /** The built chunk over a tile, null while it builds, undefined where there is none. */
  private readonly chunkAt = (x: number, z: number): THREE.Group | null | undefined => {
    const cell = this.grid!.chunkAt(x, z)?.cell;
    return cell === undefined ? undefined : (this.chunks.byCell.get(cell)?.group ?? null);
  };

  /** The angled camera's pitch: its low one, or nearer the DS's as the place asks for it (camera-rise.ts). A camera region's angle is its author's. */
  private angledPitch(view: FieldView, alpha: number): number {
    const ds = this.cameraRecord!.angle[0];
    const low = angledPitch(ds);
    // The place is looked at with the zone's own camera, so a blend to a region's does not work it out anew each frame.
    const { angle: [own], distance } = this.fieldCamera!;
    const place = { grid: this.grid!, chunkAt: this.chunkAt, lens: { low: -angledPitch(own), ds: -own, distance: distance / FOV_SCALE }, town: need(this.reg.zones, view.zone, 'zone').mapType === 'town' };
    const rise = this.cameraRise.at(new THREE.Vector3(...view.camera.cur), this.state.tick, alpha, view.loads, place) * (1 - this.cameraRegions.share);
    return low + (ds - low) * rise;
  }

  /** Whom the angled camera's cutaway opens for: the player, and who else it hides from a DS camera that looks at `target` (sight.ts). */
  private holes(target: THREE.Vector3, zoom: number): Hole[] {
    const rec = this.cameraRecord!;
    const eye = (at: THREE.Vector3, turn: THREE.Quaternion) => ({ at, up: new THREE.Vector3(0, 1, 0).applyQuaternion(turn), facing: new THREE.Vector3(0, 0, 1).applyQuaternion(turn) });
    const ds = eye(cameraOffset(rec, new THREE.Vector3(), zoom).add(target), viewToWorld(rec));
    const angled = eye(this.camera.position, this.camera.quaternion);
    const others = this.sight.holes(this.actors.others, this.state.tick, { middle: target, player: this.actors.player, ds, angled, chunkAt: this.chunkAt });
    return this.actors.player ? [{ ...this.actors.player, open: 1 }, ...others] : others;
  }

  /** How far the camera's target moves so that a view larger than the DS's stays on the map (camera-hold.ts). `angled`: the angled camera's pitch. */
  private viewShift(aim: THREE.Vector3, above: number, angled: number | null, far: boolean): THREE.Vector3 {
    const { angle, distance, fovY } = this.cameraRecord!;
    // The map's edges are straight ahead and to the sides of the games' own cameras, which all look north.
    if (angle[1]) return new THREE.Vector3();
    const scale = angled === null ? 1 : FOV_SCALE;
    const lens = { pitch: -(angled ?? angle[0]), distance: distance / scale, tan: Math.tan((fovY / 2) * DEG) * scale, width: this.viewHeight * this.aspect, height: this.viewHeight, above, far };
    const { x, z } = this.cameraHold.at(aim, lens, this.grid!, this.chunks.landIn, this.chunks.partCells);
    return new THREE.Vector3(x, 0, z);
  }

  private placeCamera(target: THREE.Vector3, zoom = 0): void {
    const rec = this.cameraRecord!;
    cameraOffset(rec, this.camera.position, zoom).add(target);
    this.camera.lookAt(target);
    if (rec.angle[2]) this.camera.rotateZ(rec.angle[2] * DEG);
    this.cameraTarget.copy(target);
  }

  /**
   * Photo mode: `camera`, as the game placed it, turned and moved to the player's view (photo.ts), which is brought inside
   * what the land allows first. The point it turns about is where the game's camera looks, at the height of `aim`.
   */
  private placePhoto(mode: PhotoMode, aim: THREE.Vector3, target: THREE.Vector3, place: Place): void {
    const { camera } = this;
    const rec = this.cameraRecord!;
    const forward = camera.getWorldDirection(new THREE.Vector3());
    const about = camera.position.clone().addScaledVector(forward, (aim.y - camera.position.y) / forward.y);
    const distance = camera.position.distanceTo(about);
    const perspective = camera instanceof THREE.PerspectiveCamera;
    const lens: Lens = { perspective, distance, tan: perspective ? Math.tan((camera.fov / 2) * DEG) : camera.top / distance, aspect: this.aspect, far: rec.far * 1.8 };
    const own: PhotoView = { turn: 0, tilt: Math.asin(-forward.y) / DEG, zoom: 1, right: 0, away: 0 };
    mode.own = own;
    mode.view ??= own;
    const checked = JSON.stringify([mode.view, lens, about, this.stats.chunkBuilds]);
    if (checked !== this.photoChecked) {
      const land = ({ from, along }: Ray) => showsLand({ from: [from[0] + about.x, from[1] + about.y, from[2] + about.z], along }, about.y, lens.far, this.chunkAt);
      const limits = underSky(place) ? PHOTO_LIMITS.outside : PHOTO_LIMITS.inside;
      const ground = { lens, land, ...limits };
      // A platform in the open (Spear Pillar) has a backdrop where its land ends.
      const most = this.weather.under() ? 1 : limits.empty;
      mode.view = allowedView(mode.view, ground, Math.min(most, emptyPart(own, ground, 1).share));
      this.photoChecked = JSON.stringify([mode.view, lens, about, this.stats.chunkBuilds]);
    }
    const view = mode.view;
    const middle = about.clone();
    const at = photoAim(view);
    about.x += at.x;
    about.z += at.z;
    camera.position.set(0, Math.sin(view.tilt * DEG) * distance, Math.cos(view.tilt * DEG) * distance).applyAxisAngle(new THREE.Vector3(0, 1, 0), view.turn * DEG).add(about);
    camera.lookAt(about);
    camera.far = lens.far;
    camera.zoom = view.zoom;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const r = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const p = groundAt(view, lens, x, y);
      if (!p) continue;
      p.x += middle.x - target.x;
      p.z += middle.z - target.z;
      r.minX = Math.min(r.minX, p.x);
      r.maxX = Math.max(r.maxX, p.x);
      r.minZ = Math.min(r.minZ, p.z);
      r.maxZ = Math.max(r.maxZ, p.z);
    }
    this.reach = r;
  }

  /** The camera's last target (the ground plane the touch picks on: ov5_GetPositionFromTouchCoordinates). */
  private readonly cameraTarget = new THREE.Vector3();

  // ---------- FieldRenderer ----------

  tileAt(x: number, y: number): { x: number; z: number } | null {
    if (!this.cameraRecord) return null;
    const el = this.renderer.domElement;
    const ndc = new THREE.Vector2((x / el.clientWidth) * 2 - 1, 1 - (y / el.clientHeight) * 2);
    this.camera.updateMatrixWorld();
    const near = new THREE.Vector3(ndc.x, ndc.y, -1).unproject(this.camera);
    const far = new THREE.Vector3(ndc.x, ndc.y, 1).unproject(this.camera);
    const h = this.cameraTarget.y;
    if ((near.y - h) * (far.y - h) > 0) return null;
    const p = near.lerp(far, (near.y - h) / (near.y - far.y));
    const tx = Math.floor(p.x / TILE);
    const tz = Math.floor(p.z / TILE);
    return tx < 0 || tz < 0 ? null : { x: tx, z: tz };
  }

  screenOf(x: number, z: number): { x: number; y: number } | null {
    if (!this.cameraRecord) return null;
    const el = this.renderer.domElement;
    this.camera.updateMatrixWorld();
    const p = new THREE.Vector3(x * TILE + TILE / 2, this.cameraTarget.y, z * TILE + TILE / 2).project(this.camera);
    return { x: ((p.x + 1) / 2) * el.clientWidth, y: ((1 - p.y) / 2) * el.clientHeight };
  }

  render(alpha: number, repeat = false): void {
    // A chunk, sprite or model that failed to load stops rendering loudly instead of leaving holes.
    if (this.failure) throw this.failure;
    const t0 = performance.now();
    this.syncEnhanced();
    // The world moves only in a tick: a frame without one sees the same view, and may not need to draw it at all.
    const view = (repeat && this.lastView) || this.world.view();
    this.lastView = view;
    if (repeat && this.programs.ready() && this.repeatsPicture(view, alpha)) return;
    this.programs.work((this.world.fadeState()?.alpha ?? 0) >= 1);
    if (view.matrix !== this.matrix) {
      this.chunks.clear();
      this.matrix = view.matrix;
    }
    const zone = need(this.reg.zones, view.zone, 'zone');
    if (view.loads !== this.loads) {
      this.actors.clear();
      this.sight.clear();
      this.loads = view.loads;
      this.pruneCheck = true;
      const area = need(this.reg.areas, view.area, 'area');
      if (this.area && this.area.id !== area.id) this.chunks.clear();
      this.area = area;
      this.effects.clear();
      this.enhanced?.reset();
      this.grid = new MapGrid(this.reg, need(this.reg.matrices, view.matrix, 'matrix'), gridOffset(this.reg, view.zone));
      void this.actors.loadShadow().catch(this.failed('the shadow model'));
    }
    if (this.grid?.matrix.id !== view.matrix) this.grid = new MapGrid(this.reg, need(this.reg.matrices, view.matrix, 'matrix'), gridOffset(this.reg, view.zone));
    const dw = view.distortion;
    if (dw) {
      // The Distortion World's own camera (its angles move every tick: only a new record id rebuilds the camera).
      const rec = distortionCamera(dw, zone.id.endsWith(':MAP_HEADER_DISTORTION_WORLD_GIRATINA_ROOM'), alpha);
      if (this.cameraRecord?.id === rec.id) this.cameraRecord = rec;
      else this.setCamera(rec);
      this.fieldCamera = rec;
      const tables = [...this.reg.newGame.values()][0]?.distortionWorld;
      if (!tables) throw new Error('render: a Distortion World room without NewGame.distortionWorld');
      this.dwSky ??= new DistortionSky(tables.sky, (ref) => this.assets.texture(ref), (what) => this.failed(what));
      const r = dw.roll;
      this.playerRoll = r.prev + ((((r.cur - r.prev + 540) % 360) - 180) * alpha);
      this.dwProps ??= new DistortionProps(this.scene, tables, (id) => this.animatedModel(id), (what) => this.failed(what));
    } else {
      // The Vista Lighthouse binoculars' own camera replaces the zone's while it is up; otherwise the zone's camera
      // regions pick the camera for the player's tile (one record id while one blends: its numbers change each frame).
      this.fieldCamera = view.viewCamera?.camera ?? need(this.reg.cameras, zone.camera, 'camera');
      let rec = view.viewCamera ? this.fieldCamera : this.cameraRegions.camera(zone, this.reg.cameras, this.state.player, this.state.tick + alpha, view.loads, this.calm.matches);
      const clip = view.features?.clip;
      if (clip) {
        const now = this.cameraRecord;
        const same = now?.id === rec.id && now.near === clip.near && now.far === clip.far;
        rec = same ? now : { ...rec, ...clip };
      }
      if (this.cameraRecord?.id === rec.id && this.cameraRecord !== rec) {
        this.cameraRecord = rec;
        this.camera.near = rec.near;
        this.applyProjection();
      } else this.setCamera(rec);
      this.playerRoll = 0;
    }
    this.updateClock(view);
    if (view.storyScene?.kind === 'dw-warp') {
      const pass = this.dwWarp.pose(view.storyScene.tick, this.aspect);
      if (!pass) return;
      this.fullScene(pass);
      this.drawFade(0x000000, warpFade(view.storyScene.tick));
      return;
    }
    const story = view.storyScene;
    const cast = story?.kind.startsWith('legend') ? this.legends : this.stories;
    if (story && !storyOnField(story)) {
      const pass = cast.pose(story, this.aspect, this.lightTemplate);
      if (!pass) return;
      this.fullScene(pass);
      cast.feedback(this.renderer, story);
      const white = story.brightness >= 0;
      this.drawFade(white ? 0xffffff : 0x000000, this.storyFlash.fade(white ? 'white' : 'black', Math.abs(story.brightness) / 16));
      return;
    }
    if (view.shipScene) {
      const pass = this.ships.pose(view.shipScene, this.aspect, this.lightTemplate);
      if (!pass) return;
      this.fullScene(pass);
      this.drawFade(0x000000, shipFade(view.shipScene.tick, view.shipScene.frames));
      return;
    }
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    let query: WebGLQuery | null = null;
    if (this.debug.syncTiming) {
      this.gpuQueries ??= { ext: gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null, pending: [] };
      if (this.gpuQueries.ext) {
        query = gl.createQuery()!;
        gl.beginQuery(this.gpuQueries.ext.TIME_ELAPSED_EXT, query);
      }
    }
    const target = view.viewCamera ? new THREE.Vector3(...view.viewCamera.target) : lerp3(view.camera.prev, view.camera.cur, alpha);
    // Enhanced visuals stay out of the Distortion World (its own camera and sky) and the binoculars' view.
    const enhanced = dw || view.viewCamera ? null : this.enhanced;
    const weather = need(this.reg.weathers, view.weather, 'weather');
    const place = placeOf(zone, need(this.reg.lights, this.area!.light, 'light'), weather);
    const dsPitch = this.cameraRecord!.angle[0];
    const farther = (this.viewHeight > 192 || this.aspect > DS_ASPECT) && underSky(place) && !dw && !view.viewCamera;
    if (farther !== this.farther) {
      this.farther = farther;
      this.applyProjection();
    }
    const angled = !!enhanced && this.enhancedConfig!.camera !== 'off' && underSky(place) && this.camera instanceof THREE.PerspectiveCamera;
    const pitch = angled ? this.angledPitch(view, alpha) : dsPitch;
    const aim = target.clone().add(new THREE.Vector3(...view.cameraOffset));
    const held = !zone.cameraBounds && !dw && !view.viewCamera ? endsHeld(place, need(this.reg.weathers, zone.weather, 'weather'), roomCamera()) : null;
    // A foggy cave's far edge is lost in its fog, and so would a player be who walked on towards it.
    const shift = held ? this.viewShift(aim, view.cameraOffset[1], angled ? pitch : null, !angled && underSky(place)) : new THREE.Vector3();
    if (held === 'sides') shift.z = 0;
    aim.add(shift);
    this.chunks.update(view, target.clone().add(shift));
    this.chunks.updateFloors(dw?.floors ?? [], this.area!);
    this.dwProps?.update(dw?.props ?? [], view.loads, alpha);
    this.chunks.updateDoors(view.doors ?? [], alpha);
    this.chunks.updateLoops(alpha, view.clock.period);
    this.chunks.updatePosed(view.features?.propPoses);
    this.chunks.updateElevators(view.elevatorLights);
    this.updateLift(view);
    this.featureModels.update(view.features, view.loads, alpha);
    this.worldProps.update(view.props ? { models: view.props } : undefined, view.loads, alpha);
    this.chunks.updateHealMachine(view.healMachine);
    this.magnify(0);
    this.placeCamera(aim, view.cameraDistance ?? 0);
    // A zone's bounds keep the view on its tiles (Zone.cameraBounds): the target moves so the view stays inside them.
    if (zone.cameraBounds && !dw && !view.viewCamera) {
      keepInBounds(this.camera, aim, zone.cameraBounds);
      this.placeCamera(aim, view.cameraDistance ?? 0);
    }
    // Under the DS's circle of dark a cave stays the DS's, until Flash opens it.
    const lit = !!this.enhancedConfig?.caves && isCavern(zone, place) && (!view.darkness || !!view.darkness.opening);
    if (enhanced) {
      const velocity = new THREE.Vector3(...view.camera.cur).sub(new THREE.Vector3(...view.camera.prev));
      const r = enhanced.placeCamera(this.camera, this.cameraRecord!, pitch, aim, velocity, this.dsFov, view.cameraDistance ?? 0, place);
      // Back to the DS camera (a cave, a building, the switch off): its own projection and far plane again.
      if (!r && this.enhancedCamera) {
        this.applyProjection();
      }
      this.enhancedCamera = !!r;
      const b = this.baseReach;
      this.reach = r ? { minX: Math.min(b.minX, r.minX), maxX: Math.max(b.maxX, r.maxX), minZ: Math.min(b.minZ, r.minZ), maxZ: Math.max(b.maxZ, r.maxZ) } : b;
    }
    const photo = dw || view.viewCamera ? null : photoMode();
    if (photo) this.placePhoto(photo, aim, target, place);
    else if (this.photo && !this.enhancedCamera) {
      // The angled camera has set its own lens again.
      this.applyProjection();
    }
    this.photo = !!photo;
    setBedShift(photo ? photo.view!.tilt : this.enhancedCamera ? pitch : dsPitch, dsPitch, photo?.view!.turn);
    if (view.cameraFov) this.magnify(view.cameraFov.prev + (view.cameraFov.cur - view.cameraFov.prev) * alpha);
    this.dsTarget = { at: target.clone().add(new THREE.Vector3(...view.cameraOffset)), zoom: view.cameraDistance ?? 0 };
    this.stats.actors = this.actors.draw(view, alpha);
    if (enhanced) enhanced.castShadows(this.scene, this.actors.casters(), view.clock.seconds, place, this.weather.overGround().fair, (x, z, y) => this.grid!.heightAt(x, z, y));
    else this.enhanced?.dropShadows();
    this.effects.update(view.effects.filter((e) => e.leaver === undefined || this.actors.leavers.has(e.leaver)), alpha, this.billboardColor, this.camera, view.actors.filter((a) => a.sink && a.localId !== LOCALID_PLAYER).map((a) => a.cur));
    this.syncActiveMaterials();
    this.materials.animate(this.state.tick, this.debug.heldTextureAnimations, this.posedAnimations(view.features?.propPoses), this.stoppedAnimations(view.features?.stoppedProps), this.activeMaterials);
    if (weather.pending?.length) this.reportOnce(`weather:${weather.id}`, 'render:weather', `${weather.id}: ${weather.pending.join(', ')} not decoded`);
    // A map feature's fog (Hearthome Gym's FogManager) replaces the weather's; Ecruteak Gym's leaves the characters clear, Hearthome's their '!'.
    actorsFogged(!view.features?.clearActors, !view.features?.clearActors && !view.features?.clearMarks);
    // The Distortion World's fog (InitFog) fades the far field into its sky; its edges are dark gray (InitEdgeColors).
    // The weather tasks move their particles with the camera target (ov5_021D7028).
    const rec = this.cameraRecord!;
    this.weather.update(weather, view.darkness, view.lightning ?? 0, this.state.tick, view.loads, { x: aim.x, z: aim.z, ...weatherCameraScale(rec.fovY, rec.distance + (view.cameraDistance ?? 0)) }, alpha);
    this.stats.weather = this.weather.stats();
    this.stats.camera = { id: rec.id, distance: rec.distance, pitch: rec.angle[0], fovY: rec.fovY, zoom: this.camera.zoom };
    const fog = view.features?.fog ?? this.weather.fog();
    const backdrop = this.weather.under() && !(this.enhancedCamera && underSky(place));
    if (dw) this.composite.configure(DISTORTION_FOG, false, { edges: this.debug.edges, ids: this.debug.polygonIds }, true);
    // A weather BG behind the field (CLEAR_8, CLEAR_13) shows through its clear rear plane. Past the land under the sky the
    // angled camera sees the hour's sky instead: that haze is white, at night too, and never in the DS's picture.
    else this.composite.configure(fog && enhanced ? enhanced.woodsFog(fog, place, view.clock.seconds) : fog, zone.mapType !== 'outdoors' && zone.mapType !== 'town', { edges: this.debug.edges, ids: this.debug.polygonIds }, backdrop);
    // The sprites alone (a test's picture) stand on black.
    this.composite.rear(enhanced && this.enhancedCamera && !this.debug.spritesOnly ? enhanced.sky(view.clock.seconds, this.weather.overGround().rain) : [0, 0, 0]);
    // The angled camera's fog reads linear view depth; at the target it is the DS camera's (composite.ts LinearFog). A
    // zone's fog camera (Zone.fogCamera): the fog is that camera's at the same distance from the target, whatever draws.
    const fogCamera = zone.fogCamera && !dw ? need(this.reg.cameras, zone.fogCamera, 'camera') : null;
    if (fogCamera || photo || farther || this.enhancedCamera) {
      this.camera.updateMatrixWorld();
      const depth = -aim.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
      const ds = fogCamera ?? rec;
      // A weather's layer behind the land: its fog is the DS's picture's, and no more of it past that.
      const past = fogCamera || !this.weather.under() ? {}
        : photo || this.enhancedCamera ? { reach: topDepth(rec.distance + (view.cameraDistance ?? 0), rec.angle[0], rec.fovY) }
        : { above: { tall: this.viewHeight / 192 / this.camera.zoom, half: Math.tan((rec.fovY / 2) * DEG), down: Math.tan(-rec.angle[0] * DEG) } };
      this.composite.linearFog({ near: this.camera.near, far: this.camera.far, dsNear: ds.near, dsFar: ds.far, shift: ds.distance + (view.cameraDistance ?? 0) - depth, flat: !!photo && !(this.camera instanceof THREE.PerspectiveCamera), bareRear: !fogCamera && (!underSky(place) || this.weather.under()), ...past });
    }

    // The 3D field into colour + polygon ID/fog flag + depth, then edge marking and fog to the screen,
    // then the 2D layers (weather, darkness). The app draws the world's fade over the field and the boxes on it.
    for (const c of this.chunks.byCell.values()) if (c.group) c.group.visible = !this.debug.spritesOnly;
    // The angled camera sees through what stands between it and a character (cutaway.ts).
    const holes = this.enhancedCamera && !photo && !this.debug.spritesOnly ? this.holes(target.clone().add(new THREE.Vector3(...view.cameraOffset)), view.cameraDistance ?? 0) : [];
    const as = this.fieldAs(view, holes);
    if (!this.debug.kept || as.length !== this.drawnAs.length || as.some((v, i) => v !== this.drawnAs[i])) {
      clearFieldTarget(this.renderer, this.composite.target);
      this.renderer.render(this.scene, this.camera);
      if (holes.length) this.cutaway.draw(this.renderer, this.scene, this.camera as THREE.PerspectiveCamera, this.composite.target, holes);
      this.drawnAs = as;
    }
    // Enhanced post: the composite goes to the pipeline's buffer, which draws it to the screen with its effects.
    const post = enhanced && needsPost(this.enhancedConfig!) ? enhanced : null;
    if (post) {
      this.composite.clearAlpha();
      post.begin();
    }
    else this.renderer.setRenderTarget(null);
    this.renderer.clear();
    if (dw) this.dwSky!.draw(this.renderer, dw.sky, this.viewHeight * this.aspect, this.viewHeight);
    else if (backdrop) this.weather.drawUnder(this.renderer);
    this.composite.wobble((view.wobble ?? 0) / (192 * this.aspect));
    this.composite.draw(this.renderer);
    if (story) {
      const pass = cast.pose(story, this.aspect, this.lightTemplate);
      if (pass) this.renderer.render(pass.scene, this.camera);
      cast.overlay(this.renderer, story, this.aspect, this.viewHeight);
    }
    if (post) {
      const player = view.actors.find((a) => a.localId === 255);
      post.finish({
        camera: this.camera,
        depth: this.composite.target.depthTexture!,
        seconds: view.clock.seconds,
        mapType: zone.mapType,
        place,
        cavern: lit,
        actorLight: this.billboardColor,
        weather: this.weather.overGround(),
        fog: !!fog,
        player: player ? lerp3(player.prev, player.cur, alpha) : null,
        target: aim,
        glows: lightsLamps(this.enhancedConfig) ? this.lightSources(place, lit) : [],
        ground: this.chunks.ground(),
        picture: this.composite.target.textures[0]!,
        field: this.composite.target.textures[1]!,
      });
    }
    if (this.weather.active() && this.debug.weather) this.weather.draw(this.renderer, !post?.lightsWoods(place), post?.cave, view.weatherLayerOff);
    if (story && story.brightness !== 0) {
      const white = story.brightness > 0;
      this.drawFade(white ? 0xffffff : 0x000000, this.storyFlash.fade(white ? 'white' : 'black', Math.abs(story.brightness) / 16));
    } else this.storyFlash.apply(0);
    // Sweet Scent's pink over the field (FieldView.tint).
    if (view.tint) {
      this.fadeMaterial.color.setRGB(...view.tint.color, THREE.SRGBColorSpace);
      this.fadeMaterial.opacity = view.tint.alpha;
      this.renderer.render(this.fadeScene, this.fadeCamera);
    }
    if (query) {
      const q = this.gpuQueries!;
      gl.endQuery(q.ext!.TIME_ELAPSED_EXT);
      q.pending.push(query);
      while (q.pending.length && gl.getQueryParameter(q.pending[0]!, gl.QUERY_RESULT_AVAILABLE)) {
        const done = q.pending.shift()!;
        if (!gl.getParameter(q.ext!.GPU_DISJOINT_EXT)) this.stats.gpuMs.push(Number(gl.getQueryParameter(done, gl.QUERY_RESULT)) / 1e6);
        gl.deleteQuery(done);
      }
      if (this.stats.gpuMs.length > 2048) this.stats.gpuMs.shift();
    }
    if (this.debug.syncTiming) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.pruneCaches();
    const s = this.stats;
    s.frames++;
    s.renderMs.push(performance.now() - t0);
    if (s.renderMs.length > 2048) s.renderMs.shift();
    s.chunks = [...this.chunks.byCell.values()].filter((c) => c.group).length;
    s.geometries = this.renderer.info.memory.geometries;
    s.textures = this.renderer.info.memory.textures;
    s.cachedModels = this.assets.sizes().models;
    s.enhanced = this.enhanced ? this.enhancedConfig : null;
    s.enhancedFrame = enhanced ? { angled: this.enhancedCamera, lamps: this.enhancedConfig!.lamps ? this.lightSources(place, lit).length : 0, quality: enhanced.quality } : null;
  }

  /** Rebuilds `activeMaterials` whenever `this.scene`'s top-level children change. */
  private syncActiveMaterials(): void {
    const children = this.scene.children;
    if (children.length === this.sceneChildren.length && children.every((c, i) => c === this.sceneChildren[i])) return;
    this.sceneChildren = [...children];
    this.activeMaterials.clear();
    collectTreeRefs(this.scene, this.activeMaterials, null);
  }

  /** True when no chunk, actor, effect, weather, cinematic, or cache load is in flight. */
  private idle(): boolean {
    if (this.chunks.busy() || this.actors.loading() || this.effects.pending() > 0 || this.weather.loading()) return false;
    if (this.lift && !this.lift.root) return false;
    if (this.featureModels.loading() || this.worldProps.loading()) return false;
    if (this.dwSky?.loading() || this.dwProps?.loading()) return false;
    if (this.ships.loading() || this.dwWarp.loading() || this.stories.loading() || this.legends.loading()) return false;
    if (this.assets.pending() || this.materials.pending()) return false;
    return true;
  }

  /**
   * Evicts unused LRU entries from `Materials`, `Chunks.converted`, `AssetCache`, and unconsumed `MapWorker.early`
   * bitmaps once idle. Only traverses the scene when caches exceed `CACHE_LIMITS` and either grew or a chunk/map dropped.
   */
  private pruneCaches(): void {
    if (!this.idle()) return;
    this.assets.pruneEarly();
    if (this.chunks.drops !== this.lastChunkDrops) {
      this.lastChunkDrops = this.chunks.drops;
      this.pruneCheck = true;
    }
    const sizes = this.assets.sizes();
    const matSize = this.materials.size;
    const over =
      sizes.textures > CACHE_LIMITS.textures ||
      sizes.gltfModels > CACHE_LIMITS.models ||
      sizes.rigs > CACHE_LIMITS.rigs ||
      matSize > CACHE_LIMITS.materials;
    if (!over) return;
    const grew =
      sizes.textures > this.lastCacheSizes.textures ||
      sizes.gltfModels > this.lastCacheSizes.models ||
      sizes.rigs > this.lastCacheSizes.rigs ||
      matSize > this.lastCacheSizes.materials;
    if (!this.pruneCheck && !grew) return;
    this.pruneCheck = false;
    const liveMaterials = new Set<THREE.Material>();
    const liveSources = new Set<TextureSource>();
    const liveGeometries = new Set<THREE.BufferGeometry>();
    const liveTextures = new Set<THREE.Texture>();
    collectTreeRefs(this.scene, liveMaterials, liveSources, liveGeometries, liveTextures);
    this.actors.liveRefs(liveSources, liveGeometries);
    this.chunks.liveSources(liveSources);
    this.effects.liveSources(liveSources);
    this.weather.liveSources(liveSources);
    this.dwSky?.liveSources(liveSources);
    this.ships.liveRefs(liveSources, liveGeometries);
    this.dwWarp.liveRefs(liveSources, liveGeometries);
    this.stories.liveRefs(liveSources, liveGeometries);
    this.legends.liveRefs(liveSources, liveGeometries);
    this.materials.liveSources(liveMaterials, liveSources);
    const evictedMaterials = this.materials.prune(liveMaterials, CACHE_LIMITS.materials, liveTextures);
    this.chunks.pruneConverted(evictedMaterials);
    const { evictedSources } = this.assets.prune(liveSources, liveGeometries, CACHE_LIMITS);
    if (evictedSources.size) {
      const staleMaterials = this.materials.pruneSources(liveMaterials, evictedSources, liveTextures);
      this.chunks.pruneConverted(staleMaterials);
    }
    const after = this.assets.sizes();
    this.lastCacheSizes = { textures: after.textures, models: after.gltfModels, rigs: after.rigs, materials: this.materials.size };
  }

  /**
   * What the field is drawn as this frame, in values that are the same as long as its picture is: while nothing moves, the
   * field's target keeps it, and only what the look adds to it (water, clouds, particles) is drawn again. Whatever this
   * misses waits for the next change at most: with something that moves by itself (`animates`) every frame is drawn.
   */
  private fieldAs(view: FieldView, holes: readonly Hole[]): unknown[] {
    // Never equal to itself: drawn every frame.
    const still = !animates(view) && !this.chunks.looping() ? true : NaN;
    return [
      still,
      ...this.camera.matrixWorld.elements, ...this.camera.projectionMatrix.elements,
      this.stats.chunkBuilds, this.scene.children.length, this.lightKey, this.enhancedConfig, this.materials.changes, this.debug.spritesOnly,
      ...this.actors.drawnAs, ...this.effects.drawnAs, ...this.worldProps.drawnAs, ...(this.enhanced?.shadowsDrawnAs ?? []),
      // Where they are is where the characters are.
      ...holes.map((h) => h.open),
    ];
  }

  /** Draws a scene in place of the whole field (the ships, Spear Pillar's, the Distortion World's warp), without fog. */
  private fullScene(pass: { scene: THREE.Scene; camera: THREE.Camera }): void {
    this.drawnAs = [];
    this.composite.configure(null, true);
    clearFieldTarget(this.renderer, this.composite.target);
    this.renderer.render(pass.scene, pass.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.clear();
    this.composite.draw(this.renderer);
  }

  /** A colour over the whole screen. */
  private drawFade(color: number, opacity: number): void {
    this.fadeMaterial.color.set(color);
    this.fadeMaterial.opacity = opacity;
    this.renderer.render(this.fadeScene, this.fadeCamera);
  }

  /**
   * A frame without a tick draws what the last one drew: the look has no effect of its own (the enhanced visuals run on
   * wall time), no scene loads under a closed screen (the ticks wait for it, and drawing is what loads it), and the
   * field is drawn at its last tick (`alpha` 1) or holds nothing that moves between two ticks. Whatever this misses at
   * worst moves at the DS's 30 Hz until the next tick redraws it.
   */
  private repeatsPicture(view: FieldView, alpha: number): boolean {
    if (this.enhancedConfig || view.storyScene || view.shipScene || view.tint || this.world.fadeState() || this.cameraRegions.blending) return false;
    if (alpha === 1) return true;
    return !this.chunks.looping() && stillBetweenTicks(view);
  }

  loading(): boolean {
    if (this.failure) throw this.failure;
    if (enhancedVisuals() !== this.enhancedConfig || !this.programs.ready()) return true;
    // Not yet rebuilt for the world's current map load (e.g. freshly mounted, or a warp just happened).
    const view = this.world.view();
    if (this.loads !== view.loads) return true;
    if (view.shipScene && !this.ships.ready()) return true;
    if (view.storyScene?.kind === 'dw-warp' && !this.dwWarp.ready()) return true;
    if (view.storyScene && view.storyScene.kind !== 'dw-warp') {
      const cast = view.storyScene.kind.startsWith('legend') ? this.legends : this.stories;
      if (!cast.ready() || cast.loading()) return true;
    }
    if (this.actors.loading() || this.effects.pending() > 0 || this.weather.loading()) return true;
    if (this.lift && !this.lift.root) return true;
    if (this.featureModels.loading() || this.worldProps.loading()) return true;
    if (this.dwSky?.loading() || this.dwProps?.loading()) return true;
    return this.chunks.loading() || (this.enhancedCamera && this.cameraRise.waits);
  }

  /**
   * `scale` is CSS px per DS px (the zoom); without it the DS view just fits (wide screens keep the DS
   * height, narrow ones the DS width). Either way the view is centred on the DS camera's target.
   */
  resize(width: number, height: number, pixelRatio: number, scale = Math.min(width / 256, height / 192)): void {
    if (!(scale > 0)) throw new Error(`render: bad view scale ${scale}`);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.aspect = width / height;
    this.viewHeight = height / scale;
    this.applyProjection();
    const buffer = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.dsPixel = buffer.y / this.viewHeight;
    this.composite.setSize(buffer.x, buffer.y, this.dsPixel);
    this.drawnAs = [];
    (this.enhanced ?? this.parked)?.setSize(buffer.x, buffer.y, this.dsPixel);
    this.weather.setSize(buffer.x / this.dsPixel, buffer.y / this.dsPixel);
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.restored);
    this.chunks.clear();
    this.actors.dispose();
    this.effects.clear();
    this.featureModels.dispose();
    this.worldProps.dispose();
    this.dwProps?.dispose();
    if (this.lift?.root) {
      this.scene.remove(this.lift.root);
      disposeGeometries(this.lift.root);
    }
    this.lift = null;
    if (this.gpuQueries?.pending.length) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      for (const q of this.gpuQueries.pending) gl.deleteQuery(q);
      this.gpuQueries.pending.length = 0;
    }
    this.ships.dispose();
    this.dwWarp.dispose();
    this.stories.dispose();
    this.legends.dispose();
    this.composite.dispose();
    this.cutaway.dispose();
    (this.enhanced ?? this.parked)?.dispose();
    this.weather.dispose();
    this.dwSky?.dispose();
    this.materials.dispose();
    disposeTree(this.scene);
    disposeTree(this.fadeScene);
    this.assets.dispose();
    // The canvas's renderer stays for the next Field (`rendererFor`); only this Field's scene lists go.
    this.renderer.renderLists.dispose();
  }
}

export const mountFieldRenderer: MountFieldRenderer = async (canvas, deps) => {
  const world = deps.world as OpenSinnohWorld;
  if (typeof world.view !== 'function') throw new Error('render: the world has no view() (needs @opensinnoh/world)');
  const field = new Field(canvas, world, deps.registries, deps.state, new AssetCache(deps.assets, new MapWorker(deps.assets)), deps.log, deps.everyLook ?? false);
  field.resize(canvas.clientWidth || 256, canvas.clientHeight || 192, globalThis.devicePixelRatio ?? 1);
  // Perf runs read frame timings and scene sizes here (the latest mounted renderer).
  (globalThis as { openSinnohRenderStats?: RenderStats }).openSinnohRenderStats = field.stats;
  (globalThis as { openSinnohRenderDebug?: RenderDebug }).openSinnohRenderDebug = field.debug;
  return field;
};
