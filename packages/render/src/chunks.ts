import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { DayPeriod, Id } from '@opensinnoh/core';
import type { Area, AssetRef, Camera as CameraRecord, DoorView, GameState, Matrix, Prop, Registries, TextureAnimation } from '@opensinnoh/contracts';
import { CHUNK_SIZE, TILE, type FieldView, type Vec3 } from '@opensinnoh/world';
import { disposeGeometries, type AssetCache } from './assets.ts';
import { cameraOffset, DEG } from './camera.ts';
import type { Land } from './camera-hold.ts';
import { cardFoot, restCards } from './cards.ts';
import { Composite, fieldOutputs } from './composite.ts';
import { enhancedVisuals } from './enhanced/config.ts';
import { caveLight, type CaveLight, glowKind, type GlowKind } from './enhanced/light-sources.ts';
import { capFlash } from './flash.ts';
import type { LightTemplate } from './lighting.ts';
import { lightMesh, meshesOf, relight, singleMaterial, type Lit, type MaterialSource } from './lit.ts';
import { Materials, patternAt, withTranslucentParts } from './materials.ts';
import { need } from './records.ts';
import { withSkirts, type Side } from './skirts.ts';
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
/** A few chunks are smaller than their cell (Mt. Coronet's slopes). Plain black land is a cave's dark, not ground (Turnback Cave's rooms). */
export function landOf(land: readonly THREE.BufferGeometry[]): Land {
  const { min, max } = land.filter((g) => !black(g)).reduce((all, g) => all.union(new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute)), new THREE.Box3());
  const from = (v: number) => THREE.MathUtils.clamp(v + CHUNK_SIZE / 2, 0, CHUNK_SIZE);
  return { minX: from(min.x), maxX: from(max.x), minZ: from(min.z), maxZ: from(max.z) };
}

function black({ attributes: { color } }: THREE.BufferGeometry): boolean {
  if (!color) return false;
  for (let i = 0; i < color.count; i++) if (color.getX(i) || color.getY(i) || color.getZ(i)) return false;
  return true;
}

