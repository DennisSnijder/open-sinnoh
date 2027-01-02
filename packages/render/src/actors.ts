import * as THREE from 'three';
import type { Id } from '@opensinnoh/core';
import type { BillboardSprite, Facing, GameState, ModelSprite, Registries, TextureAnimation } from '@opensinnoh/contracts';
import { DELTA, TILE, type ActorView, type FieldView, type MapGrid, type Vec3 } from '@opensinnoh/world';
import { collectTreeRefs, disposeGeometries, disposeTree, type AssetCache, type TextureSource } from './assets.ts';
import { meshesOf } from './lit.ts';
import type { Figure, Standing } from './cutaway.ts';
import { REFLECTION } from './water.ts';
import { BILLBOARD_BACK, billboardMaterial, feetOnGround, figureOf, type Footing, footings, reflectionMaterial, slopeDepthLift, type Upright, uprightAt } from './billboard.ts';
import { DEG } from './camera.ts';
import { ceilingsFor, climbTop, type Ceiling } from './ceilings.ts';
import { fieldOutputs, type FieldOutput } from './composite.ts';
import { ACTOR_ORDER, underActors } from './draw-order.ts';
import { MOUNT } from './effects.ts';
import { SHADOW_ALPHA_STEP, SHADOW_BY_PERIOD, SHADOW_SCALE_STEP } from './lighting.ts';
import type { Caster } from './enhanced/cast-shadows.ts';
import { sharedLightClone, type MaterialSource } from './lit.ts';
import { photoMode } from './photo.ts';
import { need } from './records.ts';
import { arrived, onTheWayIn, wayIn } from './scene-edges.ts';

/** The round shadow's place from the character's. */
const SHADOW_X = -0.5;
const SHADOW_Z = 1;

/**
 * The DS anchors a character quad's bottom edge at the object position plus 6 units south (decomp
 * ov5_021EDEB4). Its depth is the DS quad's, no further back than the object's own position (billboard.ts).
 */
const BILLBOARD_ANCHOR_Z = 6;
/** From so far out (`ActorField.reachOf`) the DS's own picture shows less than half of a character. */
const DS_EDGE = 0.95;
/** The alpha test of the characters' sprites. */
const SOLID = 0.5;
/** The player's local id in `ActorView` (decomp LOCALID_PLAYER). */
export const LOCALID_PLAYER = 255;
/** Character shadow ellipse (world units, x by z) and opacity. */
const SHADOW_SIZE = [14, 8] as const;
const SHADOW_OPACITY = 0.4;
/**
 * The DS shadow model (fldeff `kage`, FIELD_EFFECT_SHADOW) under each character: offset (−0.5, 1) in
 * x/z, alpha and x/z scale by time of day (ov5_021F134C.c; `SHADOW_BY_PERIOD`). Not drawn on the tiles
 * where the DS hides it (map_object_move.c).
 */
const NO_SHADOW = /^(TALL_GRASS|VERY_TALL_GRASS|WATER_RIVER|WATER_SEA|WATERFALL|PUDDLE|SHALLOW_WATER|SNOW_.*|MUD.*|REFLECTIVE)$/;
/**
 * Reflections (FIELD_EFFECT_RENDERER_01, ov5_021F17B8.c): a character on, or just north of, a puddle, river or
 * reflective tile is mirrored by a camera-facing quad hanging from 7 units north of it and 12 units under the ground
 * (16 under river water), with an x-scale wobble of ±1/8 over 32 ticks on river water and splashing puddles. The
 * quad's own depth would put most of it behind a shallow water bed (Pastoria City's and Route 212's puddles lie 16
 * units deep) where the DS shows the whole reflection, so its fragments take the depth of a plane `REFLECTION_PLANE`
 * under the character's ground instead (the angled and the photo camera move it: water.ts REFLECTION): the opaque ground in front hides it, and it shows through the water of the
 * reflective tiles down to their bed.
 */
const REFLECTS: Record<string, { wobble: boolean; depth: number }> = {
  PUDDLE: { wobble: true, depth: 12 },
  WATER_RIVER: { wobble: true, depth: 16 },
  REFLECTIVE: { wobble: false, depth: 12 },
  PUDDLE_NO_SPLASHING: { wobble: false, depth: 12 },
};
/** How far under the character's ground the reflection's depth plane lies: under the black outside the Hall of Fame's doors (2), which hides it on the DS too. */
const REFLECTION_PLANE = 3;
/**
 * The '!' emote (decomp ov5_021F5A10.c): drawn at the object position + (0, 32, 1), bouncing up by
 * these offsets on its first ticks (velocity 6, −2 per tick), then resting.
 */
const EMOTE_OFFSET: Vec3 = [0, 32, 1];
/** EmoteBubbleEffect_Update: the bubble 2 units over the object and 1 toward the camera (its quad's centre). */
const BUBBLE_OFFSET: Vec3 = [0, 2, 1];
const EMOTE_BOUNCE = [6, 10, 12, 12, 10, 6];
export const lerp3 = (a: Vec3, b: Vec3, t: number): THREE.Vector3 => new THREE.Vector3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
/** World units an actor flies above its ground this frame (ActorView.altitude), 0 on the ground. */
export const altitudeAt = (v: ActorView, t: number): number => (v.altitude ? v.altitude.prev + (v.altitude.cur - v.altitude.prev) * t : 0);
/** A jump's offset (`ActorView.jump`) at `t` between the ticks. */
const jumpAt = (v: ActorView, t: number): THREE.Vector3 => (v.jump ? lerp3(v.jump.prev, v.jump.cur, t) : new THREE.Vector3());
/** Where an actor's sprite stands this frame: between its ticks, off the ground by its jump and its altitude. */
const spriteAt = (v: ActorView, t: number): THREE.Vector3 => lerp3(v.prev, v.cur, t).add(jumpAt(v, t)).add(new THREE.Vector3(0, altitudeAt(v, t), 0));

/**
 * Frame index for an animation at a tick; `run` falls back to `walk` for sprites without run frames.
 * A pose (`pose-<pose>-<facing>`, else `pose-<pose>`) plays once and holds its last frame.
 */
export function spriteFrame(sprite: BillboardSprite, anim: ActorView['anim'], facing: string, tick: number, pose?: string): number {
  if (pose) {
    const list = sprite.animations[`pose-${pose}-${facing}`] ?? sprite.animations[`pose-${pose}`];
    if (!list || list.length === 0) throw new Error(`render: sprite ${sprite.id} has no pose-${pose}`);
    let t = tick;
    for (const f of list) if ((t -= f.ticks) < 0) return f.frame;
    return list[list.length - 1]!.frame;
  }
  const list = sprite.animations[`${anim}-${facing}`] ?? (anim === 'run' ? sprite.animations[`walk-${facing}`] : undefined);
  if (!list || list.length === 0) throw new Error(`render: sprite ${sprite.id} has no ${anim}-${facing} animation`);
  const total = list.reduce((n, f) => n + f.ticks, 0);
  let t = tick % total;
  for (const f of list) {
    if ((t -= f.ticks) < 0) return f.frame;
  }
  throw new Error('unreachable');
}

