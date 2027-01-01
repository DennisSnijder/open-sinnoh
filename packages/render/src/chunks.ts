import * as THREE from 'three';
import { loadOnce, type DayPeriod, type Id } from '@opensinnoh/core';
import type { Area, AssetRef, Camera as CameraRecord, Chunk as ChunkRecord, DoorView, GameState, Matrix, Prop, Registries, TextureAnimation } from '@opensinnoh/contracts';
import { CHUNK_SIZE, TILE, type FieldView, type Vec3 } from '@opensinnoh/world';
import { disposeGeometries, objectsOf, type AssetCache, type TextureSource } from './assets.ts';
import type { BakedMaterial, BakeJob, Buffers, MovingMesh } from './bake/bake.ts';
import type { MaterialRecord } from './bake/gltf.ts';
import type { AnimationTarget } from './bake/material-key.ts';
import { cameraOffset, DEG } from './camera.ts';
import type { Land } from './camera-hold.ts';
import { keepTops } from './camera-rise.ts';
import { keepCeilings } from './ceilings.ts';
import { fieldOutputs } from './composite.ts';
import { fieldTarget } from './field-target.ts';
import { enhancedVisuals } from './enhanced/config.ts';
import { glowKind } from './enhanced/light-sources.ts';
import { capFlash } from './flash.ts';
import { goesOn } from './goes-on.ts';
import type { LightTemplate } from './lighting.ts';
import { meshesOf, relight, singleMaterial, type Lit, type MaterialSource } from './lit.ts';
import { said, type Materials, patternAt, withTranslucentParts } from './materials.ts';
import { need } from './records.ts';
import type { Side } from './skirts.ts';
import { patch } from './patch.ts';
import { drawnWith, type Programs } from './programs.ts';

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

/** A healing machine's part, `amount` of the way from its resting texture to the pattern's. */
function healing(shared: THREE.MeshBasicMaterial, amount: { value: number }): THREE.MeshBasicMaterial {
  const material = fieldOutputs(shared.clone(), shared.userData.fieldOutput);
  const before = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms.healRest = { value: shared.map };
    shader.uniforms.healAmount = amount;
    shader.fragmentShader = 'uniform sampler2D healRest;\nuniform float healAmount;\n' + patch(shader.fragmentShader, '#include <map_fragment>', `
      #ifdef USE_MAP
      vec4 resting = texture2D(healRest, vMapUv);
      vec4 flashing = texture2D(map, vMapUv);
      diffuseColor *= mix(resting, flashing, healAmount);
      #endif
    `);
  };
  material.customProgramCacheKey = () => 'field-healing-pattern';
  return material;
}

const WHOLE_CELL: Land = { minX: 0, maxX: CHUNK_SIZE, minZ: 0, maxZ: CHUNK_SIZE };

/** Where a cell's land folds down: beside a chunk, and to the south always, where a view may reach just under trees at the map's end. */
function foldedSides({ width, chunks }: Matrix, cell: number): Side[] {
  const x = cell % width;
  return ['south', ...(x + 1 < width && chunks[cell + 1] ? ['east' as const] : []), ...(x > 0 && chunks[cell - 1] ? ['west' as const] : [])];
}

/** What the map's worker needs of a texture animation. */
const animationTarget = (a: TextureAnimation): AnimationTarget => ({
  id: a.id,
  kind: a.kind,
  ...(a.kind === 'frames' ? { texture: a.texture, frames: a.frames.map((f) => ({ texture: f.texture })) } : { material: a.material }),
});

/** Makes the geometry of a chunk's meshes, which share its buffers, and says how they are lit; three.js need not measure them. */
function geometriesOf(buffers: readonly Buffers[]): (mesh: MovingMesh) => { geometry: THREE.BufferGeometry; lit: Lit | null } {
  const shared = buffers.map(({ attributes }) => Object.entries(attributes).map(([name, { array, itemSize, normalized }]) => [name, new THREE.BufferAttribute(array, itemSize, normalized)] as const));
  return ({ buffers: at, start, count, sphere: [x, y, z, radius], lit }) => {
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of shared[at]!) geometry.setAttribute(name, attribute);
    geometry.setDrawRange(start, count);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), radius);
    return { geometry, lit: lit && { ...lit, normals: buffers[at]!.normals!.subarray(start * 3, (start + count) * 3) } };
  };
}

/** A door clip: poses the door at a frame (0..ticks-1, fractional between ticks). */
interface DoorClip {
  ticks: number;
  pose(frame: number): void;
}

/** What `FieldView.doors` sets going on one prop (`addDoor`): its clips hold until the next, but a slope's two halves run at once. */
const PLAYED: readonly (readonly DoorView['anim'][])[] = [['open', 'close'], ['pc-on', 'pc-off'], ['escalator'], ['slope-bottom'], ['slope-top']];
const playedOf = (prop: Prop) => PLAYED.filter(([first]) => prop.animations?.[first!]);

