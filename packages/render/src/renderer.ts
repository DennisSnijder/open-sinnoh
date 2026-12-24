import { StoryScenes } from './story-scenes.ts';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { Ships, shipFade } from './ships.ts';
import { DistortionWarp, warpFade } from './distortion/warp.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Id } from '@opensinnoh/core';
import type { Area, AssetRef, Camera as CameraRecord, DoorView, FieldRenderer, GameState, MountFieldRenderer, Prop, Registries, StubLog, TextureAnimation } from '@opensinnoh/contracts';
import { CHUNK_SIZE, MapGrid, gridOffset, type FieldView, type OpenSinnohWorld, type Vec3 } from '@opensinnoh/world';
import { Actors, lerp3, type DrawnActor } from './actors.ts';
import { AssetCache, disposeTree } from './assets.ts';
import { cardFoot, restCards } from './cards.ts';
import { billboardMatrix, faceCameraNodes, nodeBillboard } from './billboard.ts';
import { Composite, fieldOutputs } from './composite.ts';
import { cameraAllowed, enhancedVisuals, needsPost, type EnhancedConfig } from './enhanced/config.ts';
import { glowKind, type GlowKind } from './enhanced/light-sources.ts';
import { placeCutaway } from './cutaway.ts';
import type { EnhancedPipeline } from './enhanced/pipeline.ts';
import { FieldEffects } from './effects.ts';
import { FeatureModels } from './gyms/index.ts';
import { DISTORTION_FOG, DistortionProps, DistortionSky, distortionCamera } from './distortion/index.ts';
import { cameraOffset, DEG, groundReach, viewToWorld } from './camera.ts';
import { CameraRegions } from './camera-regions.ts';
import { keepInBounds } from './camera-bounds.ts';
import { WeatherOverlay, weatherCameraScale } from './weather.ts';
import { capFlash, FlashLimiter } from './flash.ts';
import { billboardLight, lightAt, type LightTemplate } from './lighting.ts';
import { lightMesh, meshesOf, relight, singleMaterial, type Lit } from './lit.ts';
import { Materials, patternAt, withTranslucentParts } from './materials.ts';
import { need } from './records.ts';

/** The DS screen is 256×192. Wider screens show more world; narrower ones keep the DS width. */
const DS_ASPECT = 4 / 3;
/** One tile is 16 world units; door placements are matched to tiles. */
const TILE = 16;
/** DS animation frames per second (joint animations play one frame per tick). */
const FRAME_RATE = 30;
/**
 * Chunks are built for the camera target's cell and its neighbours, and for the cell the target will
 * reach in this many ticks at its current speed (so a running or cycling player never sees a chunk
 * appear). Cells further than DROP_DISTANCE from both are disposed.
 */
const LOOKAHEAD_TICKS = 45;
const DROP_DISTANCE = 3;
/** Chunk builds in flight at once, nearest first (each build is a burst of main-thread work); the ones in view are not held back. */
const MAX_BUILDS = 2;
/**
 * A cell is in view when it comes within this far of the view's ground footprint (world units): a tall model just
 * past the footprint's edge still reaches into the view.
 */
const VIEW_MARGIN = 4 * TILE;

function setMap(material: THREE.MeshBasicMaterial, map: THREE.Texture | null): void {
  if (material.map === map) return;
  material.map = map;
  material.needsUpdate = true;
}

/** A door clip: poses the door at a frame (0..ticks-1, fractional between ticks). */
interface DoorClip {
  ticks: number;
  pose(frame: number): void;
}

/** A door prop (or a PC: `pc-on`/`pc-off`): kept out of the merged chunk geometry so its joints (or its pattern texture) can change. */
interface Door {
  tileX: number;
  tileZ: number;
  clips: Partial<Record<DoorView['anim'], DoorClip>>;
  playing: DoorClip | null;
  /** Back to the closed rest pose. */
  rest(): void;
}

/**
 * The elevator lights prop (`Prop.animations['elevator-up' | 'elevator-down']`): its own copies of the
 * materials the scroll names, offset while `FieldView.elevatorLights` plays and at rest otherwise.
 */
interface ElevatorLights {
  clips: Record<'up' | 'down', Extract<TextureAnimation, { kind: 'scroll' }>>;
  materials: THREE.MeshBasicMaterial[];
}

/** A prop playing its loop clips (DS BCA0 prop loops) from map load, on the simulation clock. */
interface LoopingProp {
  mixer: THREE.AnimationMixer;
  actions: { action: THREE.AnimationAction; ticks: number }[];
}

/**
 * The Pokémon Center machine's balls (decomp FieldTask_PlayHealingAnimation_Pokecenter: the mini ball prop
 * loaded at the machine's position + HEALING_MACHINE_ANIMATION_POKEBALL_OFFSETS), hidden until
 * `FieldView.healMachine` places them, and the machine's screen. Both play their `flash` one-shot at
 * `FieldView.healMachine.frame`.
 */
const HEAL_BALL_OFFSETS: Vec3[] = [-1, 0, 1].flatMap((z) => [-1, 1].map((x): Vec3 => [x * 4.5, 12, z * 4.5]));
interface HealPart { root: THREE.Object3D; ball: boolean; pose(frame: number | undefined): void }

interface ChunkEntry {
  cell: number;
  group: THREE.Group | null;
  doors: Door[];
  loops: LoopingProp[];
  healBalls: HealPart[];
  elevators: ElevatorLights[];
  cancelled: boolean;
  started: boolean;
}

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
  for (const m of [...(view.features?.models ?? []), ...(view.props ?? [])]) if (m.prev && !sameVec(m.prev, m.position)) return false;
  for (const a of view.actors) if (!sameVec(a.prev, a.cur)) return false;
  for (const a of view.previews) if (!sameVec(a.prev, a.cur)) return false;
  // An effect's frame, fade and bob follow its tick; between two ticks only its position moves.
  for (const e of view.effects) if (!sameVec(e.prev, e.cur)) return false;
  return true;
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
  camera: { id: Id; distance: number; pitch: number; fovY: number } | null;
}

/**
 * One WebGLRenderer per canvas, kept across remounts (a load or a reset mounts a new Field on the same canvas).
 * three.js keeps module-level placeholder textures that every renderer subscribes a dispose listener to, and
 * those are never disposed: each disposed renderer stayed reachable through them with all its programs and GL
 * state (heap and GL objects grew with every load). A kept renderer also reuses its compiled programs.
 */
const renderers = new WeakMap<HTMLCanvasElement, THREE.WebGLRenderer>();
function rendererFor(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  let r = renderers.get(canvas);
  if (!r) {
    r = new THREE.WebGLRenderer({ canvas, antialias: false });
    renderers.set(canvas, r);
  }
  return r;
}