/**
 * A model in a billboard's place takes the area light's colours, as billboards do: a 3D character (`turns`), and the
 * DS's shaped billboards (mmodel members: the Galactic HQ's door, the grunt groups, the cave painting).
 */
const billboardModel = (record: ModelSprite): boolean => record.turns === true || /:MODEL_MMODEL_/.test(record.model!);

/** The yaw about +Y that turns a model's +Z front (glTF's forward) to a facing (contracts `ModelSprite.turns`). */
export const FACING_YAW: Readonly<Record<Facing, number>> = { down: 0, right: Math.PI / 2, up: Math.PI, left: -Math.PI / 2 };

/** A model sprite's clips by use, found by name in its glTF (contracts `ModelSprite.clips`; a missing name throws). */
export interface ModelClips {
  stand?: THREE.AnimationClip;
  walk?: THREE.AnimationClip;
}

export function modelClips(record: ModelSprite, animations: readonly THREE.AnimationClip[]): ModelClips {
  const out: ModelClips = {};
  for (const use of ['stand', 'walk'] as const) {
    const name = record.clips?.[use];
    if (name === undefined) continue;
    const clip = animations.find((a) => a.name === name);
    if (!clip) throw new Error(`render: sprite ${record.id} names clip "${name}" for ${use}, but its model has ${animations.map((a) => `"${a.name}"`).join(', ') || 'no animations'}`);
    out[use] = clip;
  }
  return out;
}

/**
 * The clip a model sprite plays this frame and where in it: `walk` while walking or running, `stand` otherwise, each
 * at the actor's place in the DS's 16-frame walk loop spread over the clip, as the billboard's frames are timed. With
 * one clip only, walking plays the stand clip, and standing holds the walk clip's first pose.
 */
export function modelClipAt(clips: ModelClips, v: Pick<ActorView, 'anim' | 'animTick'>): { clip: THREE.AnimationClip; time: number } | null {
  const walking = v.anim !== 'stand';
  const clip = walking ? (clips.walk ?? clips.stand) : (clips.stand ?? clips.walk);
  if (!clip) return null;
  const held = !walking && !clips.stand;
  return { clip, time: held ? 0 : ((((v.animTick % 16) + 16) % 16) / 16) * clip.duration };
}

/**
 * One key per actor of a view: `<localId>:<sprite>#<n>`, n counting earlier actors with that local id and
 * sprite. Local ids repeat: a clone object (decomp script 0xFFFF) keeps the local id of its source zone's
 * object, so a zone may list one next to a scripted object with the same id (Route 201: the Sandgem
 * signboard and Rowan are both 5; Twinleaf's guitarist and Route 201's arrow signpost are both 3, each
 * listed in both zones). The key does not depend on where the other object of the pair is in the list:
 * a zone connection reorders the list (the old zone's objects leave, the carried ones take their new
 * zone's keys), and a positional key handed each pair's drawable to the other, so both were rebuilt
 * and missing for a frame at every crossing.
 */
export function actorKeys(actors: readonly ActorView[]): string[] {
  const seen = new Map<string, number>();
  return actors.map((a) => {
    const id = `${a.localId}:${a.sprite}`;
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    return `${id}#${n}`;
  });
}

/** One object across zone connections (`ActorView.home`, local id and sprite); event objects only. */
function objectKey(v: ActorView): string {
  if (!v.home) throw new Error(`render: actor ${v.localId} (${v.sprite}) is not an event object`);
  return `${v.home}/${v.localId}:${v.sprite}`;
}

/** Height offset of the emote at `elapsed` ticks after it appeared. */
export function emoteBounce(elapsed: number): number {
  return EMOTE_BOUNCE[elapsed] ?? 0;
}

/** `BillboardActor.ceilingY` under the open sky. */
const NO_CEILING = 1e9;

interface BillboardActor {
  kind: 'billboard';
  sprite: Id;
  record: BillboardSprite;
  object: THREE.Sprite;
  texture: THREE.Texture;
  /** The atlas frame it shows. */
  frame: number;
  /** World z of the anchor (billboard.ts billboardDepth). */
  anchorZ: { value: number };
  /** Where the depth plane's anchor moves on a slope under the angled camera (billboard.ts slopeDepthLift). */
  depthLift: { value: THREE.Vector3 };
  /** 1: a turned sprite on a Distortion World wall or ceiling, `upright` (billboard.ts). */
  plain: { value: number };
  upright: { value: Upright };
  paletteDarkness: { value: number };
  ceilingY: { value: number };
  ceilingMin: { value: THREE.Vector3 };
  ceilingMax: { value: THREE.Vector3 };
  /** 1: it rides a mount (billboard.ts). */
  rider: { value: number };
  /** What `coverActor` last looked up its lift and ceiling for. */
  covered: { at: THREE.Vector3; eye: THREE.Vector3 | null; air: boolean; grid: MapGrid; builds: number } | null;
  shadow: THREE.Object3D;
  reflection: THREE.Sprite;
}

interface ModelActor {
  kind: 'model';
  sprite: Id;
  record: ModelSprite;
  object: THREE.Object3D;
  /** Its size, and how far its front is from its middle. */
  figure: Figure;
  front: number;
  /** Its clips (`ModelSprite.clips`) and their mixer; null without clips. */
  clips: { mixer: THREE.AnimationMixer; byUse: ModelClips } | null;
}

type ActorDraw = BillboardActor | ModelActor;