/** A door prop (or a PC: `pc-on`/`pc-off`, an escalator, half a bike slope): kept out of the merged chunk geometry so its joints (or its pattern texture) can change. */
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
  actions: { action: THREE.AnimationAction; ticks: number; periods: readonly DayPeriod[] | undefined }[];
}

/** A prop whose joint clips a map feature poses (`Prop.animations` `pose-<n>`, `FeaturesView.propPoses`): at rest until then. */
interface PosedProp {
  prop: Id;
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction>;
}

/**
 * The Pokémon Center machine's balls (decomp FieldTask_PlayHealingAnimation_Pokecenter: the mini ball prop
 * loaded at the machine's position + HEALING_MACHINE_ANIMATION_POKEBALL_OFFSETS), hidden until
 * `FieldView.healMachine` places them, and the machine's screen. Both play their `flash` one-shot at
 * `FieldView.healMachine.frame`.
 */
const HEAL_BALL_OFFSETS: Vec3[] = [-1, 0, 1].flatMap((z) => [-1, 1].map((x): Vec3 => [x * 4.5, 12, z * 4.5]));
interface HealPart { root: THREE.Object3D; ball: boolean; pose(frame: number | undefined): void }

interface BuiltChunk {
  group: THREE.Group;
  doors: Door[];
  loops: LoopingProp[];
  posed: PosedProp[];
  healBalls: HealPart[];
  elevators: ElevatorLights[];
  ownedMaterials: THREE.Material[];
  ownedTextures: THREE.Texture[];
  pinnedTextures: THREE.Texture[];
  mixers: THREE.AnimationMixer[];
}

function disposeBuiltChunk(built: BuiltChunk): void {
  disposeGeometries(built.group);
  for (const d of built.doors) d.rest();
  for (const m of built.mixers) {
    m.stopAllAction();
    m.uncacheRoot(m.getRoot());
  }
  for (const t of built.ownedTextures) t.dispose();
  for (const m of built.ownedMaterials) m.dispose();
}

interface ChunkEntry {
  cell: number;
  group: THREE.Group | null;
  built: BuiltChunk | null;
  cancelled: boolean;
  started: boolean;
}

/** The field the chunks are built for (renderer.ts), as it is this frame. */
export interface ChunkField {
  readonly scene: THREE.Scene;
  readonly reg: Registries;
  readonly state: GameState;
  readonly assets: AssetCache;
  readonly materials: Materials;
  readonly programs: Programs;
  /** Light sources are found whatever style is drawn (`MountFieldRenderer`). */
  readonly everyLook: boolean;
  /** Texture animations by model (`Model.animations`). */
  readonly modelAnimations: ReadonlyMap<Id, TextureAnimation[]>;
  /** The area light template in use, and its key: a chunk built under another is relit. */
  readonly lightTemplate: LightTemplate;
  readonly lightKey: string;
  /** The preset the field is built and lit for. */
  readonly fieldCamera: CameraRecord | null;
  /** How far the view reaches on the ground from the camera target (world units, x and z). */
  readonly reach: { minX: number; maxX: number; minZ: number; maxZ: number };
  readonly stats: { chunkBuilds: number; doors: number; doorsPosed: number };
  viewToWorld(): THREE.Quaternion;
  failed(what: string): (e: unknown) => never;
  reportOnce(key: string, stub: string, detail: string): void;
}

/**
 * The map's geometry: the chunks around the camera target, built and dropped as it moves, their moving props (doors,
 * loops, elevator lights, the healing machine), and the Distortion World's other floors.
 */
export class Chunks {
  /** By matrix cell. */
  readonly byCell = new Map<number, ChunkEntry>();
  /** The cells the view shows (`wantedCells` priority 0): `loading()` waits for these chunks, not the ones around them. */
  private viewCells = new Set<number>();
  /** The Distortion World's floors past the current one, drawn whole at their offsets (decomp inactive floor). */
  private readonly floors = new Map<Id, { chunks: BuiltChunk[]; pending: number; cancelled: boolean }>();
  /** Builds under way (MAX_BUILDS). */
  private builds = 0;

  /** The materials the map's worker names by number, and what they are drawn with. */
  private readonly materials = new Map<number, BakedMaterial>();
  private readonly converted = new Map<number, Promise<THREE.Material>>();
  private readonly convertedResolved = new Map<number, THREE.Material>();
  /** The texture animations of every model, as the map's worker takes them. */
  private everywhere: AnimationTarget[] | null = null;

  constructor(private readonly field: ChunkField) {}

  /** A floor or a chunk in view still builds; the ones around may too (they come into view only as the camera moves). */
  loading(): boolean {
    for (const f of this.floors.values()) if (f.pending > 0) return true;
    for (const c of this.byCell.values()) if (!c.group && !c.cancelled && this.viewCells.has(c.cell)) return true;
    return false;
  }

  /** Any chunk or floor build is in flight (including background lookahead chunks). */
  busy(): boolean {
    if (this.builds > 0) return true;
    for (const f of this.floors.values()) if (f.pending > 0) return true;
    return false;
  }