/** Where a cell's land folds down: beside a chunk, and to the south always, where a view may reach just under trees at the map's end. */
function foldedSides({ width, chunks }: Matrix, cell: number): Side[] {
  const x = cell % width;
  return ['south', ...(x + 1 < width && chunks[cell + 1] ? ['east' as const] : []), ...(x > 0 && chunks[cell - 1] ? ['west' as const] : [])];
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

interface ChunkEntry {
  cell: number;
  group: THREE.Group | null;
  doors: Door[];
  loops: LoopingProp[];
  posed: PosedProp[];
  healBalls: HealPart[];
  elevators: ElevatorLights[];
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
  private readonly floors = new Map<Id, { groups: THREE.Group[]; pending: number; cancelled: boolean }>();
  /** Builds under way (MAX_BUILDS). */
  private builds = 0;

  constructor(private readonly field: ChunkField) {}

  /** A floor or a chunk in view still builds; the ones around may too (they come into view only as the camera moves). */
  loading(): boolean {
    for (const f of this.floors.values()) if (f.pending > 0) return true;
    for (const c of this.byCell.values()) if (!c.group && !c.cancelled && this.viewCells.has(c.cell)) return true;
    return false;
  }

  /** How many chunks were built whose land is smaller than their cell. */
  partCells = 0;

  /** Where the land of a cell's chunk is, from the cell's corner: all of the cell until the chunk is built. */
  readonly landIn = (cell: number): Land => (this.byCell.get(cell)?.group?.userData.land as Land | undefined) ?? WHOLE_CELL;

  /** A built chunk holds a looping prop. */
  looping(): boolean {
    for (const c of this.byCell.values()) if (c.loops.length) return true;
    return false;
  }

  /**
   * Chunk model + props, merged per material in chunk-local coordinates; doors stay separate objects. `sides`: where the
   * land's edge folds down (skirts.ts).
   */
  private async buildChunk(chunkId: Id, area: Area, view: THREE.Quaternion, origin: THREE.Vector3, own: Area | null, sides: readonly Side[]): Promise<{ group: THREE.Group; doors: Door[]; loops: LoopingProp[]; posed: PosedProp[]; healBalls: HealPart[]; elevators: ElevatorLights[] }> {
    const chunk = need(this.field.reg.chunks, chunkId, 'chunk');
    const template = this.field.lightTemplate;
    const lightKey = this.field.lightKey;
    const parts: { geometry: THREE.BufferGeometry; material: THREE.Material; lit: Lit | null; glow: GlowKind | null; cave: CaveLight | null; said: boolean }[] = [];
    // Texture cards (cards.ts) slide over the ground only under a perspective camera.
    const cards: { geometry: THREE.BufferGeometry; foot: THREE.Vector3 }[] = [];
    const camera = this.field.fieldCamera!;
    const viewDirection = cameraOffset(camera, new THREE.Vector3()).negate().normalize();
    const out = new THREE.Group();
    const doors: Door[] = [];
    const loops: LoopingProp[] = [];
    const posed: PosedProp[] = [];
    const healBalls: HealPart[] = [];
    const elevators: ElevatorLights[] = [];
    // Enhanced visuals' night glows (enhanced/): the light-source parts, found only with a config on, so the DS path
    // does no work. By the source material: one converted material can serve a light and a roof that share a texture
    // (Materials.convert keys by texture), and only the light glows.
    const glowing = !!enhancedVisuals() || this.field.everyLook;
    const glowOf = (src: THREE.Material) => (glowing ? glowKind(src.name, Materials.textureName(src), (src.userData.lantern as { lights?: number } | undefined)?.lights, Materials.glow(src)) : null);
    // Where no hour changes the light, what lights the cave.
    const caves = !!enhancedVisuals()?.caves && !need(this.field.reg.lights, area.light, 'light').schedule;
    const machine = [...this.field.reg.newGame.values()][0]?.healMachine;
    const lifts = [...this.field.reg.newGame.values()][0]?.platformLiftProps;
    const boat = [...this.field.reg.newGame.values()][0]?.boat;
    // Platform lifts and the boat's props are drawn by the world's view (they move).
    const containment = [...this.field.reg.newGame.values()][0]?.containment;
    // The honey trees too: they shake (FieldView.props).
    const honeyTree = [...this.field.reg.newGame.values()][0]?.specialEncounters?.honeyTrees.prop;
    const liftProps = new Set<Id>([...(honeyTree ? [honeyTree] : []), ...(containment ? [containment.prop] : []),...(lifts ? [lifts.ironIsland, lifts.pokemonLeague] : []), ...(boat ? [boat.ship, ...boat.bridges, ...(boat.snowpointShip ? [boat.snowpointShip] : [])] : [])]);
    // Outdoors the land and the props the map places take the template's material colours (land_data.c
    // AreaLight_UseGlobalModelAttributes, map_prop.c MapPropManager_Render); indoors both keep their own.
    const indoor = need(this.field.reg.lights, area.light, 'light').indoor === true;
    const propColours: MaterialSource = indoor ? 'own' : 'stamped';
    const lit = (mesh: THREE.Mesh, geometry: THREE.BufferGeometry, world: THREE.Matrix4 | null, source: MaterialSource) => lightMesh(singleMaterial(mesh, 'model'), geometry, world, template, view, source);
    /** Lit prop meshes keep their normals for a relight (`Lit`). */
    const litMesh = (mesh: THREE.Mesh, geometry: THREE.BufferGeometry) => {
      const l = lit(mesh, geometry, mesh.matrixWorld, propColours);
      if (l) mesh.userData.lit = l;
    };
    const add = async (modelId: Id, set: AssetRef | undefined, placement: THREE.Matrix4, once: boolean, source: MaterialSource, ownSet?: AssetRef) => {
      const ref = need(this.field.reg.models, modelId, 'model').gltf;
      const { scene: root } = await this.field.assets.model(ref);
      root.updateMatrixWorld(true);
      const meshes = meshesOf(root);
      const placed = meshes.map((mesh) => (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(new THREE.Matrix4().multiplyMatrices(placement, mesh.matrixWorld)));
      if (modelId === chunk.model) {
        const land = landOf(placed);
        if (land.maxX - land.minX < CHUNK_SIZE || land.maxZ - land.minZ < CHUNK_SIZE) out.userData.land = land;
      }
      for (const [i, geometry] of (modelId === chunk.model ? withSkirts(placed, sides, meshes.map((m) => singleMaterial(m, modelId).transparent)) : placed).entries()) {
        const mesh = meshes[i]!;
        const src = singleMaterial(mesh, modelId);
        // First the light: it is the vertex colours of a model that brings none (a mod's).
        const l = lit(mesh, geometry, null, source);
        const material = await this.field.materials.convert(src, set, 'color' in geometry.attributes, this.field.modelAnimations.get(modelId), ownSet);
        const glow = glowOf(src);
        // A card is a whole prop model; one quad of a larger model belongs to that model's shape.
        const foot = camera.projection === 'perspective' && meshes.length === 1 ? cardFoot(geometry, material) : null;
        if (foot) cards.push({ geometry, foot });
        parts.push({ geometry, material, lit: l, glow, cave: caves ? caveLight(src.name, Materials.textureName(src)) : null, said: !!Materials.glow(src) });
      }
      if (once) this.field.assets.copied(ref);
    };
    /** A prop drawn as its own object (doors, looping props): joints can move. */
    const animatedProp = async (prop: Prop, set: AssetRef | undefined, placement: THREE.Matrix4) => {
      const { scene, animations } = await this.field.assets.model(need(this.field.reg.models, prop.model, 'model').gltf);
      const root = scene.clone(true);
      placement.decompose(root.position, root.quaternion, root.scale);
      root.updateMatrixWorld(true);
      const meshes: { mesh: THREE.Mesh; src: THREE.Material }[] = [];
      for (const mesh of meshesOf(root)) {
        const src = singleMaterial(mesh, prop.model);
        const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
        litMesh(mesh, geometry);
        // Flowing lava, and the window panes of a building with a moving part (Veilstone's store); its lamps are left as drawn, but for a mod's.
        const said = Materials.glow(src);
        const glow = glowOf(src);
        if (glow && (glow !== 'lamp' || said)) Object.assign(mesh.userData, { glow, said: !!said });
        mesh.geometry = geometry;
        mesh.material = await this.field.materials.convert(src, set, 'color' in geometry.attributes, this.field.modelAnimations.get(prop.model), own?.propTextures);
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
          return { action, ticks: a.ticks, periods: a.periods };
        });
      loops.push({ mixer, actions });
    };
    const addPosed = async (prop: Prop, set: AssetRef | undefined, placement: THREE.Matrix4) => {
      const { animations, mixer } = await animatedProp(prop, set, placement);
      const actions = Object.fromEntries(Object.entries(prop.animations!).map(([name, a]) => {
        const c = animations.find((x) => x.name === a.clip);
        if (!c) throw new Error(`render: prop ${prop.id} glTF has no clip ${a.clip}`);
        return [name, mixer.clipAction(c)];
      }));
      posed.push({ prop: prop.id, mixer, actions });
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
      // Scroll clips (HeartGold's Gym doors) slide this door's own copy of the material's texture.
      let scrolled: THREE.Texture[] | null = null;
      const scrollTargets = (name: string): THREE.Texture[] => {
        scrolled ??= meshes
          .filter(({ src }) => src.name === name)
          .map(({ mesh }) => {
            const shared = mesh.material as THREE.MeshBasicMaterial;
            const material = fieldOutputs(shared.clone(), shared.userData.fieldOutput);
            const map = shared.map!.clone();
            setMap(material, map);
            mesh.material = material;
            rests.push(() => map.offset.set(0, 0));
            return map;
          });
        if (!scrolled.length) throw new Error(`render: door ${prop.id} has no material ${name}`);
        return scrolled;
      };
      const clip = async (use: DoorView['anim']): Promise<DoorClip> => {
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
          const targets = await Promise.all(targetsOf(anim.texture).map(async (t) => ({ material: t.material, frames: await this.field.materials.patternTextures(t.src, set, anim) })));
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
      const anim = clip && this.field.reg.textureAnimations.get(clip.clip as Id);
      if (!clip || !anim || anim.kind !== 'frames') throw new Error(`render: healing machine part ${prop.id} has no flash pattern`);
      const targets = await Promise.all(meshes.filter(({ src }) => Materials.textureName(src) === anim.texture).map(async ({ mesh, src }) => {
        const shared = mesh.material as THREE.MeshBasicMaterial;
        const amount = { value: 1 };
        const material = healing(shared, amount);
        const { side, transparent } = shared;
        this.field.programs.ask(`healing ${side} ${transparent}`, () => {
          const like = shared.clone();
          like.map = new THREE.Texture();
          return [{ target: new Composite().target, objects: [drawnWith(healing(like, amount))] }];
        });
        mesh.material = material;
        return { material, rest: shared.map, amount, frames: await this.field.materials.patternTextures(src, set, anim) };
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
      const { scene } = await this.field.assets.model(need(this.field.reg.models, modelId, 'model').gltf);
      await Promise.all(meshesOf(scene).map((mesh) => this.field.materials.convert(singleMaterial(mesh, modelId), area.propTextures, 'color' in mesh.geometry.attributes, this.field.modelAnimations.get(modelId), own?.propTextures)));
    };
    const propModels = new Set<Id>();
    for (const p of chunk.props) {
      const prop = need(this.field.reg.props, p.prop, 'prop');
      if (liftProps.has(prop.id)) continue;
      propModels.add(prop.model);
      if (machine && (prop.id === machine.machine || prop.id === machine.hallOfFame)) propModels.add(need(this.field.reg.props, machine.ball, 'prop').model);
    }
    // The land and its props bind the loaded area's textures, then their own zone's area's (Materials.setTexture).
    await Promise.all([add(chunk.model, area.mapTextures, new THREE.Matrix4(), true, indoor ? 'own' : 'global', own?.mapTextures), ...[...propModels].map(warm)]);
    for (const p of chunk.props) {
      const position = new THREE.Vector3(...p.position);
      const placement = new THREE.Matrix4().compose(position, new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rotation[0] * DEG, p.rotation[1] * DEG, p.rotation[2] * DEG)), new THREE.Vector3(...p.scale));
      const prop = need(this.field.reg.props, p.prop, 'prop');
      // Platform lifts move: drawn on their own at FieldView.platformLift (updateLift).
      if (liftProps.has(prop.id)) continue;
      if (prop.animations?.open || prop.animations?.['pc-on']) await addDoor(prop, area.propTextures, placement, position);
      else if (prop.animations?.['elevator-up']) await addElevatorLights(prop, area.propTextures, placement);
      else if (machine?.screen === prop.id) await addHealPattern(prop, area.propTextures, placement, false);
      else if (prop.animations && Object.values(prop.animations).some((a) => a.loop)) await addLooping(prop, area.propTextures, placement);
      else if (prop.animations?.['pose-0']) await addPosed(prop, area.propTextures, placement);
      else await add(prop.model, area.propTextures, placement, false, propColours, own?.propTextures);
      // The Pokémon Center's machine, or the Hall of Fame's (the same balls and offsets, decomp hall_of_fame.c).
      if (machine && (prop.id === machine.machine || prop.id === machine.hallOfFame)) {
        const ball = need(this.field.reg.props, machine.ball, 'prop');
        for (const offset of HEAL_BALL_OFFSETS) {
          const at = new THREE.Matrix4().compose(position.clone().add(new THREE.Vector3(...offset)), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
          (await addHealPattern(ball, area.propTextures, at, true)).root.visible = false;
        }
      }
    }
    // Texture cards rest their art on the map (cards.ts), on any other static geometry of the chunk.
    const cardGeometries = new Set(cards.map((c) => c.geometry));
    const { rested, unrested } = restCards(cards, parts.map((p) => p.geometry).filter((g) => !cardGeometries.has(g)), viewDirection);
    for (const foot of unrested) this.field.reportOnce(`card:${chunkId}`, 'render:card', `chunk ${chunkId}: a texture card at ${foot.toArray().map(Math.round).join(',')} has no map surface beyond it (drawn as placed)`);
    out.userData.cardFeet = rested;
    // One mesh per material, attribute set, light mask and glow; a lit mesh keeps its parts' normals in order.
    const groups = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[]; lits: Lit[]; glow: GlowKind | null; cave: CaveLight | null; said: boolean }>();
    for (const { geometry, material, lit: l, glow, cave, said } of parts) {
      const key = `${material.uuid}|${Object.keys(geometry.attributes).sort().join(',')}|${l ? `${l.mask}|${JSON.stringify(l.own ?? null)}` : '-'}|${glow ?? '-'}|${cave ?? '-'}|${said}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { material, geometries: [], lits: [], glow, cave, said }));
      g.geometries.push(geometry);
      if (l) g.lits.push(l);
    }
    for (const { material, geometries, lits, glow, cave, said } of groups.values()) {
      const merged = geometries.length === 1 ? geometries[0]! : mergeGeometries(geometries);
      if (!merged) throw new Error(`render: could not merge chunk ${chunkId} geometry for ${material.name}`);
      for (const g of geometries) if (g !== merged) g.dispose();
      const mesh = new THREE.Mesh(merged, material);
      // It stands where the chunk does.
      mesh.matrixAutoUpdate = false;
      if (glow) Object.assign(mesh.userData, { glow, said });
      if (cave) mesh.userData.cave = cave;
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
    if (glowing) out.userData.glows = meshesOf(out).filter((m) => !!m.userData.glow || !!m.userData.cave);
    return { group: out, doors, loops, posed, healBalls, elevators };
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
      const entry: { groups: THREE.Group[]; pending: number; cancelled: boolean } = { groups: [], pending: 0, cancelled: false };
      this.floors.set(f.zone, entry);
      matrix.chunks.forEach((chunk, cell) => {
        if (!chunk) return;
        const mx = cell % matrix.width;
        const mz = Math.floor(cell / matrix.width);
        const origin = new THREE.Vector3(mx * CHUNK_SIZE + CHUNK_SIZE / 2 + f.offset[0], (matrix.altitudes?.[cell] ?? 0) * 8 + f.offset[1], mz * CHUNK_SIZE + CHUNK_SIZE / 2 + f.offset[2]);
        entry.pending++;
        void this.buildChunk(chunk, area, this.field.viewToWorld(), origin, null, [])
          .then(({ group }) => {
            if (entry.cancelled) return;
            group.position.copy(origin);
            entry.groups.push(group);
            this.field.scene.add(group);
          })
          .catch(this.field.failed(`floor chunk ${chunk}`))
          .finally(() => entry.pending--);
      });
    }
  }

  private dropFloor(zone: Id): void {
    const entry = this.floors.get(zone)!;
    entry.cancelled = true;
    for (const g of entry.groups) {
      this.field.scene.remove(g);
      disposeGeometries(g);
    }
    this.floors.delete(zone);
  }

  private dropChunk(entry: ChunkEntry): void {
    entry.cancelled = true;
    if (!entry.group) return;
    this.field.scene.remove(entry.group);
    disposeGeometries(entry.group);
    for (const d of entry.doors) d.rest();
    for (const l of [...entry.loops, ...entry.posed]) l.mixer.stopAllAction();
    // Each prop's own copies, for its scroll.
    for (const e of entry.elevators) for (const m of e.materials) m.map?.dispose();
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
      this.byCell.set(cell, { cell, group: null, doors: [], loops: [], posed: [], healBalls: [], elevators: [], cancelled: false, started: false });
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
      void this.buildChunk(matrix.chunks[cell]!, area, this.field.viewToWorld(), origin, own, sky ? foldedSides(matrix, cell) : [])
        .then(({ group, doors, loops, posed, healBalls, elevators }) => {
          this.field.stats.chunkBuilds++;
          if (entry.cancelled) {
            disposeGeometries(group);
            return;
          }
          group.position.copy(origin);
          // Built under a template the clock has since passed: light it with the current one.
          if (group.userData.lightKey !== this.field.lightKey) relight(group, this.field.lightTemplate, this.field.viewToWorld());
          entry.group = group;
          if (group.userData.land) this.partCells++;
          entry.doors = doors;
          entry.loops = loops;
          entry.posed = posed;
          entry.healBalls = healBalls;
          entry.elevators = elevators;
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
      for (const door of chunk.doors) {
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
        clip.pose(Math.max(0, Math.min(want.tick - 1 + alpha, clip.ticks - 1)));
      }
    }
  }

  /** The elevator lights play the view's direction at its frame (frames loop), or rest at no offset. */
  updateElevators(lights: FieldView['elevatorLights']): void {
    for (const chunk of this.byCell.values())
      for (const e of chunk.elevators) {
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
      for (const l of chunk.loops) {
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
      for (const p of chunk.posed) {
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
      for (const part of chunk.healBalls) {
        if (part.ball) part.root.visible = i++ < balls;
        part.pose(machine?.frame);
      }
    }
  }
}