/** The renderer's own '!' (packs without an exclamation sprite): a white card with a red mark. */
function drawnExclamation(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(2, 0, 12, 16);
  g.fillStyle = '#d02020';
  g.fillRect(6, 2, 4, 8);
  g.fillRect(6, 12, 4, 2);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/**
 * An actor drawn in the last frame: key (`actorKeys`), sprite, position, `visible` from the view, the drawable's scene
 * object uuid (a rebuilt drawable gets a new one; null while it loads), `kind` (a live actor, or a departed or preview
 * object: `FieldView.departed`, `.previews`, or one leaving a scene: `.leaving`), whether it is on screen, how much of it shows
 * (0–1), and the atlas frame actually drawn (billboards only).
 */
export interface DrawnActor {
  key: string;
  sprite: Id;
  at: Vec3;
  visible: boolean;
  object: string | null;
  kind: 'live' | 'departed' | 'preview' | 'leaving';
  onScreen: boolean;
  fade: number;
  frame?: number;
}

/** The field the actors stand in (renderer.ts), as it is this frame. */
export interface ActorField {
  readonly scene: THREE.Scene;
  readonly reg: Registries;
  readonly state: GameState;
  readonly assets: AssetCache;
  readonly debug: { readonly spritesOnly: boolean; readonly kept: boolean };
  readonly chunks: { readonly byCell: ReadonlyMap<number, { group: THREE.Group | null }> };
  readonly grid: MapGrid | null;
  /** `chunkBuilds` counts the built chunks: the map's surfaces change with it alone. */
  readonly stats: { readonly chunkBuilds: number };
  readonly camera: THREE.Camera;
  /** The enhanced visuals' angled camera is drawing. */
  readonly enhancedCamera: boolean;
  /** The colour billboards take under the area light. */
  readonly billboardColor: THREE.Color;
  /** The player sprite's roll (degrees), 0 outside the Distortion World. */
  readonly playerRoll: number;
  reachOf(at: THREE.Vector3): { ds: number; view: number };
  modelObject(modelId: Id, source?: MaterialSource, fades?: readonly TextureAnimation[], whole?: boolean): Promise<THREE.Object3D>;
  failed(what: string): (e: unknown) => never;
  reportOnce(key: string, stub: string, detail: string): void;
}

/** Points a sprite texture at one atlas frame (atlases are one row or a grid of frameSize squares). */
function frameUv(texture: THREE.Texture, record: BillboardSprite, frame: number): void {
  const img = texture.image as { width: number; height: number };
  const size = record.frameSize;
  const cols = Math.floor(img.width / size);
  // flipY is off (glTF convention), so v runs top-down in the atlas: flip with a negative repeat.
  texture.repeat.set(size / img.width, -size / img.height);
  texture.offset.set(((frame % cols) * size) / img.width, ((Math.floor(frame / cols) + 1) * size) / img.height);
}

/** What an atlas's frames stand on and how much of them is drawn (billboard.ts), read once per picture. */
const shapes = new WeakMap<object, { footings: Footing[]; figure: Figure }>();
function shapeOf(texture: THREE.Texture, { frameSize }: BillboardSprite): { footings: Footing[]; figure: Figure } {
  const img = texture.image as ImageBitmap;
  let shape = shapes.get(img);
  if (!shape) {
    const g = new OffscreenCanvas(img.width, img.height).getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    const { data } = g.getImageData(0, 0, img.width, img.height);
    shapes.set(img, (shape = { footings: footings(data, img.width, img.height, frameSize), figure: figureOf(data, img.width, img.height, frameSize) }));
  }
  return shape;
}

/** Places a camera-facing quad whose bottom edge sits at `anchor` (world). */
function placeBillboard(object: THREE.Sprite, anchor: THREE.Vector3, size: number): void {
  object.position.copy(anchor);
  object.scale.set(size, size, 1);
}

/**
 * An '!' or a bubble over a character: over all that is drawn, and writing its depth (which `depthTest: false` would turn
 * off), so the fog takes it by its own distance and not by the far ground's behind it. Drawn without blending (its pixels are
 * whole or none), so that its own fog flag stands where it is off: blended, the ground's would stay.
 */
export function markMaterial(map: THREE.Texture): THREE.SpriteMaterial {
  return fieldOutputs(new THREE.SpriteMaterial({ map, alphaTest: 0.5, depthFunc: THREE.AlwaysDepth, blending: THREE.NoBlending }), { polygonId: 0, fog: true, actor: true, mark: true });
}

/** The characters and objects of the view: their sprites or models, shadows, reflections, emotes and bubbles. */
export class Actors {
  /** Drawables by actor key (`actorKeys`): local ids repeat, so they cannot key the drawables alone. */
  readonly byKey = new Map<string, ActorDraw>();
  private readonly emotes = new Map<string, { object: THREE.Sprite; start: number; double: boolean }>();
  /** Emote bubbles (`ActorView.bubble`, follower talk) by actor key, and their atlases by sprite (null while loading). */
  private readonly bubbles = new Map<string, THREE.Sprite>();
  private readonly bubbleAtlases = new Map<Id, THREE.Texture | null>();
  /** What the last `draw` put on the screen, in values that are the same as long as the picture of it is. */
  readonly drawnAs: unknown[] = [];
  /** The camera's view this frame, for `onScreen`. */
  private readonly frustum = new THREE.Frustum();
  /** Departed and preview objects drawn by `draw`, by `objectKey`; their drawables are `ghost:<object>` in `byKey`. */
  private readonly ghosts = new Map<string, { view: ActorView; kind: 'departed' | 'preview' }>();
  /** The live actors' keys by `objectKey` in the last frame: where a departed object's drawable is. */
  private readonly lastLive = new Map<string, string>();
  /** The zone connection whose `FieldView.departed` was handled. */
  private crossing = 0;
  /**
   * Those of `FieldView.leaving` that are drawn, and were until they had faded, by their number, and the last one looked at.
   * Their drawables are `leaver:<number>` in `byKey`.
   */
  readonly leavers = new Set<number>();
  private lastLeaver = 0;
  /** The arriving objects (`ActorView.arrival`) by `objectKey`: the tiles further out it starts (0 where the DS has it), `fade`, or `edge` before its first walk is known. */
  private readonly arrivals = new Map<string, number | 'fade' | 'edge'>();
  /** The first frame of a map load: previews appear on screen with the rest of the scene. */
  private fresh = true;
  private readonly pendingSprites = new Set<string>();
  private exclamation: { texture: THREE.Texture; size: number } | null = null;
  /** The '!!' (`NewGame.doubleExclamationSprite`); null without one (the '!' is drawn instead). */
  private doubleExclamation: { texture: THREE.Texture; size: number } | null = null;
  private exclamationPending = true;
  /**
   * The shadow of packs without the DS's shadow model (no FIELD_EFFECT_SHADOW: the fixture and the demo): a
   * translucent dark ellipse on the ground under the feet, offset like the DS draws its model (x −0.5, z +1;
   * decomp ov5_021F134C.c). With the model it stands in until that has loaded, behind the black of the map load.
   */
  private readonly shadowGeometry = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2).scale(SHADOW_SIZE[0] / 2, 1, SHADOW_SIZE[1] / 2).deleteAttribute('normal');
  private readonly shadowMaterial = underActors(fieldOutputs(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: SHADOW_OPACITY, depthWrite: false }), { polygonId: 0, fog: true, nearer: true }));
  /** The DS shadow model, once loaded (packs without FIELD_EFFECT_SHADOW keep the ellipse). */
  shadowModel: THREE.Object3D | null = null;
  private shadowPending = false;
  /** The player and everyone else under the angled camera this frame, by actor key, for its cutaway (cutaway.ts). */
  player: Standing | null = null;
  readonly others = new Map<string, Standing>();
  /** The shadow's eased look (alpha of 31, x/z scale) and the tick it was last stepped at (-1: snap). */
  private shadowLook: { alpha: number; x: number; z: number; tick: number } = { ...SHADOW_BY_PERIOD.day, tick: -1 };
  /** A mount is drawn (surfing, Rock Climb), with the player on it. */
  private riding = false;
  /** The player as last drawn from their own sprite (`heldPlayer`). */
  private playerDrawn: { view: ActorView; id: string } | null = null;
  /** Goes up with every `clear`: a sprite whose load a clear overtakes is dropped. */
  private clears = 0;
  private disposed = false;

  constructor(private readonly field: ActorField) {
    void this.loadExclamation().catch(field.failed('the exclamation sprite'));
  }

  loading(): boolean {
    if (this.pendingSprites.size > 0 || this.exclamationPending || this.shadowPending) return true;
    for (const t of this.bubbleAtlases.values()) if (t === null) return true;
    return false;
  }

  /** Marks texture sources and geometries held by Actors outside the scene graph (emotes, bubble atlases, shadow template). */
  liveRefs(sources: Set<TextureSource>, geometries: Set<THREE.BufferGeometry>): void {
    if (this.exclamation) sources.add(this.exclamation.texture.source);
    if (this.doubleExclamation) sources.add(this.doubleExclamation.texture.source);
    for (const t of this.bubbleAtlases.values()) if (t) sources.add(t.source);
    if (this.shadowModel) collectTreeRefs(this.shadowModel, null, sources, geometries);
  }

  private async loadExclamation(): Promise<void> {
    const ng = [...this.field.reg.newGame.values()][0];
    const load = async (id: Id) => {
      const record = need(this.field.reg.sprites, id, 'sprite');
      if (!('atlas' in record)) throw new Error(`render: exclamation sprite ${id} is not a billboard`);
      const texture = (await this.field.assets.texture(record.atlas)).clone();
      frameUv(texture, record, spriteFrame(record, 'stand', 'down', 0));
      return { texture, size: record.frameSize };
    };
    const ex = ng?.exclamationSprite ? await load(ng.exclamationSprite) : { texture: drawnExclamation(), size: 16 };
    if (this.disposed) {
      ex.texture.dispose();
      this.exclamationPending = false;
      return;
    }
    this.exclamation = ex;
    if (ng?.doubleExclamationSprite) {
      const dbl = await load(ng.doubleExclamationSprite);
      if (this.disposed) dbl.texture.dispose();
      else this.doubleExclamation = dbl;
    }
    this.exclamationPending = false;
  }

  /** Loads the DS shadow model, once; without one (a pack without FIELD_EFFECT_SHADOW) the ellipse stays. */
  async loadShadow(): Promise<void> {
    if (this.shadowModel || this.shadowPending || this.disposed) return;
    const effect = [...this.field.reg.fieldEffects.values()].find((e) => e.name === 'SHADOW');
    if (!effect?.model) return;
    this.shadowPending = true;
    const object = await this.field.modelObject(effect.model);
    if (this.disposed) {
      disposeGeometries(object);
      this.shadowPending = false;
      return;
    }
    const box = new THREE.Box3().setFromObject(object);
    object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const source = mesh.material as THREE.MeshBasicMaterial;
      const m = underActors(fieldOutputs(source.clone(), { ...source.userData.fieldOutput, nearer: true }));
      m.opacity = this.shadowLook.alpha / 31;
      m.transparent = true;
      m.depthWrite = false;
      mesh.material = m;
      // Flat model: lift its plane to just above the ground.
      mesh.position.y += 0.25 - box.min.y;
    });
    this.shadowModel = object;
    this.shadowPending = false;
  }

  /** Behaviour name of the tile under a world position (outside the matrix: NONE). */
  private behaviourAt(x: number, z: number): string {
    return this.field.grid ? this.field.grid.behaviour(Math.floor(x / TILE), Math.floor(z / TILE)) : 'NONE';
  }

  private removeActor(a: ActorDraw): void {
    if (a.kind === 'billboard') {
      this.fade(a, 1);
      this.field.scene.remove(a.object, a.shadow, a.reflection);
      a.texture.dispose();
      a.reflection.material.map?.dispose();
      a.object.material.dispose();
      a.reflection.material.dispose();
    } else {
      this.field.scene.remove(a.object);
      if (a.clips) {
        a.clips.mixer.stopAllAction();
        a.clips.mixer.uncacheRoot(a.object);
      }
      disposeGeometries(a.object);
    }
  }

  private removeEmote(id: string, e: { object: THREE.Sprite }): void {
    this.field.scene.remove(e.object);
    e.object.material.dispose();
    this.emotes.delete(id);
  }

  private removeBubble(id: string, b: THREE.Sprite): void {
    this.field.scene.remove(b);
    b.material.map!.dispose();
    b.material.dispose();
    this.bubbles.delete(id);
  }

  /** The light sources (enhanced/) of the objects shown that are models: a mod's lamp put there by a script. */
  glows(): THREE.Mesh[] {
    return [...this.byKey.values()].flatMap((a) => (a.kind === 'model' && a.object.visible ? meshesOf(a.object).filter((m) => m.userData.glow) : []));
  }

  /** Drops every actor (a map load). */
  clear(): void {
    this.clears++;
    this.playerDrawn = null;
    // A map load sets the shadow look at once (the effect's init).
    this.shadowLook.tick = -1;
    for (const a of this.byKey.values()) this.removeActor(a);
    this.byKey.clear();
    this.ghosts.clear();
    this.lastLive.clear();
    this.leavers.clear();
    this.lastLeaver = 0;
    this.arrivals.clear();
    this.fresh = true;
    for (const [id, e] of this.emotes) this.removeEmote(id, e);
    for (const [id, b] of this.bubbles) this.removeBubble(id, b);
  }

  /** The drawable for an actor, or null while it loads (or when its sprite has nothing to draw). */
  private actorDraw(v: ActorView, id: string): ActorDraw | null {
    // The key names the sprite (actorKeys): a sprite change is a new drawable.
    const have = this.byKey.get(id);
    if (have) return have;
    const record = need(this.field.reg.sprites, v.sprite, 'sprite');
    if (!('atlas' in record) && record.model === null) {
      // Model objects with no converted model still collide in the world. Once per sprite: this runs every frame.
      this.field.reportOnce(v.sprite, 'render:model-object', `model object has no model (${v.sprite})`);
      return null;
    }
    const key = `${id}|${v.sprite}|${this.clears}`;
    if (this.pendingSprites.has(key)) return null;
    this.pendingSprites.add(key);
    const clears = this.clears;
    const done = (draw: ActorDraw) => {
      this.pendingSprites.delete(key);
      // A stand-in's drawable may have taken the key meanwhile (draw).
      if (clears !== this.clears || this.byKey.has(id)) return this.removeActor(draw);
      this.byKey.set(id, draw);
    };
    if ('atlas' in record) {
      void this.field.assets.texture(record.atlas).then((atlas) => {
        const texture = atlas.clone();
        texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
        const { material, anchorZ, depthLift, plain, upright, paletteDarkness, ceilingY, ceilingMin, ceilingMax, rider } = billboardMaterial(texture);
        const object = new THREE.Sprite(fieldOutputs(material, { polygonId: 0, fog: true, actor: true }));
        object.center.set(0.5, 0);
        object.renderOrder = ACTOR_ORDER;
        const shadow = new THREE.Group();
        // Its own texture: the same frame, flipped vertically.
        const mirrored = texture.clone();
        const mirror = reflectionMaterial(mirrored);
        const reflection = new THREE.Sprite(fieldOutputs(mirror.material, { polygonId: 0, fog: true, actor: true }));
        reflection.userData.groundY = mirror.groundY;
        reflection.center.set(0.5, 1);
        // Before the translucent map polygons (water drawn over it).
        reflection.renderOrder = -1;
        this.field.scene.add(object, shadow, reflection);
        done({ kind: 'billboard', sprite: v.sprite, record, object, texture, frame: 0, anchorZ, depthLift, plain, upright, paletteDarkness, ceilingY, ceilingMin, ceilingMax, rider, covered: null, shadow, reflection });
      }, this.field.failed(`sprite ${v.sprite}`));
    } else {
      void (async () => {
        const object = await this.field.modelObject(record.model!, billboardModel(record) ? 'global' : 'own', [], true);
        const byUse = record.clips ? modelClips(record, (await this.field.assets.model(need(this.field.reg.models, record.model!, 'model').gltf)).animations) : null;
        const { min, max } = new THREE.Box3().setFromObject(object);
        this.field.scene.add(object);
        done({ kind: 'model', sprite: v.sprite, record, object, figure: { low: min.y, top: max.y, half: Math.max(max.x, -min.x) }, front: max.z, clips: byUse ? { mixer: new THREE.AnimationMixer(object), byUse } : null });
      })().catch(this.field.failed(`model object ${v.sprite}`));
    }
    return null;
  }

  /** The sprite's bounds (a sphere around it, generous) meet the camera's view. */
  private onScreen(v: ActorView): boolean {
    const record = need(this.field.reg.sprites, v.sprite, 'sprite');
    const size = 'atlas' in record ? record.frameSize : 2 * TILE;
    return this.frustum.intersectsSphere(new THREE.Sphere(new THREE.Vector3(v.cur[0], v.cur[1] + size / 2, v.cur[2]), size));
  }

  /**
   * Live actors, then the stand-ins a view bigger than the DS's needs at zone connections (the DS shows
   * 16×12 tiles, and its neighbouring zone's objects there are clones, so it never sees one deleted or
   * spawned). Stand-ins are drawn only, keyed `ghost:<object>` in `byKey`:
   * - departed (`FieldView.departed`): an object the connection deleted while on screen keeps its
   *   drawable, frozen as it was, until it is off screen;
   * - preview (`FieldView.previews`): a neighbouring zone's object, drawn before it spawns. One appears
   *   only off screen (or with the scene, on a map load), so none pops in.
   * When the object is live again (it spawned, or the player crossed back), the live actor takes over
   * the stand-in's drawable. A departed object that is a preview too stays where it was until it and
   * its event tile are both off screen.
   *
   * A script removes and adds people outside the DS's tiles too. One who leaves (`FieldView.leaving`) from there, in this
   * picture, walks on and fades with the drawable they had; one who arrives there walks in from further out or fades in
   * (`arriving`). What happens inside the DS's own picture happens here as it does there.
   */
  draw(view: FieldView, alpha: number): DrawnActor[] {
    this.field.camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.field.camera.projectionMatrix, this.field.camera.matrixWorldInverse));
    this.player = null;
    this.others.clear();
    this.drawnAs.length = 0;
    this.riding = view.effects.some((e) => MOUNT.test(this.field.reg.fieldEffects.get(e.effect)!.name));
    this.drawnAs.push(this.shadowModel, this.shadowLook.alpha, this.shadowLook.x, this.shadowLook.z, this.riding);
    const live = new Set<string>();
    const keys = actorKeys(view.actors);
    const drawn: DrawnActor[] = [];
    if (view.departed && view.departed.crossing !== this.crossing) {
      this.crossing = view.departed.crossing;
      for (const v of view.departed.actors) {
        const from = this.lastLive.get(objectKey(v));
        const draw = from === undefined ? undefined : this.byKey.get(from);
        if (!draw) continue;
        // Off its key either way: a new zone's object may take the key (actorKeys).
        this.byKey.delete(from!);
        if (!v.visible || !this.onScreen(v)) {
          this.removeActor(draw);
          continue;
        }
        this.byKey.set(`ghost:${objectKey(v)}`, draw);
        this.ghosts.set(objectKey(v), { view: { ...v, prev: v.cur, emote: false }, kind: 'departed' });
      }
    }
    // Before the live ones: an object that is there again may have the key of the one that leaves.
    for (const { key, actor, fade } of view.leaving ?? []) {
      const id = `leaver:${key}`;
      if (key > this.lastLeaver) {
        this.lastLeaver = key;
        const from = this.lastLive.get(objectKey(actor));
        const draw = from === undefined ? undefined : this.byKey.get(from);
        if (draw?.kind !== 'billboard' || !this.pastDs(actor)) continue;
        this.byKey.delete(from!);
        this.byKey.set(id, draw);
        this.leavers.add(key);
      } else if (!this.leavers.has(key)) continue;
      else if (!this.onScreen(actor)) {
        this.leavers.delete(key);
        continue;
      }
      live.add(id);
      drawn.push(this.drawActor(actor, id, alpha, 'leaving', fade));
    }
    this.lastLive.clear();
    for (const [object] of this.arrivals) if (!view.actors.some((v) => v.arrival && v.home && objectKey(v) === object)) this.arrivals.delete(object);
    for (const [i, seen] of view.actors.entries()) {
      const id = keys[i]!;
      live.add(id);
      const { view: v, fade } = seen.arrival && seen.home ? this.arriving(seen) : { view: seen, fade: 1 };
      if (v.home) {
        const object = objectKey(v);
        this.lastLive.set(object, id);
        if (this.ghosts.delete(object)) {
          const ghost = this.byKey.get(`ghost:${object}`);
          this.byKey.delete(`ghost:${object}`);
          if (ghost && this.byKey.has(id)) this.removeActor(ghost);
          else if (ghost) this.byKey.set(id, ghost);
        }
      }
      this.drawEmote(v, id, spriteAt(v, alpha));
      this.drawBubble(v, id, spriteAt(v, alpha));
      const held = v.localId === LOCALID_PLAYER && v.home === undefined ? this.heldPlayer(v, id) : null;
      if (held) live.add(held.id);
      drawn.push(this.drawActor(held?.view ?? v, held?.id ?? id, alpha, 'live', fade));
    }
    const previews = new Set<string>();
    for (const v of view.previews) {
      const object = objectKey(v);
      previews.add(object);
      const ghost = this.ghosts.get(object);
      if (ghost) {
        if (!this.onScreen(ghost.view) && !this.onScreen(v)) this.ghosts.set(object, { view: v, kind: 'preview' });
      } else if (this.fresh || !this.onScreen(v)) this.ghosts.set(object, { view: v, kind: 'preview' });
    }
    for (const [object, ghost] of this.ghosts) {
      if (!previews.has(object) && !this.onScreen(ghost.view)) {
        this.ghosts.delete(object);
        continue;
      }
      live.add(`ghost:${object}`);
      drawn.push(this.drawActor(ghost.view, `ghost:${object}`, alpha, ghost.kind));
    }
    this.fresh = false;
    for (const [id, a] of this.byKey) {
      if (!live.has(id)) {
        this.removeActor(a);
        this.byKey.delete(id);
      }
    }
    for (const [id, e] of this.emotes) {
      if (!live.has(id)) this.removeEmote(id, e);
    }
    for (const [id, b] of this.bubbles) {
      if (!live.has(id)) this.removeBubble(id, b);
    }
    return drawn;
  }

  /** The object is in this picture, where the DS's own does not show it. On a screen of 16×12 tiles there is no such place. */
  private pastDs(v: ActorView): boolean {
    if (!this.onScreen(v)) return false;
    const record = need(this.field.reg.sprites, v.sprite, 'sprite');
    const reach = this.field.reachOf(new THREE.Vector3(v.cur[0], v.cur[1] + ('atlas' in record ? record.frameSize : 2 * TILE) / 2, v.cur[2]));
    return reach.ds > DS_EDGE && reach.view < reach.ds - 0.01;
  }

  /** How an object a script just added is drawn (scene-edges.ts). Until it is known whether it walks, it waits out of sight. */
  private arriving(v: ActorView): { view: ActorView; fade: number } {
    const object = objectKey(v);
    const arrival = v.arrival!;
    let way = this.arrivals.get(object) ?? (this.pastDs(v) ? 'edge' : 0);
    if (way === 'edge' && arrival.walk) {
      const [dx, dz] = DELTA[arrival.walk.dir];
      way = wayIn(arrival.walk, (n) => this.onScreen({ ...v, cur: [v.cur[0] - dx * n * TILE, v.cur[1], v.cur[2] - dz * n * TILE] })) ?? 'fade';
    }
    this.arrivals.set(object, way);
    if (typeof way === 'number') return { view: onTheWayIn(v, way, (x, z, y) => this.field.grid!.heightAt(x, z, y)), fade: 1 };
    const fade = arrived(arrival);
    return { view: fade > 0 ? v : { ...v, visible: false }, fade };
  }

  /** How much of a character shows, its shadow and reflection too: below 1 it is blended, and no edge is marked around it. */
  private fade(a: BillboardActor, fade: number): void {
    const { material } = a.object;
    const fading = fade < 1;
    if (fading !== material.transparent) {
      (material.userData.fieldOutput as FieldOutput).fading = fading;
      material.transparent = fading;
      material.depthWrite = !fading;
      material.needsUpdate = true;
    }
    for (const m of [material, a.reflection.material]) {
      m.opacity = fade;
      m.alphaTest = SOLID * Math.max(fade, 0.01);
    }
    a.shadow.traverse((o) => {
      const mesh = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      if (!mesh.isMesh) return;
      let shared = mesh.userData.shared as THREE.Material | undefined;
      if (fading) {
        if (!shared) {
          mesh.userData.shared = shared = mesh.material;
          mesh.material = underActors(fieldOutputs(shared.clone(), shared.userData.fieldOutput as FieldOutput));
        }
        mesh.material.opacity = shared.opacity * fade;
      } else if (shared) {
        mesh.material.dispose();
        mesh.material = shared;
        delete mesh.userData.shared;
      }
    });
  }

  /**
   * While the player's new sprite loads (a pose at the counter, saving, the bicycle): the picture before it, at the player's
   * place, so that they do not blink out. Null once it is there.
   */
  private heldPlayer(v: ActorView, id: string): { view: ActorView; id: string } | null {
    if (this.actorDraw(v, id)) {
      this.playerDrawn = { view: v, id };
      return null;
    }
    const last = this.playerDrawn;
    return last && this.byKey.has(last.id) ? { id: last.id, view: { ...last.view, cur: v.cur, prev: v.prev, visible: v.visible } } : null;
  }

  /** Places an actor's drawable (built on first use) for this frame. */
  private drawActor(v: ActorView, id: string, alpha: number, kind: DrawnActor['kind'], fade = 1): DrawnActor {
    const a = this.actorDraw(v, id);
    const stats: DrawnActor = { key: id, sprite: v.sprite, at: v.cur, visible: v.visible, object: a?.object.uuid ?? null, kind, onScreen: this.onScreen(v), fade };
    if (!a) return stats;
    const p = lerp3(v.prev, v.cur, alpha);
    // Most of a map's actors stand far off the screen: nothing of them is worked out, their shadows and reflections neither.
    if (a.kind === 'billboard' && !stats.onScreen && !v.altitude && !v.jump && !this.frustum.intersectsSphere(new THREE.Sphere(p, 4 * a.record.frameSize))) {
      a.object.visible = a.shadow.visible = a.reflection.visible = false;
      return stats;
    }
    // A flight (ActorView.altitude) raises the sprite; its shadow stays on the ground below.
    const air = altitudeAt(v, alpha);
    // A jump (ActorView.jump) moves the sprite alone too.
    const jump = jumpAt(v, alpha);
    a.object.visible = v.visible;
    this.drawnAs.push(a, p.x, p.y, p.z, air, jump.x, jump.y, jump.z, v.visible, v.facing, v.roll, v.sink, v.noShadow, v.paletteDarkness, v.onTop, fade);
    if (a.kind === 'model') {
      if (a.clips) this.drawnAs.push(v.anim, v.animTick, v.pose);
      a.object.position.copy(p).add(jump).setY(p.y + jump.y + air);
      // A 3D character in place of a billboard: turned to its facing, its clip at the walk loop's frame.
      if (a.record.turns) a.object.rotation.y = FACING_YAW[v.facing];
      const at = a.clips && modelClipAt(a.clips.byUse, v);
      if (at) {
        a.clips!.mixer.stopAllAction();
        const action = a.clips!.mixer.clipAction(at.clip);
        action.play();
        action.time = at.time;
        a.clips!.mixer.update(0);
      }
      if (this.field.enhancedCamera && v.visible) this.others.set(id, { feet: a.object.position.clone().setZ(a.object.position.z + a.front), figure: a.figure, lift: new THREE.Vector3(), back: 0, ceiling: Infinity });
      return stats;
    }
    // The Distortion World turns the player's sprite as it changes surfaces (DistWorldMapObjectRotator).
    const roll = v.localId === LOCALID_PLAYER && v.home === undefined ? this.field.playerRoll : (v.roll ?? 0);
    a.object.material.rotation = -roll * DEG;
    a.paletteDarkness.value = v.paletteDarkness ?? 0;
    // In a wall (ActorView.onTop): after all that would hide it, and of two the one in front last.
    a.object.material.depthFunc = v.onTop ? THREE.AlwaysDepth : THREE.LessEqualDepth;
    a.object.renderOrder = v.onTop ? 9 + p.z * 1e-6 : ACTOR_ORDER;
    a.object.material.color.copy(this.field.billboardColor);
    a.reflection.material.color.copy(this.field.billboardColor);
    // A turned sprite stands on a wall or the ceiling: no upright plane is behind it, and that surface never hides it.
    a.plain.value = ((roll % 360) + 360) % 360 === 0 ? 0 : 1;
    if (a.plain.value) uprightAt(roll, p, a.upright.value);
    // The sprite sinks into mud and deep snow (ActorView.sink); its shadow and reflection stay on the ground.
    const feet = p.clone().add(jump).add(new THREE.Vector3(0, air - (v.sink ?? 0), BILLBOARD_ANCHOR_Z));
    placeBillboard(a.object, feet, a.record.frameSize);
    // The DS turns the picture inside its quad (fldeff 197, a texture animation): clockwise, about its middle.
    a.object.center.set(0.5, a.plain.value ? 0.5 : 0);
    if (a.plain.value) a.object.position.addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(this.field.camera.quaternion), a.record.frameSize / 2);
    a.anchorZ.value = feet.z;
    a.rider.value = this.riding && v.localId === LOCALID_PLAYER && v.home === undefined ? 1 : 0;
    this.coverActor(a, p, air > 0);
    if (this.field.enhancedCamera && v.visible) {
      const standing = { feet: feet.clone().setY(feet.y + (v.sink ?? 0)), figure: shapeOf(a.texture, a.record).figure, lift: a.depthLift.value, back: BILLBOARD_BACK, ceiling: a.ceilingY.value < NO_CEILING ? a.ceilingY.value : Infinity };
      if (v.localId === LOCALID_PLAYER && v.home === undefined && kind === 'live') this.player = standing;
      else if (standing.figure.top) this.others.set(id, standing);
    }

    this.drawShadow(a, v, p);
    this.fade(a, fade);
    let frame: number;
    if (v.pose && !a.record.animations[`pose-${v.pose}-${v.facing}`] && !a.record.animations[`pose-${v.pose}`]) {
      this.field.reportOnce(`${v.sprite}|${v.pose}`, 'render:pose', `sprite ${v.sprite} has no pose-${v.pose} (drawn standing)`);
      frame = spriteFrame(a.record, 'stand', v.facing, 0);
    } else frame = spriteFrame(a.record, v.anim, v.facing, v.animTick, v.pose);
    stats.frame = a.frame = frame;
    this.drawnAs.push(frame);
    frameUv(a.texture, a.record, frame);
    this.drawReflection(a, v, p, air);
    return stats;
  }

  /** What of the map the sprite at `p` is drawn over (its depth lift) and under (its ceiling); `air`: it flies. */
  private coverActor(a: BillboardActor, p: THREE.Vector3, air: boolean): void {
    const eye = this.field.enhancedCamera || photoMode() ? this.field.camera.position : null;
    const grid = this.field.grid!;
    const builds = this.field.stats.chunkBuilds;
    const c = a.covered;
    if (this.field.debug.kept && c && c.at.equals(p) && c.air === air && c.grid === grid && c.builds === builds && (eye ? !!c.eye?.equals(eye) : !c.eye)) return;
    a.covered = { at: p.clone(), eye: eye?.clone() ?? null, air, grid, builds };
    let ceiling: Ceiling | null = null;
    // Include the sprite's width: a hat can extend under a deck before the feet reach it. The frame's outer
    // half tile on each side is margin, not the character: sampled there, the raised floor in the Hearthome
    // east gate's doorway capped the whole sprites of the Route 209 blockade standing on its threshold ramp.
    // In the air (a flight), no deck over the ground caps the sprite.
    const reach = air ? -1 : Math.max(0, a.record.frameSize / 2 - TILE / 2);
    const heightAt = (x: number, z: number, y: number) => this.field.grid!.heightAt(x, z, y);
    const top = reach < 0 ? 0 : climbTop(p.x, p.y, p.z, heightAt);
    for (let dx = -reach; dx <= reach; dx += TILE / 2) {
      const x = p.x + dx, z = a.anchorZ.value;
      // The floor of an adjacent raised landing or stair is not an overhead deck. Just outward: on the tile's west edge too
      // it is the height beside, or the rock beside a waterfall caps whoever waits at its foot.
      const ground = Math.max(top, heightAt(p.x + dx * 1.001, z, p.y));
      // The actor's own tile is one it stands on, even with the collision bit (the bedroom stair well's tiles):
      // otherwise the stair's own steps, a few units above its feet, cap it like a deck and hide it.
      const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE);
      const walkable = (tx === Math.floor(p.x / TILE) && tz === Math.floor(p.z / TILE)) || !this.field.grid!.blocked(tx, tz);
      for (const chunk of this.field.chunks.byCell.values()) {
        if (!chunk.group) continue;
        const candidate = ceilingsFor(chunk.group).above(x, ground, z, walkable);
        if (candidate && (!ceiling || candidate.height < ceiling.height)) ceiling = candidate;
      }
    }
    // The angled camera looks down less steeply than a stair rises: the steps above a character on a stair down to
    // the north hide its lower half (or all of it), where the DS camera shows it whole.
    if (eye) {
      const anchor = new THREE.Vector3(p.x, p.y, a.anchorZ.value);
      const toCamera = eye.clone().sub(anchor).normalize();
      const heights: number[] = [];
      const heightsAt = (x: number, z: number, y: number) => {
        heights.length = 0;
        if (this.field.grid!.blocked(Math.floor(x / TILE), Math.floor(z / TILE))) return heights;
        heights.push(this.field.grid!.heightAt(x, z, y));
        for (const chunk of this.field.chunks.byCell.values()) if (chunk.group) ceilingsFor(chunk.group).heightsAt(x, z, heights);
        return heights;
      };
      a.depthLift.value.copy(slopeDepthLift(anchor, toCamera, p.y, heightsAt, ceiling?.height));
    } else a.depthLift.value.set(0, 0, 0);
    // An inset of 4 keeps the depth off the deck, including the orthographic camera’s last pixel row; the fifth is what a
    // 32-unit character may stand over it to keep its order (billboard.ts UNDER_CEILING).
    a.ceilingY.value = ceiling ? ceiling.height - 5 : NO_CEILING;
    if (ceiling) {
      a.ceilingMin.value.copy(ceiling.bounds.min);
      a.ceilingMax.value.copy(ceiling.bounds.max);
    }
  }

  private drawShadow(a: BillboardActor, v: ActorView, p: THREE.Vector3): void {
    const want = this.shadowModel ? 'model' : 'ellipse';
    if (a.shadow.userData.kind !== want) {
      a.shadow.clear();
      a.shadow.add(this.shadowModel ? sharedLightClone(this.shadowModel) : new THREE.Mesh(this.shadowGeometry, this.shadowMaterial));
      a.shadow.userData.kind = want;
    }
    a.shadow.visible = v.visible && !v.noShadow && a.record.ground?.shadow !== false && !this.field.debug.spritesOnly && !NO_SHADOW.test(this.behaviourAt(p.x, p.z));
    if (want === 'model') a.shadow.position.set(p.x + SHADOW_X, p.y, p.z + SHADOW_Z);
    else a.shadow.position.set(p.x + SHADOW_X, p.y + 0.25, p.z + SHADOW_Z);
    // The ellipse is sized for the day look; the model takes the look's scale itself.
    const look = this.shadowLook;
    if (want === 'model') a.shadow.scale.set(look.x, 1, look.z);
    else a.shadow.scale.set(look.x / SHADOW_BY_PERIOD.day.x, 1, look.z / SHADOW_BY_PERIOD.day.z);
  }

  /** The sprite mirrored in water or ice below it; none while it flies (`air`). */
  private drawReflection(a: BillboardActor, v: ActorView, p: THREE.Vector3, air: number): void {
    const here = this.behaviourAt(p.x, p.z);
    const reflects = REFLECTS[here] ?? REFLECTS[this.behaviourAt(p.x, p.z + TILE)];
    a.reflection.visible = v.visible && !this.field.debug.spritesOnly && reflects !== undefined && air === 0 && a.record.ground?.reflection !== false;
    if (!reflects) return;
    const t = this.field.state.tick % 32;
    const sx = reflects.wobble ? 0.875 + (t < 16 ? t : 32 - t) / 64 : 1;
    this.drawnAs.push(sx);
    a.reflection.position.set(p.x + REFLECTION.x, p.y - reflects.depth - REFLECTION.lower, p.z + REFLECTION.z);
    (a.reflection.userData.groundY as { value: number }).value = p.y - REFLECTION_PLANE;
    a.reflection.scale.set(a.record.frameSize * sx, a.record.frameSize, 1);
    const map = a.reflection.material.map!;
    map.repeat.set(a.texture.repeat.x, -a.texture.repeat.y);
    map.offset.set(a.texture.offset.x, a.texture.offset.y + a.texture.repeat.y);
  }

  /** The '!' (or the '!!' for `emoteDouble`) over an actor while `emote` is set, bouncing in on its first ticks. */
  private drawEmote(v: ActorView, id: string, p: THREE.Vector3): void {
    let e = this.emotes.get(id);
    const double = !!v.emoteDouble && this.doubleExclamation !== null;
    if (e && (!v.emote || !v.visible || e.double !== double)) {
      this.removeEmote(id, e);
      e = undefined;
    }
    if (!v.emote || !v.visible || !this.exclamation) return;
    const art = double ? this.doubleExclamation! : this.exclamation;
    if (!e) {
      const object = new THREE.Sprite(markMaterial(art.texture));
      object.center.set(0.5, 0);
      object.renderOrder = 10;
      this.field.scene.add(object);
      this.emotes.set(id, (e = { object, start: this.field.state.tick, double }));
    }
    this.drawnAs.push(e, p.x, p.y, p.z, emoteBounce(this.field.state.tick - e.start));
    const anchor = p.clone().add(new THREE.Vector3(EMOTE_OFFSET[0], EMOTE_OFFSET[1] + emoteBounce(this.field.state.tick - e.start), EMOTE_OFFSET[2]));
    placeBillboard(e.object, anchor, art.size);
  }

  /**
   * HGSS's emote bubble over an actor (`ActorView.bubble`; EmoteBubbleEffect_Update): the frame of its two-frame
   * atlas over the actor's head, plus its rise. Drawn like the '!' (over the field).
   */
  private drawBubble(v: ActorView, id: string, p: THREE.Vector3): void {
    let b = this.bubbles.get(id);
    const want = v.visible ? v.bubble : undefined;
    if (!want) {
      if (b) this.removeBubble(id, b);
      return;
    }
    const record = need(this.field.reg.sprites, want.sprite, 'sprite');
    if (!('atlas' in record)) throw new Error(`render: bubble sprite ${want.sprite} is not a billboard`);
    if (!this.bubbleAtlases.has(want.sprite)) {
      this.bubbleAtlases.set(want.sprite, null);
      void this.field.assets.texture(record.atlas).then((t) => {
        if (!this.disposed) this.bubbleAtlases.set(want.sprite, t);
      }, this.field.failed(`the bubble ${want.sprite}`));
    }
    const atlas = this.bubbleAtlases.get(want.sprite);
    if (!atlas) return;
    if (!b) {
      b = new THREE.Sprite(markMaterial(atlas.clone()));
      b.center.set(0.5, 0);
      b.renderOrder = 10;
      this.field.scene.add(b);
      this.bubbles.set(id, b);
    }
    this.drawnAs.push(b, p.x, p.y, p.z, atlas, want.frame, want.rise);
    const map = b.material.map!;
    if (map.image !== atlas.image) {
      map.dispose();
      b.material.map = atlas.clone();
      b.material.needsUpdate = true;
    }
    frameUv(b.material.map!, record, want.frame);
    // HGSS places its 32-unit quad 2 units up and 1 toward the camera, over the 3D follower's head; over our flat
    // billboard it sits from five eighths of the actor's height up (20 of a 32-unit sprite), plus its rise.
    const actor = need(this.field.reg.sprites, v.sprite, 'sprite');
    const height = 'atlas' in actor ? actor.frameSize : TILE * 2;
    placeBillboard(b, p.clone().add(new THREE.Vector3(BUBBLE_OFFSET[0], BUBBLE_OFFSET[1] + (height * 5) / 8 - 2 + want.rise, BUBBLE_OFFSET[2])), record.frameSize);
  }

  /** Eases the shadow look toward its period (ov5_021F1424); after a map load it is set at once. */
  easeShadow(period: FieldView['clock']['period']): void {
    const want = SHADOW_BY_PERIOD[period];
    const look = this.shadowLook;
    const tick = this.field.state.tick;
    const steps = look.tick < 0 ? Infinity : Math.max(0, tick - look.tick);
    const toward = (from: number, to: number, step: number) => (from < to ? Math.min(to, from + step * steps) : Math.max(to, from - step * steps));
    look.alpha = toward(look.alpha, want.alpha, SHADOW_ALPHA_STEP);
    look.x = toward(look.x, want.x, SHADOW_SCALE_STEP);
    look.z = toward(look.z, want.z, SHADOW_SCALE_STEP);
    look.tick = tick;
    this.shadowMaterial.opacity = SHADOW_OPACITY * (look.alpha / SHADOW_BY_PERIOD.day.alpha);
    this.shadowModel?.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m) m.opacity = look.alpha / 31;
    });
  }

  /** The characters that cast a shadow, for the enhanced visuals' shaped ones (enhanced/cast-shadows.ts). */
  casters(): Caster[] {
    return [...this.byKey].flatMap(([key, a]) => {
      if (a.kind !== 'billboard') return [];
      const { x, y, z } = a.shadow.position;
      const at = new THREE.Vector3(x - SHADOW_X, y, z - SHADOW_Z);
      const footing = shapeOf(a.texture, a.record).footings[a.frame]!;
      const feet = feetOnGround(this.field.camera, at.clone().setZ(at.z + BILLBOARD_ANCHOR_Z), footing.empty);
      return [{ key, texture: a.texture, at, size: a.record.frameSize, footing, feet, visible: a.shadow.visible, fade: a.object.material.opacity, round: a.shadow }];
    });
  }

  dispose(): void {
    this.disposed = true;
    this.clear();
    this.bubbleAtlases.clear();
    this.exclamation?.texture.dispose();
    this.doubleExclamation?.texture.dispose();
    if (this.shadowModel) disposeTree(this.shadowModel);
    this.shadowGeometry.dispose();
    this.shadowMaterial.dispose();
  }
}