  /** How many chunks were built whose land is smaller than their cell. */
  partCells = 0;
  /** Increments whenever a built chunk or floor is dropped, signalling idle cache pruning. */
  drops = 0;

  /** Where the land of a cell's chunk is, from the cell's corner: all of the cell until the chunk is built. */
  readonly landIn = (cell: number): Land => (this.byCell.get(cell)?.group?.userData.land as Land | undefined) ?? WHOLE_CELL;

  /** A built chunk holds a looping prop. */
  looping(): boolean {
    for (const c of this.byCell.values()) if (c.built?.loops.length) return true;
    return false;
  }

  /**
   * Chunk model + props, merged per material in chunk-local coordinates (bake/bake.ts); what moves stays separate objects.
   * `sides`: where the land's edge folds down (skirts.ts). `on`: its land goes on past them (goes-on.ts).
   */
  private async buildChunk(chunkId: Id, area: Area, view: THREE.Quaternion, origin: THREE.Vector3, own: Area | null, sides: readonly Side[], on = false): Promise<BuiltChunk> {
    const { reg, assets, materials, modelAnimations } = this.field;
    const chunk = need(reg.chunks, chunkId, 'chunk');
    const template = this.field.lightTemplate;
    const lightKey = this.field.lightKey;
    // Texture cards (cards.ts) slide over the ground only under a perspective camera.
    const camera = this.field.fieldCamera!;
    const cards = camera.projection === 'perspective' ? cameraOffset(camera, new THREE.Vector3()).negate().normalize().toArray() : null;
    const out = new THREE.Group();
    const doors: Door[] = [];
    const loops: LoopingProp[] = [];
    const posed: PosedProp[] = [];
    const healBalls: HealPart[] = [];
    const elevators: ElevatorLights[] = [];
    const ownedMaterials: THREE.Material[] = [];
    const ownedTextures: THREE.Texture[] = [];
    const pinnedTextures: THREE.Texture[] = [];
    const mixers: THREE.AnimationMixer[] = [];
    // Enhanced visuals' night glows (enhanced/): the light-source parts, found only with a config on, so the DS path
    // does no work. By the source material: one converted material can serve a light and a roof that share a texture
    // (Materials.convert keys by texture), and only the light glows.
    const glows = !!enhancedVisuals() || this.field.everyLook;
    // Where no hour changes the light, what lights the cave.
    const caves = !!enhancedVisuals()?.caves && !need(reg.lights, area.light, 'light').schedule;
    const machine = [...reg.newGame.values()][0]?.healMachine;
    const lifts = [...reg.newGame.values()][0]?.platformLiftProps;
    const boat = [...reg.newGame.values()][0]?.boat;
    // Platform lifts and the boat's props are drawn by the world's view (they move).
    const containment = [...reg.newGame.values()][0]?.containment;
    // The honey trees too: they shake (FieldView.props).
    const honeyTree = [...reg.newGame.values()][0]?.specialEncounters?.honeyTrees.prop;
    const liftProps = new Set<Id>([...(honeyTree ? [honeyTree] : []), ...(containment ? [containment.prop] : []),...(lifts ? [lifts.ironIsland, lifts.pokemonLeague] : []), ...(boat ? [boat.ship, ...boat.bridges, ...(boat.snowpointShip ? [boat.snowpointShip] : [])] : [])]);
    // Outdoors the land and the props the map places take the template's material colours (land_data.c
    // AreaLight_UseGlobalModelAttributes, map_prop.c MapPropManager_Render); indoors both keep their own.
    const indoor = need(reg.lights, area.light, 'light').indoor === true;
    const propColours: MaterialSource = indoor ? 'own' : 'stamped';

    // What never moves is built off the page's thread (bake/bake.ts). The land and its props bind the loaded area's
    // textures, then their own zone's area's (Materials.setTexture).
    const models: BakeJob['models'] = {};
    const model = (id: Id): string => {
      models[id] ??= { gltf: need(reg.models, id, 'model').gltf, animations: modelAnimations.get(id)?.map(animationTarget) ?? [] };
      return id;
    };
    const at = (prop: Prop, { position, rotation, scale }: Pick<ChunkRecord['props'][number], 'position' | 'rotation' | 'scale'>) => ({ model: model(prop.model), position, rotation, scale });
    const placed: ReturnType<typeof at>[] = [];
    const moving: { prop: Prop; ball: boolean; at: ReturnType<typeof at> }[] = [];
    for (const p of chunk.props) {
      const prop = need(reg.props, p.prop, 'prop');
      // Platform lifts move: drawn on their own at FieldView.platformLift (updateLift).
      if (liftProps.has(prop.id)) continue;
      const clips = prop.animations;
      const moves = machine?.screen === prop.id || (clips && (playedOf(prop).length || clips['elevator-up'] || clips['pose-0'] || Object.values(clips).some((a) => a.loop)));
      if (moves) moving.push({ prop, ball: false, at: at(prop, p) });
      else placed.push(at(prop, p));
      // The Pokémon Center's machine, or the Hall of Fame's (the same balls and offsets, decomp hall_of_fame.c).
      if (machine && (prop.id === machine.machine || prop.id === machine.hallOfFame)) {
        const ball = need(reg.props, machine.ball, 'prop');
        for (const offset of HEAL_BALL_OFFSETS) moving.push({ prop: ball, ball: true, at: at(ball, { position: p.position.map((v, k) => v + offset[k]!) as Vec3, rotation: [0, 0, 0], scale: [1, 1, 1] }) });
      }
    }
    const landSets = { set: area.mapTextures, own: own?.mapTextures };
    const propSets = { set: area.propTextures, own: own?.propTextures };
    this.everywhere ??= materials.textureAnimations.map(animationTarget);
    const baking = assets.worker!.bake({
      chunk: chunkId,
      origin: origin.toArray(),
      land: { model: model(chunk.model), sets: landSets, colours: indoor ? 'own' : 'global', sides, goesOn: on },
      props: { sets: propSets, colours: propColours, placed, moving: moving.map((m) => m.at) },
      models,
      animations: this.everywhere,
      light: template,
      view: { x: view.x, y: view.y, z: view.z, w: view.w },
      cards,
      glows,
      caves,
      tops: (enhancedVisuals()?.camera ?? 'off') !== 'off',
    });

    /** A copy of a model that three's own loader reads (AssetCache.rig). */
    const loaded = async (id: Id, gltf: AssetRef) => {
      const { scene, animations } = await assets.model(gltf);
      const root = scene.clone(true);
      return { root, animations, meshes: meshesOf(root).map((mesh) => ({ mesh, src: singleMaterial(mesh, id) })) };
    };
    /** A prop drawn as its own object (doors, looping props): joints can move. */
    const animatedProp = async (prop: Prop, set: AssetRef | undefined, placement: THREE.Matrix4, made: readonly ReturnType<ReturnType<typeof geometriesOf>>[]) => {
      const { gltf } = need(reg.models, prop.model, 'model');
      const rig = await assets.rig(gltf);
      const { root, meshes, animations } = rig ? { ...objectsOf(rig), animations: rig.animations } : await loaded(prop.model, gltf);
      placement.decompose(root.position, root.quaternion, root.scale);
      const converted = await Promise.all(meshes.map(({ src }, i) => materials.convert(src, set, 'color' in made[i]!.geometry.attributes, modelAnimations.get(prop.model), own?.propTextures)));
      for (const [i, { mesh, src }] of meshes.entries()) {
        const { geometry, lit } = made[i]!;
        mesh.geometry = geometry;
        mesh.material = converted[i]!;
        if (lit) mesh.userData.lit = lit;
        // Flowing lava, and the window panes of a building with a moving part (Veilstone's store); its lamps are left as drawn, but for a mod's.
        const { texture, lights, glow: own } = said(src);
        const glow = glows ? glowKind(src.name, texture, lights, own) : null;
        if (glow && (glow !== 'lamp' || own)) Object.assign(mesh.userData, { glow, said: !!own });
      }
      withTranslucentParts(root);
      out.add(root);
      const mixer = new THREE.AnimationMixer(root);
      mixers.push(mixer);
      return { root, animations, meshes, mixer };
    };
    type Animated = Awaited<ReturnType<typeof animatedProp>>;
    const addLooping = (prop: Prop, { animations, mixer }: Animated) => {
      const actions = Object.values(prop.animations!)
        .filter((a) => a.loop)
        .map((a) => {
          const c = animations.find((x) => x.name === a.clip);
          if (!c) throw new Error(`render: prop ${prop.id} glTF has no clip ${a.clip}`);
          const action = mixer.clipAction(c);
          action.play();
          return { action, ticks: a.ticks, periods: a.periods };
        });
      loops.push({ mixer, actions });
    };
    const addPosed = (prop: Prop, { animations, mixer }: Animated) => {
      const actions = Object.fromEntries(Object.entries(prop.animations!).map(([name, a]) => {
        const c = animations.find((x) => x.name === a.clip);
        if (!c) throw new Error(`render: prop ${prop.id} glTF has no clip ${a.clip}`);
        return [name, mixer.clipAction(c)];
      }));
      posed.push({ prop: prop.id, mixer, actions });
    };
    const addDoor = async (prop: Prop, uses: readonly DoorView['anim'][], set: AssetRef | undefined, { mixer, animations, meshes }: Animated, position: THREE.Vector3) => {
      const rests: (() => void)[] = [() => mixer.stopAllAction()];
      // Pattern clips swap the texture on this door's own copies of the materials that bind it.
      const patternTargets = new Map<string, { material: THREE.MeshBasicMaterial; src: THREE.Material | MaterialRecord }[]>();
      const targetsOf = (texture: string) => {
        let list = patternTargets.get(texture);
        if (list) return list;
        list = meshes
          .filter(({ src }) => said(src).texture === texture)
          .map(({ mesh, src }) => {
            const shared = mesh.material as THREE.MeshBasicMaterial;
            const material = fieldOutputs(shared.clone(), shared.userData.fieldOutput);
            ownedMaterials.push(material);
            if (shared.map) pinnedTextures.push(shared.map);
            mesh.material = material;
            rests.push(() => setMap(material, shared.map));
            return { material, src };
          });
        if (!list.length) throw new Error(`render: door ${prop.id} has no material binding its pattern texture ${texture}`);
        patternTargets.set(texture, list);
        return list;
      };
      // Scroll clips (HeartGold's Gym doors, a bike slope's mud) slide this door's own copy of the material's texture.
      let scrolled: THREE.Texture[] | null = null;
      const scrollTargets = (name: string): THREE.Texture[] => {
        scrolled ??= meshes
          .filter(({ src }) => src.name === name)
          .map(({ mesh }) => {
            const shared = mesh.material as THREE.MeshBasicMaterial;
            const material = fieldOutputs(shared.clone(), shared.userData.fieldOutput);
            const map = shared.map!.clone();
            ownedMaterials.push(material);
            ownedTextures.push(map);
            setMap(material, map);
            mesh.material = material;
            rests.push(() => map.offset.set(0, 0));
            return map;
          });
        if (!scrolled.length) throw new Error(`render: door ${prop.id} has no material ${name}`);
        return scrolled;
      };
      const clip = async (use: DoorView['anim'] | 'escalator-2'): Promise<DoorClip> => {
        const a = prop.animations![use];
        if (!a) throw new Error(`render: door ${prop.id} has no ${use} animation`);
        const anim = this.field.reg.textureAnimations.get(a.clip as Id);
        if (anim) {
          if (anim.kind === 'scroll') {
            const { material, frames, translateS, translateT } = anim;
            const maps = scrollTargets(material);
            const at = (v: number[] | number, i: number) => (typeof v === 'number' ? v : v[i]!);
            return {
              ticks: a.ticks,
              pose: (frame) => {
                const i = Math.min(Math.floor(frame), frames - 1);
                for (const m of maps) m.offset.set(at(translateS, i), at(translateT, i));
              },
            };
          }
          if (anim.kind === 'alpha') throw new Error(`render: door ${prop.id} has an alpha animation`);
          const targets = await Promise.all(targetsOf(anim.texture).map(async (t) => {
            const frames = await this.field.materials.patternTextures(t.src, set, anim);
            for (const f of frames) if (f) pinnedTextures.push(f);
            return { material: t.material, frames };
          }));
          return { ticks: a.ticks, pose: (frame) => targets.forEach((t) => setMap(t.material, t.frames[patternAt(anim.frames, Math.floor(frame))]!)) };
        }
        const c = animations.find((x) => x.name === a.clip);
        if (!c) throw new Error(`render: door ${prop.id} glTF has no clip ${a.clip}`);
        // Made as the door first opens: few of a map's do.
        let made: THREE.AnimationAction | undefined;
        return {
          ticks: a.ticks,
          pose: (frame) => {
            const action = (made ??= mixer.clipAction(c).setLoop(THREE.LoopOnce, 1));
            action.clampWhenFinished = true;
            action.play();
            action.time = frame / FRAME_RATE;
            mixer.update(0);
          },
        };
      };
      const clips: Door['clips'] = {};
      for (const use of uses) clips[use] = await clip(use);
      // An escalator's steps are two materials' patterns.
      if (clips.escalator) {
        const [a, b] = [clips.escalator, await clip('escalator-2')];
        clips.escalator = { ticks: a.ticks, pose: (frame) => { a.pose(frame); b.pose(frame); } };
      }
      doors.push({
        tileX: Math.floor((origin.x + position.x) / TILE),
        tileZ: Math.floor((origin.z + position.z) / TILE),
        clips,
        playing: null,
        rest: () => rests.forEach((r) => r()),
      });
    };
    const addElevatorLights = (prop: Prop, { meshes }: Animated) => {
      const clip = (use: 'elevator-up' | 'elevator-down') => {
        const id = prop.animations![use]?.clip;
        const anim = id === undefined ? undefined : this.field.reg.textureAnimations.get(id as Id);
        if (anim?.kind !== 'scroll') throw new Error(`render: elevator lights ${prop.id} ${use} is not a scroll animation`);
        return anim;
      };
      const clips = { up: clip('elevator-up'), down: clip('elevator-down') };
      const materials = meshes
        .filter(({ src }) => src.name === clips.up.material || src.name === clips.down.material)
        .map(({ mesh }) => {
          const shared = mesh.material as THREE.MeshBasicMaterial;
          const material = fieldOutputs(shared.clone(), shared.userData.fieldOutput);
          const map = shared.map?.clone() ?? null;
          material.map = map;
          ownedMaterials.push(material);
          if (map) ownedTextures.push(map);
          mesh.material = material;
          return material;
        });
      if (!materials.length) throw new Error(`render: elevator lights ${prop.id} have no material ${clips.up.material}`);
      elevators.push({ clips, materials });
    };
    /** A healing machine part with its `flash` one-shot pattern, blended against the resting texture (capFlash). */
    const addHealPattern = async (prop: Prop, set: AssetRef | undefined, { root, meshes }: Animated, ball: boolean): Promise<HealPart> => {
      const clip = prop.animations?.flash;
      const anim = clip && this.field.reg.textureAnimations.get(clip.clip as Id);
      if (!clip || !anim || anim.kind !== 'frames') throw new Error(`render: healing machine part ${prop.id} has no flash pattern`);
      const targets = await Promise.all(meshes.filter(({ src }) => said(src).texture === anim.texture).map(async ({ mesh, src }) => {
        const shared = mesh.material as THREE.MeshBasicMaterial;
        const amount = { value: 1 };
        const material = healing(shared, amount);
        ownedMaterials.push(material);
        const { side, transparent } = shared;
        this.field.programs.ask(`healing ${side} ${transparent}`, () => {
          const like = shared.clone();
          like.map = new THREE.Texture();
          return [{ target: fieldTarget(), objects: [drawnWith(healing(like, amount))] }];
        });
        mesh.material = material;
        const frames = await this.field.materials.patternTextures(src, set, anim);
        if (shared.map) pinnedTextures.push(shared.map);
        for (const f of frames) if (f) pinnedTextures.push(f);
        return { material, rest: shared.map, amount, frames };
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
    const baked = await baking;
    const geometryOf = geometriesOf(baked.buffers);
    for (const { id, made } of baked.materials) this.materials.set(id, made);
    for (const [i, { prop, ball, at }] of moving.entries()) {
      const position = new THREE.Vector3(...at.position);
      const rotation = new THREE.Euler(at.rotation[0] * DEG, at.rotation[1] * DEG, at.rotation[2] * DEG);
      const placement = new THREE.Matrix4().compose(position, new THREE.Quaternion().setFromEuler(rotation), new THREE.Vector3(...at.scale));
      const object = await animatedProp(prop, area.propTextures, placement, baked.moving[i]!.map(geometryOf));
      if (ball) (await addHealPattern(prop, area.propTextures, object, true)).root.visible = false;
      else if (playedOf(prop).length) for (const uses of playedOf(prop)) await addDoor(prop, uses, area.propTextures, object, position);
      else if (prop.animations?.['elevator-up']) addElevatorLights(prop, object);
      else if (machine?.screen === prop.id) await addHealPattern(prop, area.propTextures, object, false);
      else if (prop.animations && Object.values(prop.animations).some((a) => a.loop)) addLooping(prop, object);
      else addPosed(prop, object);
    }
    const { rested, unrested } = baked.cardFeet;
    for (const foot of unrested) this.field.reportOnce(`card:${chunkId}`, 'render:card', `chunk ${chunkId}: a texture card at ${foot.map(Math.round).join(',')} has no map surface beyond it (drawn as placed)`);
    out.userData.cardFeet = rested.map((foot) => new THREE.Vector3(...foot));
    if (baked.land) out.userData.land = baked.land;
    keepCeilings(out, baked.overhead);
    if (baked.tops) keepTops(out, baked.tops);
    const converted = await Promise.all(baked.meshes.map(({ material: id }) => {
      const hit = this.convertedResolved.get(id);
      if (hit) materials.touchMaterial(hit);
      return loadOnce(this.converted, id, async () => {
        const { material, model, of, vertexColors } = this.materials.get(id)!;
        const { set, own } = of === 'land' ? landSets : propSets;
        const m = await materials.convert(material, set, vertexColors, modelAnimations.get(model as Id), own);
        this.convertedResolved.set(id, m);
        return m;
      });
    }));
    for (const [i, baking] of baked.meshes.entries()) {
      const { glow, cave, said } = baking;
      const { geometry, lit } = geometryOf(baking);
      const mesh = new THREE.Mesh(geometry, converted[i]!);
      // It stands where the chunk does.
      mesh.matrixAutoUpdate = false;
      if (glow) Object.assign(mesh.userData, { glow, said });
      if (cave) mesh.userData.cave = cave;
      if (lit) mesh.userData.lit = lit;
      out.add(mesh);
    }
    withTranslucentParts(out);
    out.userData.lightKey = lightKey;
    if (glows) out.userData.glows = meshesOf(out).filter((m) => !!m.userData.glow || !!m.userData.cave);
    return { group: out, doors, loops, posed, healBalls, elevators, ownedMaterials, ownedTextures, pinnedTextures, mixers };
  }

  /** Marks pattern-animation frame and resting textures held by live doors and healing machines. */
  liveSources(out: Set<TextureSource>): void {
    for (const c of this.byCell.values()) {
      if (!c.built) continue;
      for (const t of c.built.pinnedTextures) out.add(t.source);
    }
    for (const f of this.floors.values()) {
      for (const c of f.chunks) for (const t of c.pinnedTextures) out.add(t.source);
    }
  }

  /** Drops converted material aliases that `Materials.prune` evicted so future chunks re-convert cleanly. */
  pruneConverted(evicted: ReadonlySet<THREE.Material>): void {
    if (!evicted.size) return;
    for (const [id, m] of this.convertedResolved) {
      if (!evicted.has(m)) continue;
      this.convertedResolved.delete(id);
      this.converted.delete(id);
    }
  }

  /** Drops every chunk and floor; builds under way are dropped as they finish. */
  clear(): void {
    for (const c of this.byCell.values()) this.dropChunk(c);
    this.byCell.clear();
    for (const zone of [...this.floors.keys()]) this.dropFloor(zone);
  }

  /**
   * The Distortion World's other floors (`DistortionView.floors` past the first): every chunk of each, built once
   * at its floor's offset with the current area's textures and light (the DS loads the inactive floor whole).
   */
  updateFloors(floors: NonNullable<FieldView['distortion']>['floors'], area: Area): void {
    const want = new Set(floors.slice(1).map((f) => f.zone));
    for (const zone of [...this.floors.keys()]) if (!want.has(zone)) this.dropFloor(zone);
    for (const f of floors.slice(1)) {
      if (this.floors.has(f.zone)) continue;
      const matrix = need(this.field.reg.matrices, f.matrix, 'matrix');
      const entry: { chunks: BuiltChunk[]; pending: number; cancelled: boolean } = { chunks: [], pending: 0, cancelled: false };
      this.floors.set(f.zone, entry);
      matrix.chunks.forEach((chunk, cell) => {
        if (!chunk) return;
        const mx = cell % matrix.width;
        const mz = Math.floor(cell / matrix.width);
        const origin = new THREE.Vector3(mx * CHUNK_SIZE + CHUNK_SIZE / 2 + f.offset[0], (matrix.altitudes?.[cell] ?? 0) * 8 + f.offset[1], mz * CHUNK_SIZE + CHUNK_SIZE / 2 + f.offset[2]);
        entry.pending++;
        void this.buildChunk(chunk, area, this.field.viewToWorld(), origin, null, [])
          .then((built) => {
            if (entry.cancelled) {
              disposeBuiltChunk(built);
              return;
            }
            built.group.position.copy(origin);
            entry.chunks.push(built);
            this.field.scene.add(built.group);
          })
          .catch(this.field.failed(`floor chunk ${chunk}`))
          .finally(() => entry.pending--);
      });
    }
  }

  private dropFloor(zone: Id): void {
    const entry = this.floors.get(zone)!;
    entry.cancelled = true;
    for (const c of entry.chunks) {
      this.field.scene.remove(c.group);
      disposeBuiltChunk(c);
      this.drops++;
    }
    this.floors.delete(zone);
  }

  private dropChunk(entry: ChunkEntry): void {
    entry.cancelled = true;
    if (!entry.built) return;
    this.field.scene.remove(entry.built.group);
    disposeBuiltChunk(entry.built);
    entry.group = null;
    entry.built = null;
    this.drops++;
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
    const r = this.field.reach;
    // Land lower than the target is seen farther off past it, by about as much as it is lower.
    const below = Math.max(0, target.y);
    const inView = (mx: number, mz: number) =>
      (mx + 1) * CHUNK_SIZE > target.x + r.minX - VIEW_MARGIN && mx * CHUNK_SIZE < target.x + r.maxX + VIEW_MARGIN && (mz + 1) * CHUNK_SIZE > target.z + r.minZ - VIEW_MARGIN - below && mz * CHUNK_SIZE < target.z + r.maxZ + VIEW_MARGIN;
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
  update(view: FieldView, world: THREE.Vector3): void {
    const matrix = need(this.field.reg.matrices, view.matrix, 'matrix');
    // A Distortion World room's land stands at its offset in the shared space (FieldView.distortion).
    const offset = new THREE.Vector3(...(view.distortion?.floors[0]?.offset ?? [0, 0, 0]));
    const target = world.clone().sub(offset);
    // The area of the last map load, not the zone under the camera (FieldView.area).
    const area = need(this.field.reg.areas, view.area, 'area');
    const sky = !!need(this.field.reg.lights, area.light, 'light').schedule;
    const wanted = this.wantedCells(view, target, matrix.width, matrix.height);
    this.viewCells = new Set([...wanted].filter(([, d]) => d === 0).map(([cell]) => cell));
    const cx = Math.floor(target.x / CHUNK_SIZE);
    const cz = Math.floor(target.z / CHUNK_SIZE);
    for (const [cell, entry] of this.byCell) {
      const mx = cell % matrix.width;
      const mz = Math.floor(cell / matrix.width);
      if (!wanted.has(cell) && Math.max(Math.abs(mx - cx), Math.abs(mz - cz)) >= DROP_DISTANCE) {
        this.dropChunk(entry);
        this.byCell.delete(cell);
      }
    }
    for (const [cell] of [...wanted].sort((a, b) => a[1] - b[1])) {
      if (!matrix.chunks[cell] || this.byCell.has(cell)) continue;
      this.byCell.set(cell, { cell, group: null, built: null, cancelled: false, started: false });
    }
    const queued = [...this.byCell.values()].filter((c) => !c.started && !c.cancelled).sort((a, b) => (wanted.get(a.cell) ?? 9) - (wanted.get(b.cell) ?? 9));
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
      const own = cellZone ? need(this.field.reg.areas, need(this.field.reg.zones, cellZone, 'zone').area, 'area') : null;
      void this.buildChunk(matrix.chunks[cell]!, area, this.field.viewToWorld(), origin, own, sky ? foldedSides(matrix, cell) : [], goesOn(matrix, cell))
        .then((built) => {
          this.field.stats.chunkBuilds++;
          if (entry.cancelled) {
            disposeBuiltChunk(built);
            return;
          }
          const { group } = built;
          group.position.copy(origin);
          // Built under a template the clock has since passed: light it with the current one.
          if (group.userData.lightKey !== this.field.lightKey) relight(group, this.field.lightTemplate, this.field.viewToWorld());
          entry.group = group;
          entry.built = built;
          if (group.userData.land) this.partCells++;
          this.field.scene.add(group);
        })
        .catch(this.field.failed(`chunk ${matrix.chunks[cell]}`))
        .finally(() => this.builds--);
    }
  }

  /** Poses door props from the world's door list (closed at rest when not listed). */
  updateDoors(doors: readonly DoorView[], alpha: number): void {
    this.field.stats.doors = 0;
    this.field.stats.doorsPosed = 0;
    for (const chunk of this.byCell.values()) {
      for (const door of chunk.built?.doors ?? []) {
        this.field.stats.doors++;
        const want = doors.find((d) => d.z === door.tileZ && Math.abs(d.x - door.tileX) <= 1 && door.clips[d.anim]);
        if (!want) {
          if (door.playing) {
            door.rest();
            door.playing = null;
          }
          continue;
        }
        this.field.stats.doorsPosed++;
        const clip = door.clips[want.anim]!;
        if (door.playing !== clip) {
          door.rest();
          door.playing = clip;
        }
        const frame = Math.max(0, Math.min(want.tick - 1 + alpha, clip.ticks - 1));
        clip.pose(want.reverse ? clip.ticks - 1 - frame : frame);
      }
    }
  }

  /** The elevator lights play the view's direction at its frame (frames loop), or rest at no offset. */
  updateElevators(lights: FieldView['elevatorLights']): void {
    for (const chunk of this.byCell.values())
      for (const e of chunk.built?.elevators ?? []) {
        const anim = lights ? e.clips[lights.direction] : null;
        const i = lights && anim ? lights.tick % anim.frames : 0;
        const at = (v: number[] | number) => (typeof v === 'number' ? v : v[i]!);
        for (const m of e.materials) m.map?.offset.set(anim ? at(anim.translateS) : 0, anim ? at(anim.translateT) : 0);
      }
  }

  /** Looping props follow the simulation clock (one DS frame per tick), interpolated. */
  updateLoops(alpha: number, period: DayPeriod): void {
    const t = this.field.state.tick + alpha;
    for (const chunk of this.byCell.values())
      for (const l of chunk.built?.loops ?? []) {
        for (const { action, ticks, periods } of l.actions) {
          action.enabled = !periods || periods.includes(period);
          action.time = (t % ticks) / FRAME_RATE;
        }
        l.mixer.update(0);
      }
  }

  /** The props a map feature poses by joint clip (`FeaturesView.propPoses`). */
  updatePosed(poses: NonNullable<FieldView['features']>['propPoses'] = []): void {
    for (const chunk of this.byCell.values())
      for (const p of chunk.built?.posed ?? []) {
        const pose = poses.find((x) => x.prop === p.prop);
        for (const [name, action] of Object.entries(p.actions)) {
          if (name !== pose?.clip) {
            action.stop();
            continue;
          }
          action.play();
          action.time = pose.tick / FRAME_RATE;
        }
        p.mixer.update(0);
      }
  }

  /** The light-source meshes of the built chunks, for the enhanced night glows. */
  glowList(): THREE.Mesh[] {
    return [...this.byCell.values()].flatMap((c) => (c.group?.userData.glows as THREE.Mesh[] | undefined) ?? []);
  }

  /** The built chunks. */
  ground(): THREE.Object3D[] {
    return [...this.byCell.values()].flatMap((c) => (c.group ? [c.group] : []));
  }

  /** The healing machine's balls placed so far, and its flash. */
  updateHealMachine(machine: FieldView['healMachine']): void {
    const balls = machine?.balls ?? 0;
    for (const chunk of this.byCell.values()) {
      let i = 0;
      for (const part of chunk.built?.healBalls ?? []) {
        if (part.ball) part.root.visible = i++ < balls;
        part.pose(machine?.frame);
      }
    }
  }
}