class Field implements FieldRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly chunks = new Map<number, ChunkEntry>();
  /** The cells the view shows (`wantedCells` priority 0): `loading()` waits for these chunks, not the ones around them. */
  private viewCells = new Set<number>();
  /** Sprites already reported as not drawn (model objects without a model, missing poses). */
  private readonly undrawn = new Set<string>();
  /** The characters: sprites, shadows, reflections, emotes (actors.ts). */
  private readonly actors: Actors;
  private readonly fadeScene = new THREE.Scene();
  private readonly fadeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly fadeMaterial = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false });
  /** Reduce flashing (flash.ts): the story scenes' white brightness and the field's white fades are eased and capped. */
  private readonly storyFlash = new FlashLimiter();
  private readonly fadeFlash = new FlashLimiter();
  private readonly materials: Materials;
  /** Texture animations by model (`Model.animations`). */
  private readonly modelAnimations = new Map<Id, TextureAnimation[]>();
  private readonly composite = new Composite();
  private readonly weather: WeatherOverlay;
  private readonly effects: FieldEffects;
  /** Models the map's dynamic features place (gyms/). */
  private readonly featureModels: FeatureModels;
  /** Props the world draws itself (`FieldView.props`: the boat's ship and bridges). */
  private readonly worldProps: FeatureModels;
  private readonly ships: Ships;
  private readonly dwWarp: DistortionWarp;
  /**
   * The Distortion World (distortion/): its sky and props, made on the first frame in a room, and the floor below
   * the current one, drawn whole at its offset (decomp inactive floor).
   */
  private dwSky: DistortionSky | null = null;
  private dwProps: DistortionProps | null = null;
  /** The player sprite's roll this frame (degrees; the map object rotator), 0 outside the Distortion World. */
  playerRoll = 0;
  private readonly floors = new Map<Id, { groups: THREE.Group[]; pending: number; cancelled: boolean }>();
  private readonly stories: StoryScenes;
  grid: MapGrid | null = null;
  /** Device pixels per DS pixel. */
  private dsPixel = 1;
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = new THREE.PerspectiveCamera();
  private cameraRecord: CameraRecord | null = null;
  /**
   * The preset the field is built and lit for (view-space lights baked into vertex colours, cards rested toward it): the
   * zone's, the binoculars' or the Distortion World's. A camera region (`cameraRegions`) changes only `cameraRecord`,
   * so chunks built during its blend match the others.
   */
  private fieldCamera: CameraRecord | null = null;
  private readonly cameraRegions = new CameraRegions();
  private aspect = DS_ASPECT;
  /** The view's height in DS px (192 when the DS view just fits; more when zoomed out or on a narrow screen). */
  private viewHeight = 192;
  /** How far the view reaches on the ground from the camera target (world units, x and z), for chunk loading. */
  private reach = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  /** The DS camera's own reach and FOV (`applyProjection`); the enhanced camera reaches farther. */
  private baseReach = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  private dsFov = 0;
  /**
   * Enhanced visuals (enhanced/; prototype): the lazy pipeline once a config (`enhancedVisuals`) turns an effect on,
   * and the config it draws with. Null: the DS look, untouched.
   */
  private enhanced: EnhancedPipeline | null = null;
  /** The last frame's view (`render`). */
  private lastView: FieldView | null = null;
  private enhancedConfig: EnhancedConfig | null = null;
  private enhancedLoading = false;
  /** The enhanced camera replaced the DS camera's projection last frame. */
  enhancedCamera = false;
  private glows: { key: string; list: THREE.Mesh[] } = { key: '', list: [] };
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
  private lightTemplate: LightTemplate = { lights: [], diffuse: [0, 0, 0], ambient: [0, 0, 0], specular: [0, 0, 0], emission: [0, 0, 0] };
  private lightKey = '';
  /** The colour billboards take under `lightTemplate` (lighting.ts billboardLight). */
  readonly billboardColor = new THREE.Color(1, 1, 1);
  private loads = -1;
  /** The zone's platform lift prop, drawn at `FieldView.platformLift` (null while loading or absent). */
  private lift: { prop: Id; loads: number; root: THREE.Object3D | null } | null = null;
  private builds = 0;
  /** A chunk build that threw: `loading()` rethrows it, so a broken scene fails instead of loading forever. */
  private failure: Error | null = null;
  private disposed = false;
  readonly debug: RenderDebug = { spritesOnly: false, heldTextureAnimations: [], edges: true, polygonIds: false, weather: true, syncTiming: false };
  readonly stats: RenderStats = { frames: 0, renderMs: [], gpuMs: [], enhanced: null, enhancedFrame: null, chunks: 0, chunkBuilds: 0, doors: 0, doorsPosed: 0, geometries: 0, textures: 0, cachedModels: 0, actors: [], weather: [], camera: null };

  constructor(
    canvas: HTMLCanvasElement,
    private readonly world: OpenSinnohWorld,
    readonly reg: Registries,
    readonly state: GameState,
    readonly assets: AssetCache,
    private readonly log: StubLog,
  ) {
    this.renderer = rendererFor(canvas);
    // DS colour maths happens on display values: textures, vertex colours and lighting are not gamma-decoded.
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.autoClear = false;
    this.renderer.setClearColor(0x000000, 1);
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
    this.effects = new FieldEffects(this.scene, reg, assets, (id) => this.modelObject(id, true), log, (what) => this.failed(what));
    this.featureModels = new FeatureModels(this.scene, (prop) => this.loadLift(prop, this.area!), (id) => this.modelObject(id), (what) => this.failed(what));
    this.worldProps = new FeatureModels(this.scene, (prop) => this.loadLift(prop, this.area!), (id) => this.modelObject(id), (what) => this.failed(what));
    this.ships = new Ships(reg, assets, this.failed('ship cinematics'));
    this.dwWarp = new DistortionWarp(reg, assets, this.failed('DW warp'));
    this.stories = new StoryScenes(reg, assets, this.failed('story scenes'));
    this.weather = new WeatherOverlay((ref) => assets.texture(ref), (what) => this.failed(what));
    this.fadeScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.fadeMaterial));
    this.actors = new Actors(this);
  }

  /** The texture animations a map feature poses (`FeaturesView.propPoses`): each prop's model's own, at the pose's tick. */
  private posedAnimations(poses: { prop: Id; tick: number }[] | undefined): Map<Id, number> {
    const out = new Map<Id, number>();
    for (const { prop, tick } of poses ?? []) {
      const model = need(this.reg.props, prop, 'prop').model;
      for (const a of this.modelAnimations.get(model) ?? []) out.set(a.id, tick);
    }
    return out;
  }

  /** A rejection handler for a scene load: kept for `loading()` to rethrow, and rethrown here (unhandled = reported). */
  failed(what: string): (e: unknown) => never {
    return (e) => {
      this.failure ??= new Error(`render: ${what} failed to load: ${(e as Error).message}`, { cause: e });
      throw e;
    };
  }

  // ---------- map geometry ----------

  /** Chunk model + props, merged per material in chunk-local coordinates; doors stay separate objects. */
  private async buildChunk(chunkId: Id, area: Area, view: THREE.Quaternion, origin: THREE.Vector3, own: Area | null): Promise<{ group: THREE.Group; doors: Door[]; loops: LoopingProp[]; healBalls: HealPart[]; elevators: ElevatorLights[] }> {
    const chunk = need(this.reg.chunks, chunkId, 'chunk');
    const template = this.lightTemplate;
    const lightKey = this.lightKey;
    const parts: { geometry: THREE.BufferGeometry; material: THREE.Material; lit: Lit | null; glow: GlowKind | null }[] = [];
    // Texture cards (cards.ts) slide over the ground only under a perspective camera.
    const cards: { geometry: THREE.BufferGeometry; foot: THREE.Vector3 }[] = [];
    const camera = this.fieldCamera!;
    const viewDirection = cameraOffset(camera, new THREE.Vector3()).negate().normalize();
    const out = new THREE.Group();
    const doors: Door[] = [];
    const loops: LoopingProp[] = [];
    const healBalls: HealPart[] = [];
    const elevators: ElevatorLights[] = [];
    // Enhanced visuals' night glows (enhanced/): the light-source parts, found only with a config on, so the DS path
    // does no work. By the source material: one converted material can serve a light and a roof that share a texture
    // (Materials.convert keys by texture), and only the light glows.
    const glowing = !!enhancedVisuals();
    const machine = [...this.reg.newGame.values()][0]?.healMachine;
    const lifts = [...this.reg.newGame.values()][0]?.platformLiftProps;
    const boat = [...this.reg.newGame.values()][0]?.boat;
    // Platform lifts and the boat's props are drawn by the world's view (they move).
    const containment = [...this.reg.newGame.values()][0]?.containment;
    // The honey trees too: they shake (FieldView.props).
    const honeyTree = [...this.reg.newGame.values()][0]?.specialEncounters?.honeyTrees.prop;
    const liftProps = new Set<Id>([...(honeyTree ? [honeyTree] : []), ...(containment ? [containment.prop] : []),...(lifts ? [lifts.ironIsland, lifts.pokemonLeague] : []), ...(boat ? [boat.ship, ...boat.bridges, ...(boat.snowpointShip ? [boat.snowpointShip] : [])] : [])]);
    // The land takes the template's material colours outdoors (AreaLight_UseGlobalModelAttributes), its own indoors;
    // props always keep their own (map_prop.c draws them without NNS_G3dMdlUseGlb*).
    const indoor = need(this.reg.lights, area.light, 'light').indoor === true;
    const lit = (mesh: THREE.Mesh, geometry: THREE.BufferGeometry, world: THREE.Matrix4 | null, ownColours: boolean) => lightMesh(singleMaterial(mesh, 'model'), geometry, world, template, view, ownColours);
    /** Lit prop meshes keep their normals for a relight (`Lit`). */
    const litMesh = (mesh: THREE.Mesh, geometry: THREE.BufferGeometry) => {
      const l = lit(mesh, geometry, mesh.matrixWorld, true);
      if (l) mesh.userData.lit = l;
    };
    const add = async (modelId: Id, set: AssetRef | undefined, placement: THREE.Matrix4, once: boolean, ownColours: boolean, ownSet?: AssetRef) => {
      const ref = need(this.reg.models, modelId, 'model').gltf;
      const { scene: root } = await this.assets.model(ref);
      root.updateMatrixWorld(true);
      const meshes = meshesOf(root);
      for (const mesh of meshes) {
        const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
        const material = await this.materials.convert(singleMaterial(mesh, modelId), set, 'color' in geometry.attributes, this.modelAnimations.get(modelId), ownSet);
        geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(placement, mesh.matrixWorld));
        const src = singleMaterial(mesh, modelId);
        const glow = glowing ? glowKind(src.name, Materials.textureName(src)) : null;
        // A card is a whole prop model; one quad of a larger model belongs to that model's shape.
        const foot = camera.projection === 'perspective' && meshes.length === 1 ? cardFoot(geometry, material) : null;
        if (foot) cards.push({ geometry, foot });
        const l = lit(mesh, geometry, null, ownColours);
        parts.push({ geometry, material, lit: l, glow });
      }
      if (once) this.assets.copied(ref);
    };
    /** A prop drawn as its own object (doors, looping props): joints can move. */
    const animatedProp = async (prop: Prop, set: AssetRef | undefined, placement: THREE.Matrix4) => {
      const { scene, animations } = await this.assets.model(need(this.reg.models, prop.model, 'model').gltf);
      const root = scene.clone(true);
      placement.decompose(root.position, root.quaternion, root.scale);
      root.updateMatrixWorld(true);
      const meshes: { mesh: THREE.Mesh; src: THREE.Material }[] = [];
      for (const mesh of meshesOf(root)) {
        const src = singleMaterial(mesh, prop.model);
        const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
        litMesh(mesh, geometry);
        mesh.geometry = geometry;
        mesh.material = await this.materials.convert(src, set, 'color' in geometry.attributes, this.modelAnimations.get(prop.model));
        meshes.push({ mesh, src });
      }
      withTranslucentParts(root);
      out.add(root);
      return { root, animations, meshes, mixer: new THREE.AnimationMixer(root) };
    };
    const addLooping = async (prop: Prop, set: AssetRef | undefined, placement: THREE.Matrix4) => {
      const { animations, mixer } = await animatedProp(prop, set, placement);
      const actions = Object.values(prop.animations!)
        .filter((a) => a.loop)
        .map((a) => {
          const c = animations.find((x) => x.name === a.clip);
          if (!c) throw new Error(`render: prop ${prop.id} glTF has no clip ${a.clip}`);
          const action = mixer.clipAction(c);
          action.play();
          return { action, ticks: a.ticks };
        });
      loops.push({ mixer, actions });
    };
    const addDoor = async (prop: Prop, set: AssetRef | undefined, placement: THREE.Matrix4, position: THREE.Vector3) => {
      const { mixer, animations, meshes } = await animatedProp(prop, set, placement);
      const rests: (() => void)[] = [() => mixer.stopAllAction()];
      // Pattern clips swap the texture on this door's own copies of the materials that bind it.
      const patternTargets = new Map<string, { material: THREE.MeshBasicMaterial; src: THREE.Material }[]>();
      const targetsOf = (texture: string) => {
        let list = patternTargets.get(texture);
        if (list) return list;
        list = meshes
          .filter(({ src }) => Materials.textureName(src) === texture)
          .map(({ mesh, src }) => {
            const shared = mesh.material as THREE.MeshBasicMaterial;
            const material = fieldOutputs(shared.clone(), shared.userData.fieldOutput);
            mesh.material = material;
            rests.push(() => setMap(material, shared.map));
            return { material, src };
          });
        if (!list.length) throw new Error(`render: door ${prop.id} has no material binding its pattern texture ${texture}`);
        patternTargets.set(texture, list);
        return list;
      };
      const clip = async (use: DoorView['anim']): Promise<DoorClip> => {
        const a = prop.animations![use];
        if (!a) throw new Error(`render: door ${prop.id} has no ${use} animation`);
        const anim = this.reg.textureAnimations.get(a.clip as Id);
        if (anim) {
          if (anim.kind !== 'frames') throw new Error(`render: door ${prop.id} clip ${a.clip} is not a frames animation`);
          const targets = await Promise.all(targetsOf(anim.texture).map(async (t) => ({ material: t.material, frames: await this.materials.patternTextures(t.src, set, anim) })));
          return { ticks: a.ticks, pose: (frame) => targets.forEach((t) => setMap(t.material, t.frames[patternAt(anim.frames, Math.floor(frame))]!)) };
        }
        const c = animations.find((x) => x.name === a.clip);
        if (!c) throw new Error(`render: door ${prop.id} glTF has no clip ${a.clip}`);
        const action = mixer.clipAction(c);
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        return {
          ticks: a.ticks,
          pose: (frame) => {
            action.play();
            action.time = frame / FRAME_RATE;
            mixer.update(0);
          },
        };
      };
      doors.push({
        tileX: Math.floor((origin.x + position.x) / TILE),
        tileZ: Math.floor((origin.z + position.z) / TILE),
        clips: prop.animations!['pc-on'] ? { 'pc-on': await clip('pc-on'), 'pc-off': await clip('pc-off') } : { open: await clip('open'), close: await clip('close') },
        playing: null,
        rest: () => rests.forEach((r) => r()),
      });
    };
    const addElevatorLights = async (prop: Prop, set: AssetRef | undefined, placement: THREE.Matrix4) => {
      const { meshes } = await animatedProp(prop, set, placement);
      const clip = (use: 'elevator-up' | 'elevator-down') => {
        const id = prop.animations![use]?.clip;
        const anim = id === undefined ? undefined : this.reg.textureAnimations.get(id as Id);
        if (anim?.kind !== 'scroll') throw new Error(`render: elevator lights ${prop.id} ${use} is not a scroll animation`);
        return anim;
      };
      const clips = { up: clip('elevator-up'), down: clip('elevator-down') };
      const materials = meshes
        .filter(({ src }) => src.name === clips.up.material || src.name === clips.down.material)
        .map(({ mesh }) => {
          const shared = mesh.material as THREE.MeshBasicMaterial;
          const material = fieldOutputs(shared.clone(), shared.userData.fieldOutput);
          material.map = shared.map?.clone() ?? null;
          mesh.material = material;
          return material;
        });
      if (!materials.length) throw new Error(`render: elevator lights ${prop.id} have no material ${clips.up.material}`);
      elevators.push({ clips, materials });
    };
    /** A healing machine part with its `flash` one-shot pattern, blended against the resting texture (capFlash). */
    const addHealPattern = async (prop: Prop, set: AssetRef | undefined, placement: THREE.Matrix4, ball: boolean): Promise<HealPart> => {
      const { root, meshes } = await animatedProp(prop, set, placement);
      const clip = prop.animations?.flash;
      const anim = clip && this.reg.textureAnimations.get(clip.clip as Id);
      if (!clip || !anim || anim.kind !== 'frames') throw new Error(`render: healing machine part ${prop.id} has no flash pattern`);
      const targets = await Promise.all(meshes.filter(({ src }) => Materials.textureName(src) === anim.texture).map(async ({ mesh, src }) => {
        const shared = mesh.material as THREE.MeshBasicMaterial;
        const material = fieldOutputs(shared.clone(), shared.userData.fieldOutput);
        const amount = { value: 1 };
        const before = material.onBeforeCompile.bind(material);
        material.onBeforeCompile = (shader, renderer) => {
          before(shader, renderer);
          shader.uniforms.healRest = { value: shared.map };
          shader.uniforms.healAmount = amount;
          shader.fragmentShader = 'uniform sampler2D healRest;\nuniform float healAmount;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
            #ifdef USE_MAP
            vec4 resting = texture2D(healRest, vMapUv);
            vec4 flashing = texture2D(map, vMapUv);
            diffuseColor *= mix(resting, flashing, healAmount);
            #endif
          `);
        };
        material.customProgramCacheKey = () => 'field-healing-pattern';
        mesh.material = material;
        return { material, rest: shared.map, amount, frames: await this.materials.patternTextures(src, set, anim) };
      }));
      if (!targets.length) throw new Error(`render: healing machine part ${prop.id} does not bind ${anim.texture}`);
      const part: HealPart = { root, ball, pose: (frame) => {
        for (const t of targets) {
          t.amount.value = capFlash(1);
          setMap(t.material, frame === undefined ? t.rest : t.frames[patternAt(anim.frames, Math.min(frame, clip.ticks - 1))]!);
        }
      } };
      healBalls.push(part);
      return part;
    };
    // Load the prop models and their materials together first (cached by ref and key): one after another,
    // each pays several frames of fetch and decode. The build below then runs in placement order.
    const warm = async (modelId: Id) => {
      const { scene } = await this.assets.model(need(this.reg.models, modelId, 'model').gltf);
      await Promise.all(meshesOf(scene).map((mesh) => this.materials.convert(singleMaterial(mesh, modelId), area.propTextures, 'color' in mesh.geometry.attributes, this.modelAnimations.get(modelId))));
    };
    const propModels = new Set<Id>();
    for (const p of chunk.props) {
      const prop = need(this.reg.props, p.prop, 'prop');
      if (liftProps.has(prop.id)) continue;
      propModels.add(prop.model);
      if (machine && (prop.id === machine.machine || prop.id === machine.hallOfFame)) propModels.add(need(this.reg.props, machine.ball, 'prop').model);
    }
    // The land binds the loaded area's map textures, then its own zone's area's (Materials.setTexture).
    await Promise.all([add(chunk.model, area.mapTextures, new THREE.Matrix4(), true, indoor, own?.mapTextures), ...[...propModels].map(warm)]);
    for (const p of chunk.props) {
      const position = new THREE.Vector3(...p.position);
      const placement = new THREE.Matrix4().compose(position, new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rotation[0] * DEG, p.rotation[1] * DEG, p.rotation[2] * DEG)), new THREE.Vector3(...p.scale));
      const prop = need(this.reg.props, p.prop, 'prop');
      // Platform lifts move: drawn on their own at FieldView.platformLift (updateLift).
      if (liftProps.has(prop.id)) continue;
      if (prop.animations?.open || prop.animations?.['pc-on']) await addDoor(prop, area.propTextures, placement, position);
      else if (prop.animations?.['elevator-up']) await addElevatorLights(prop, area.propTextures, placement);
      else if (machine?.screen === prop.id) await addHealPattern(prop, area.propTextures, placement, false);
      else if (prop.animations && Object.values(prop.animations).some((a) => a.loop)) await addLooping(prop, area.propTextures, placement);
      else await add(prop.model, area.propTextures, placement, false, true);
      // The Pokémon Center's machine, or the Hall of Fame's (the same balls and offsets, decomp hall_of_fame.c).
      if (machine && (prop.id === machine.machine || prop.id === machine.hallOfFame)) {
        const ball = need(this.reg.props, machine.ball, 'prop');
        for (const offset of HEAL_BALL_OFFSETS) {
          const at = new THREE.Matrix4().compose(position.clone().add(new THREE.Vector3(...offset)), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
          (await addHealPattern(ball, area.propTextures, at, true)).root.visible = false;
        }
      }
    }
    // Texture cards rest their art on the map (cards.ts), on any other static geometry of the chunk.
    const cardGeometries = new Set(cards.map((c) => c.geometry));
    const { rested, unrested } = restCards(cards, parts.map((p) => p.geometry).filter((g) => !cardGeometries.has(g)), viewDirection);
    for (const foot of unrested) this.reportOnce(`card:${chunkId}`, 'render:card', `chunk ${chunkId}: a texture card at ${foot.toArray().map(Math.round).join(',')} has no map surface beyond it (drawn as placed)`);
    out.userData.cardFeet = rested;
    // One mesh per material, attribute set, light mask and glow; a lit mesh keeps its parts' normals in order.
    const groups = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[]; lits: Lit[]; glow: GlowKind | null }>();
    for (const { geometry, material, lit: l, glow } of parts) {
      const key = `${material.uuid}|${Object.keys(geometry.attributes).sort().join(',')}|${l ? `${l.mask}|${JSON.stringify(l.own ?? null)}` : '-'}|${glow ?? '-'}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { material, geometries: [], lits: [], glow }));
      g.geometries.push(geometry);
      if (l) g.lits.push(l);
    }
    for (const { material, geometries, lits, glow } of groups.values()) {
      const merged = geometries.length === 1 ? geometries[0]! : mergeGeometries(geometries);
      if (!merged) throw new Error(`render: could not merge chunk ${chunkId} geometry for ${material.name}`);
      for (const g of geometries) if (g !== merged) g.dispose();
      const mesh = new THREE.Mesh(merged, material);
      if (glow) mesh.userData.glow = glow;
      if (lits.length) {
        const normals = new Float32Array(lits.reduce((n, l) => n + l.normals.length, 0));
        lits.reduce((at, l) => (normals.set(l.normals, at), at + l.normals.length), 0);
        const { mask, own } = lits[0]!;
        mesh.userData.lit = { mask, normals, ...(own ? { own } : {}) } satisfies Lit;
      }
      out.add(mesh);
    }
    withTranslucentParts(out);
    out.userData.lightKey = lightKey;
    if (glowing) out.userData.glows = out.children.filter((m): m is THREE.Mesh => m instanceof THREE.Mesh && !!m.userData.glow);
    return { group: out, doors, loops, healBalls, elevators };
  }

  private clearChunks(): void {
    for (const c of this.chunks.values()) this.dropChunk(c);
    this.chunks.clear();
    for (const zone of [...this.floors.keys()]) this.dropFloor(zone);
  }

  /**
   * The Distortion World's other floors (`DistortionView.floors` past the first): every chunk of each, built once
   * at its floor's offset with the current area's textures and light (the DS loads the inactive floor whole).
   */
  private updateFloors(floors: NonNullable<FieldView['distortion']>['floors']): void {
    const want = new Set(floors.slice(1).map((f) => f.zone));
    for (const zone of [...this.floors.keys()]) if (!want.has(zone)) this.dropFloor(zone);
    for (const f of floors.slice(1)) {
      if (this.floors.has(f.zone)) continue;
      const matrix = need(this.reg.matrices, f.matrix, 'matrix');
      const entry: { groups: THREE.Group[]; pending: number; cancelled: boolean } = { groups: [], pending: 0, cancelled: false };
      this.floors.set(f.zone, entry);
      matrix.chunks.forEach((chunk, cell) => {
        if (!chunk) return;
        const mx = cell % matrix.width;
        const mz = Math.floor(cell / matrix.width);
        const origin = new THREE.Vector3(mx * CHUNK_SIZE + CHUNK_SIZE / 2 + f.offset[0], (matrix.altitudes?.[cell] ?? 0) * 8 + f.offset[1], mz * CHUNK_SIZE + CHUNK_SIZE / 2 + f.offset[2]);
        entry.pending++;
        void this.buildChunk(chunk, this.area!, this.viewToWorld(), origin, null)
          .then(({ group }) => {
            if (entry.cancelled || this.disposed) return;
            group.position.copy(origin);
            entry.groups.push(group);
            this.scene.add(group);
          })
          .catch(this.failed(`floor chunk ${chunk}`))
          .finally(() => entry.pending--);
      });
    }
  }

  private dropFloor(zone: Id): void {
    const entry = this.floors.get(zone)!;
    entry.cancelled = true;
    for (const g of entry.groups) {
      this.scene.remove(g);
      g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    this.floors.delete(zone);
  }

  private dropChunk(entry: ChunkEntry): void {
    entry.cancelled = true;
    if (!entry.group) return;
    this.scene.remove(entry.group);
    entry.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const d of entry.doors) d.rest();
    for (const l of entry.loops) l.mixer.stopAllAction();
  }

  /**
   * Cells to keep: around the camera target and where it will be in LOOKAHEAD_TICKS, each the 3×3 or the
   * cells the view reaches on the ground (`reach`), whichever is larger. Priority 0 for the cells in view now (within
   * VIEW_MARGIN of the footprint around the target), else the distance from the target's cell.
   */
  private wantedCells(view: FieldView, target: THREE.Vector3, width: number, height: number): Map<number, number> {
    const velocity = new THREE.Vector3(...view.camera.cur).sub(new THREE.Vector3(...view.camera.prev));
    const ahead = target.clone().addScaledVector(velocity, LOOKAHEAD_TICKS);
    const cx = Math.floor(target.x / CHUNK_SIZE);
    const cz = Math.floor(target.z / CHUNK_SIZE);
    const r = this.reach;
    const inView = (mx: number, mz: number) =>
      (mx + 1) * CHUNK_SIZE > target.x + r.minX - VIEW_MARGIN && mx * CHUNK_SIZE < target.x + r.maxX + VIEW_MARGIN && (mz + 1) * CHUNK_SIZE > target.z + r.minZ - VIEW_MARGIN && mz * CHUNK_SIZE < target.z + r.maxZ + VIEW_MARGIN;
    const wanted = new Map<number, number>();
    for (const at of [target, ahead]) {
      const px = Math.floor(at.x / CHUNK_SIZE);
      const pz = Math.floor(at.z / CHUNK_SIZE);
      const x0 = Math.min(px - 1, Math.floor((at.x + r.minX) / CHUNK_SIZE));
      const x1 = Math.max(px + 1, Math.floor((at.x + r.maxX) / CHUNK_SIZE));
      const z0 = Math.min(pz - 1, Math.floor((at.z + r.minZ) / CHUNK_SIZE));
      const z1 = Math.max(pz + 1, Math.floor((at.z + r.maxZ) / CHUNK_SIZE));
      for (let mz = z0; mz <= z1; mz++) {
        for (let mx = x0; mx <= x1; mx++) {
          if (mx < 0 || mz < 0 || mx >= width || mz >= height) continue;
          const cell = mx + mz * width;
          // The visible ones build first.
          const d = inView(mx, mz) ? 0 : Math.max(Math.abs(mx - cx), Math.abs(mz - cz));
          wanted.set(cell, Math.min(wanted.get(cell) ?? Infinity, d));
        }
      }
    }
    return wanted;
  }

  /** Builds the wanted chunks (nearest first, MAX_BUILDS at a time) and drops far ones. */
  private updateChunks(view: FieldView, world: THREE.Vector3): void {
    const matrix = need(this.reg.matrices, view.matrix, 'matrix');
    // A Distortion World room's land stands at its offset in the shared space (FieldView.distortion).
    const offset = new THREE.Vector3(...(view.distortion?.floors[0]?.offset ?? [0, 0, 0]));
    const target = world.clone().sub(offset);
    // The area of the last map load, not the zone under the camera (FieldView.area).
    const area = need(this.reg.areas, view.area, 'area');
    const wanted = this.wantedCells(view, target, matrix.width, matrix.height);
    this.viewCells = new Set([...wanted].filter(([, d]) => d === 0).map(([cell]) => cell));
    const cx = Math.floor(target.x / CHUNK_SIZE);
    const cz = Math.floor(target.z / CHUNK_SIZE);
    for (const [cell, entry] of this.chunks) {
      const mx = cell % matrix.width;
      const mz = Math.floor(cell / matrix.width);
      if (!wanted.has(cell) && Math.max(Math.abs(mx - cx), Math.abs(mz - cz)) >= DROP_DISTANCE) {
        this.dropChunk(entry);
        this.chunks.delete(cell);
      }
    }
    for (const [cell] of [...wanted].sort((a, b) => a[1] - b[1])) {
      if (!matrix.chunks[cell] || this.chunks.has(cell)) continue;
      this.chunks.set(cell, { cell, group: null, doors: [], loops: [], healBalls: [], elevators: [], cancelled: false, started: false });
    }
    const queued = [...this.chunks.values()].filter((c) => !c.started && !c.cancelled).sort((a, b) => (wanted.get(a.cell) ?? 9) - (wanted.get(b.cell) ?? 9));
    for (const entry of queued) {
      // The chunks in view build at once (they are missing from the view now); the others MAX_BUILDS at a time.
      if (this.builds >= MAX_BUILDS && !this.viewCells.has(entry.cell)) break;
      const cell = entry.cell;
      const mx = cell % matrix.width;
      const mz = Math.floor(cell / matrix.width);
      const origin = new THREE.Vector3(mx * CHUNK_SIZE + CHUNK_SIZE / 2, (matrix.altitudes?.[cell] ?? 0) * 8, mz * CHUNK_SIZE + CHUNK_SIZE / 2).add(offset);
      entry.started = true;
      this.builds++;
      const cellZone = matrix.zones?.[cell];
      const own = cellZone ? need(this.reg.areas, need(this.reg.zones, cellZone, 'zone').area, 'area') : null;
      void this.buildChunk(matrix.chunks[cell]!, area, this.viewToWorld(), origin, own)
        .then(({ group, doors, loops, healBalls, elevators }) => {
          this.stats.chunkBuilds++;
          if (entry.cancelled || this.disposed) {
            group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
            return;
          }
          group.position.copy(origin);
          // Built under a template the clock has since passed: light it with the current one.
          if (group.userData.lightKey !== this.lightKey) relight(group, this.lightTemplate, this.viewToWorld());
          entry.group = group;
          entry.doors = doors;
          entry.loops = loops;
          entry.healBalls = healBalls;
          entry.elevators = elevators;
          this.scene.add(group);
        })
        .catch(this.failed(`chunk ${matrix.chunks[cell]}`))
        .finally(() => this.builds--);
    }
  }

  /**
   * The platform lift (decomp platform_lift.c moves the map prop): one object per map load, lit with the
   * area's light, placed at the world's lift position every frame.
   */
  private updateLift(view: FieldView): void {
    const want = view.platformLift;
    if (this.lift && (!want || this.lift.prop !== want.prop || this.lift.loads !== view.loads)) {
      if (this.lift.root) this.scene.remove(this.lift.root);
      this.lift = null;
    }
    if (!want) return;
    if (!this.lift) {
      const entry: { prop: Id; loads: number; root: THREE.Object3D | null } = { prop: want.prop, loads: view.loads, root: null };
      this.lift = entry;
      void this.loadLift(want.prop, need(this.reg.areas, view.area, 'area'))
        .then((root) => {
          if (this.lift !== entry || this.disposed) return;
          entry.root = root;
          this.scene.add(root);
        })
        .catch(this.failed(`platform lift ${want.prop}`));
    }
    this.lift.root?.position.set(...want.position);
  }

  private async loadLift(propId: Id, area: Area): Promise<THREE.Object3D> {
    const prop = need(this.reg.props, propId, 'prop');
    const template = this.lightTemplate;
    const { scene, animations } = await this.assets.model(need(this.reg.models, prop.model, 'model').gltf);
    const root = cloneSkeleton(scene);
    // Joint clips a view may pose (FeatureModelView.clip).
    root.userData.animations = animations;
    root.updateMatrixWorld(true);
    for (const mesh of meshesOf(root)) {
      const src = singleMaterial(mesh, prop.model);
      const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      // A prop: its own material colours (map_prop.c).
      const lit = lightMesh(src, geometry, mesh.matrixWorld, template, this.viewToWorld(), true);
      if (lit) mesh.userData.lit = lit;
      mesh.geometry = geometry;
      mesh.material = await this.materials.convert(src, area.propTextures, 'color' in geometry.attributes, this.modelAnimations.get(prop.model));
    }
    withTranslucentParts(root);
    return root;
  }

  /** Poses door props from the world's door list (closed at rest when not listed). */
  private updateDoors(doors: readonly DoorView[], alpha: number): void {
    this.stats.doors = 0;
    this.stats.doorsPosed = 0;
    for (const chunk of this.chunks.values()) {
      for (const door of chunk.doors) {
        this.stats.doors++;
        const want = doors.find((d) => d.z === door.tileZ && Math.abs(d.x - door.tileX) <= 1 && door.clips[d.anim]);
        if (!want) {
          if (door.playing) {
            door.rest();
            door.playing = null;
          }
          continue;
        }
        this.stats.doorsPosed++;
        const clip = door.clips[want.anim]!;
        if (door.playing !== clip) {
          door.rest();
          door.playing = clip;
        }
        clip.pose(Math.max(0, Math.min(want.tick - 1 + alpha, clip.ticks - 1)));
      }
    }
  }

  /** The elevator lights play the view's direction at its frame (frames loop), or rest at no offset. */
  private updateElevators(lights: FieldView['elevatorLights']): void {
    for (const chunk of this.chunks.values())
      for (const e of chunk.elevators) {
        const anim = lights ? e.clips[lights.direction] : null;
        const i = lights && anim ? lights.tick % anim.frames : 0;
        const at = (v: number[] | number) => (typeof v === 'number' ? v : v[i]!);
        for (const m of e.materials) m.map?.offset.set(anim ? at(anim.translateS) : 0, anim ? at(anim.translateT) : 0);
      }
  }

  /** Looping props follow the simulation clock (one DS frame per tick), interpolated. */
  private updateLoops(alpha: number): void {
    const t = this.state.tick + alpha;
    for (const chunk of this.chunks.values())
      for (const l of chunk.loops) {
        for (const { action, ticks } of l.actions) action.time = (t % ticks) / FRAME_RATE;
        l.mixer.update(0);
      }
  }

  reportOnce(key: string, stub: string, detail: string): void {
    if (this.undrawn.has(key)) return;
    this.undrawn.add(key);
    this.log.stub(stub, detail);
  }

  // ---------- model objects ----------

  /** A model object with its glTF's clips (`userData.animations`), for joint-animated Distortion World props. */
  private async animatedModel(modelId: Id): Promise<THREE.Object3D> {
    const root = await this.modelObject(modelId);
    root.userData.animations = (await this.assets.model(need(this.reg.models, modelId, 'model').gltf)).animations;
    return root;
  }

  /**
   * A model object (signpost, mailbox): the glTF with DS materials, lit like the map under the area light.
   * `own`: lit with its materials' own colours under the area light's lights, as the DS draws the field
   * effect models (Simple3D models that keep their material colours: surf blob, footprints, splashes).
   */
  async modelObject(modelId: Id, own = false): Promise<THREE.Object3D> {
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
      const lit = lightMesh(src, geometry, world, template, view, own);
      if (lit) mesh.userData.lit = lit;
      mesh.geometry = geometry;
      mesh.material = await this.materials.convert(src, undefined, 'color' in geometry.attributes);
    }
    withTranslucentParts(root);
    faceCameraNodes(root);
    return root;
  }

  // ---------- camera ----------

  private setCamera(rec: CameraRecord): void {
    if (this.cameraRecord?.id === rec.id) return;
    this.cameraRecord = rec;
    this.camera = rec.projection === 'perspective' ? new THREE.PerspectiveCamera() : new THREE.OrthographicCamera();
    this.camera.near = rec.near;
    this.camera.far = rec.far;
    this.applyProjection();
  }

  /**
   * The DS camera's framing, widened to the view: the DS's 192 rows span its FOV, so a view `viewHeight`
   * DS px high spans `viewHeight / 192` times its tangent (same centre, same DS px size at the target).
   */
  private applyProjection(): void {
    const rec = this.cameraRecord;
    if (!rec) return;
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

  /** Follows the enhanced config: loads the pipeline on first use, drops it (and its camera) when it is off. */
  private syncEnhanced(): void {
    const config = enhancedVisuals();
    if (config === this.enhancedConfig) return;
    const before = this.enhancedConfig;
    this.enhancedConfig = config;
    // The DS camera again: rebuilt from its record on this frame.
    if (before && before.camera !== 'off' && (config?.camera ?? 'off') === 'off') {
      this.cameraRecord = null;
      this.enhancedCamera = false;
    }
    this.reach = this.baseReach;
    // Night glows read the chunks' light sources, found only while a config is on: build the chunks again.
    if (config?.lamps && !before?.lamps) this.clearChunks();
    if (!config) {
      this.enhanced?.dispose();
      this.enhanced = null;
      for (const s of this.actors.shadows()) s.rotation.y = 0;
      return;
    }
    if (this.enhanced) return this.enhanced.setConfig(config);
    if (this.enhancedLoading) return;
    this.enhancedLoading = true;
    void import('./enhanced/pipeline.ts')
      .then(({ EnhancedPipeline }) => {
        this.enhancedLoading = false;
        const now = enhancedVisuals();
        if (this.disposed || !now) return;
        this.enhanced = new EnhancedPipeline(this.renderer, now);
        this.enhancedConfig = now;
        const buffer = this.renderer.getDrawingBufferSize(new THREE.Vector2());
        this.enhanced.setSize(buffer.x, buffer.y);
      })
      .catch(this.failed('enhanced visuals'));
  }

  /** The light-source meshes of the built chunks, for the enhanced night glows (the same list while the chunks stay). */
  private glowList(): THREE.Mesh[] {
    const groups = [...this.chunks.values()].flatMap((c) => (c.group?.userData.glows ? [c.group] : []));
    const key = groups.map((g) => g.uuid).join();
    if (key !== this.glows.key) this.glows = { key, list: groups.flatMap((g) => g.userData.glows as THREE.Mesh[]) };
    return this.glows.list;
  }

  /**
   * The clock's effects on the scene: the area light template (switched, not blended, when the clock
   * passes a template's end: every lit mesh is relit) and the shadow look.
   */
  private updateClock(view: FieldView): void {
    const light = need(this.reg.lights, this.area!.light, 'light');
    const { template, index } = lightAt(light, view.clock.seconds);
    const key = `${light.id}#${index}`;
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
  private viewToWorld(): THREE.Quaternion {
    return viewToWorld(this.fieldCamera!);
  }

  private placeCamera(target: THREE.Vector3, zoom = 0): void {
    const rec = this.cameraRecord!;
    cameraOffset(rec, this.camera.position, zoom).add(target);
    this.camera.lookAt(target);
    if (rec.angle[2]) this.camera.rotateZ(rec.angle[2] * DEG);
    this.cameraTarget.copy(target);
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
    if (repeat && this.repeatsPicture(view, alpha)) return;
    if (view.matrix !== this.matrix) {
      this.clearChunks();
      this.matrix = view.matrix;
    }
    const zone = need(this.reg.zones, view.zone, 'zone');
    if (view.loads !== this.loads) {
      this.actors.clear();
      this.loads = view.loads;
      const area = need(this.reg.areas, view.area, 'area');
      if (this.area && this.area.id !== area.id) this.clearChunks();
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
      const rec = view.viewCamera ? this.fieldCamera : this.cameraRegions.camera(zone, this.reg.cameras, this.state.player, this.state.tick + alpha, view.loads);
      if (this.cameraRecord?.id === rec.id && this.cameraRecord !== rec) {
        this.cameraRecord = rec;
        this.camera.near = rec.near;
        this.camera.far = rec.far;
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
    if (view.storyScene?.kind === 'spear-app') {
      const pass = this.stories.pose(view.storyScene, this.aspect, this.lightTemplate);
      if (!pass) return;
      this.fullScene(pass);
      this.stories.feedback(this.renderer, view.storyScene);
      const white = view.storyScene.brightness >= 0;
      this.drawFade(white ? 0xffffff : 0x000000, this.storyFlash.fade(white ? 'white' : 'black', Math.abs(view.storyScene.brightness) / 16));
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
    this.updateChunks(view, target);
    this.updateFloors(dw?.floors ?? []);
    this.dwProps?.update(dw?.props ?? [], view.loads, alpha);
    this.updateDoors(view.doors ?? [], alpha);
    this.updateLoops(alpha);
    this.updateElevators(view.elevatorLights);
    this.updateLift(view);
    this.featureModels.update(view.features, view.loads, alpha);
    this.worldProps.update(view.props ? { models: view.props } : undefined, view.loads, alpha);
    const balls = view.healMachine?.balls ?? 0;
    for (const chunk of this.chunks.values()) {
      let i = 0;
      for (const part of chunk.healBalls) {
        if (part.ball) part.root.visible = i++ < balls;
        part.pose(view.healMachine?.frame);
      }
    }
    const aim = target.clone().add(new THREE.Vector3(...view.cameraOffset));
    this.placeCamera(aim, view.cameraDistance ?? 0);
    // A zone's bounds keep the view on its tiles (Zone.cameraBounds): the target moves so the view stays inside them.
    if (zone.cameraBounds && !dw && !view.viewCamera) {
      keepInBounds(this.camera, aim, zone.cameraBounds);
      this.placeCamera(aim, view.cameraDistance ?? 0);
    }
    // Enhanced visuals stay out of the Distortion World (its own camera and sky) and the binoculars' view.
    const enhanced = dw || view.viewCamera ? null : this.enhanced;
    if (enhanced) {
      const velocity = new THREE.Vector3(...view.camera.cur).sub(new THREE.Vector3(...view.camera.prev));
      const r = enhanced.placeCamera(this.camera, this.cameraRecord!, aim, velocity, this.dsFov, view.cameraDistance ?? 0, cameraAllowed(zone));
      // Back to the DS camera (a cave, a building, the switch off): its own projection and far plane again.
      if (!r && this.enhancedCamera) {
        this.camera.far = this.cameraRecord!.far;
        this.applyProjection();
      }
      this.enhancedCamera = !!r;
      const b = this.baseReach;
      this.reach = r ? { minX: Math.min(b.minX, r.minX), maxX: Math.max(b.maxX, r.maxX), minZ: Math.min(b.minZ, r.minZ), maxZ: Math.max(b.maxZ, r.maxZ) } : b;
    }
    this.stats.actors = this.actors.draw(view, alpha);
    if (enhanced) enhanced.stretchShadows(this.actors.shadows(), view.clock.seconds, zone);
    this.effects.update(view.effects, alpha, this.billboardColor, this.camera);
    this.materials.animate(this.state.tick, this.debug.heldTextureAnimations, this.posedAnimations(view.features?.propPoses));
    const weather = need(this.reg.weathers, view.weather, 'weather');
    if (weather.pending?.length) this.reportOnce(`weather:${weather.id}`, 'render:weather', `${weather.id}: ${weather.pending.join(', ')} not decoded`);
    // A map feature's fog (Hearthome Gym's FogManager) replaces the weather's.
    // The Distortion World's fog (InitFog) fades the far field into its sky; its edges are dark gray (InitEdgeColors).
    // The weather tasks move their particles with the camera target (ov5_021D7028).
    const rec = this.cameraRecord!;
    this.weather.update(weather, view.darkness, view.lightning ?? 0, this.state.tick, view.loads, { x: aim.x, z: aim.z, ...weatherCameraScale(rec.fovY, rec.distance + (view.cameraDistance ?? 0)) });
    this.stats.weather = this.weather.stats();
    this.stats.camera = { id: rec.id, distance: rec.distance, pitch: rec.angle[0], fovY: rec.fovY };
    if (dw) this.composite.configure(DISTORTION_FOG, false, { edges: this.debug.edges, ids: this.debug.polygonIds }, true);
    // A weather BG behind the field (CLEAR_8, CLEAR_13) shows through its clear rear plane.
    else this.composite.configure(view.features?.fog ?? this.weather.fog(), zone.mapType !== 'outdoors' && zone.mapType !== 'town', { edges: this.debug.edges, ids: this.debug.polygonIds }, this.weather.under());
    // The angled camera's fog reads linear view depth; at the target it is the DS camera's (composite.ts LinearFog). A
    // zone's fog camera (Zone.fogCamera): the fog is that camera's at the same distance from the target, whatever draws.
    const fogCamera = zone.fogCamera && !dw ? need(this.reg.cameras, zone.fogCamera, 'camera') : null;
    if (fogCamera || (enhanced && this.enhancedCamera)) {
      this.camera.updateMatrixWorld();
      const depth = -aim.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
      const ds = fogCamera ?? rec;
      this.composite.linearFog({ near: this.camera.near, far: this.camera.far, dsNear: ds.near, dsFar: ds.far, shift: ds.distance + (view.cameraDistance ?? 0) - depth });
    }

    // The 3D field into colour + polygon ID/fog flag + depth, then edge marking and fog to the screen,
    // then the 2D layers (weather, darkness) and the fade.
    for (const c of this.chunks.values()) if (c.group) c.group.visible = !this.debug.spritesOnly;
    this.composite.clear(this.renderer);
    // The angled camera cuts away what stands between it and the player (cutaway.ts), for this render only.
    const player = this.enhancedCamera && this.actors.player?.visible ? this.actors.player : null;
    placeCutaway(this.camera, player?.feet ?? null, player?.frameSize ?? 0, this.composite.target.width, this.composite.target.height);
    this.renderer.render(this.scene, this.camera);
    placeCutaway(this.camera, null, 0, 0, 0);
    // Enhanced post: the composite goes to the pipeline's buffer, which draws it to the screen with its effects.
    const post = enhanced && needsPost(this.enhancedConfig!) ? enhanced : null;
    if (post) post.begin();
    else this.renderer.setRenderTarget(null);
    this.renderer.clear();
    if (dw) this.dwSky!.draw(this.renderer, dw.sky, this.viewHeight * this.aspect, this.viewHeight);
    else if (this.weather.under()) this.weather.drawUnder(this.renderer);
    this.composite.draw(this.renderer);
    if (view.storyScene?.kind === 'spear-field') {
      const pass = this.stories.pose(view.storyScene, this.aspect, this.lightTemplate);
      if (pass) this.renderer.render(pass.scene, this.camera);
    }
    if (post) {
      const player = view.actors.find((a) => a.localId === 255);
      post.finish({
        camera: this.camera,
        depth: this.composite.target.depthTexture!,
        seconds: view.clock.seconds,
        zone,
        weather: this.weather.active(),
        fog: !!(view.features?.fog ?? this.weather.fog()),
        player: player ? lerp3(player.prev, player.cur, alpha) : null,
        target: aim,
        glows: this.enhancedConfig!.lamps ? this.glowList() : [],
      });
    }
    if (this.weather.active() && this.debug.weather) this.weather.draw(this.renderer);
    if (view.storyScene?.kind === 'spear-field' && view.storyScene.brightness !== 0) {
      const white = view.storyScene.brightness > 0;
      this.drawFade(white ? 0xffffff : 0x000000, this.storyFlash.fade(white ? 'white' : 'black', Math.abs(view.storyScene.brightness) / 16));
    } else this.storyFlash.apply(0);
    // Sweet Scent's pink over the field (FieldView.tint).
    if (view.tint) {
      this.fadeMaterial.color.setRGB(...view.tint.color, THREE.SRGBColorSpace);
      this.fadeMaterial.opacity = view.tint.alpha;
      this.renderer.render(this.fadeScene, this.fadeCamera);
    }
    const fade = this.world.fadeState();
    if (fade) {
      this.drawFade(fade.color === 'black' ? 0x000000 : 0xffffff, this.fadeFlash.fade(fade.color === 'black' ? 'black' : 'white', fade.alpha));
    } else this.fadeFlash.apply(0);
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
    const s = this.stats;
    s.frames++;
    s.renderMs.push(performance.now() - t0);
    if (s.renderMs.length > 2048) s.renderMs.shift();
    s.chunks = [...this.chunks.values()].filter((c) => c.group).length;
    s.geometries = this.renderer.info.memory.geometries;
    s.textures = this.renderer.info.memory.textures;
    s.cachedModels = this.assets.sizes().models;
    s.enhanced = this.enhanced ? this.enhancedConfig : null;
    s.enhancedFrame = enhanced ? { angled: this.enhancedCamera, lamps: this.enhancedConfig!.lamps ? this.glowList().length : 0, quality: enhanced.quality } : null;
  }

  /** Draws a scene in place of the whole field (the ships, Spear Pillar's, the Distortion World's warp), without fog. */
  private fullScene(pass: { scene: THREE.Scene; camera: THREE.Camera }): void {
    this.composite.configure(null, true);
    this.composite.clear(this.renderer);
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
   * wall time, a fade may ease by the frame) and the field is drawn at its last tick (`alpha` 1) or holds nothing that
   * moves between two ticks. Whatever this misses at worst moves at the DS's 30 Hz until the next tick redraws it.
   */
  private repeatsPicture(view: FieldView, alpha: number): boolean {
    if (this.enhancedConfig || view.storyScene || view.shipScene || view.tint || this.world.fadeState() || this.cameraRegions.blending) return false;
    if (alpha === 1) return true;
    for (const c of this.chunks.values()) if (c.loops.length) return false;
    return stillBetweenTicks(view);
  }

  loading(): boolean {
    if (this.failure) throw this.failure;
    // Not yet rebuilt for the world's current map load (e.g. freshly mounted, or a warp just happened).
    const view = this.world.view();
    if (this.loads !== view.loads) return true;
    if (view.shipScene && !this.ships.ready()) return true;
    if (view.storyScene?.kind === 'dw-warp' && !this.dwWarp.ready()) return true;
    if (view.storyScene && view.storyScene.kind !== 'dw-warp' && !this.stories.ready()) return true;
    if (this.actors.loading() || this.effects.pending() > 0 || this.weather.loading()) return true;
    if (this.lift && !this.lift.root) return true;
    if (this.featureModels.loading() || this.worldProps.loading()) return true;
    if (this.dwSky?.loading() || this.dwProps?.loading()) return true;
    for (const f of this.floors.values()) if (f.pending > 0) return true;
    // The chunks in view; the ones around them may still build (they come into view only as the camera moves).
    for (const c of this.chunks.values()) if (!c.group && !c.cancelled && this.viewCells.has(c.cell)) return true;
    return false;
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
    this.enhanced?.setSize(buffer.x, buffer.y);
    this.weather.setSize(buffer.x / this.dsPixel, buffer.y / this.dsPixel);
  }

  dispose(): void {
    this.disposed = true;
    this.clearChunks();
    this.actors.dispose();
    this.effects.clear();
    this.ships.dispose();
    this.dwWarp.dispose();
    this.stories.dispose();
    this.composite.dispose();
    this.enhanced?.dispose();
    this.weather.dispose();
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
  const field = new Field(canvas, world, deps.registries, deps.state, new AssetCache(deps.assets), deps.log);
  field.resize(canvas.clientWidth || 256, canvas.clientHeight || 192, globalThis.devicePixelRatio ?? 1);
  // Perf runs read frame timings and scene sizes here (the latest mounted renderer).
  (globalThis as { openSinnohRenderStats?: RenderStats }).openSinnohRenderStats = field.stats;
  (globalThis as { openSinnohRenderDebug?: RenderDebug }).openSinnohRenderDebug = field.debug;
  return field;
};
