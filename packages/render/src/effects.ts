import * as THREE from 'three';
import type { Id } from '@opensinnoh/core';
import type { BillboardSprite, EffectView, Facing, FieldEffect, Registries, StubLog, TextureAnimation, Vec3 } from '@opensinnoh/contracts';
import type { AssetCache, TextureSource } from './assets.ts';
import { disposeGeometries, sharedCopy, splitRef } from './assets.ts';
import { billboardMaterial, type Upright, uprightAt } from './billboard.ts';
import { fieldOutputs, type FieldOutput } from './composite.ts';
import { ACTOR_ORDER, AS_IT_STANDS, DS_NEARER } from './draw-order.ts';
import { moveTexture, said, showAlpha } from './materials.ts';

/**
 * Field effects from `FieldView.effects` (decomp FIELD_EFFECT_RENDERER_*). The world gives each
 * effect's anchor (`EffectView.cur`: a tile centre at ground height, or the object it follows); the
 * renderer adds the DS draw offset of the effect (by `FieldEffect.name`, from the decomp renderers),
 * rotates the per-direction models by `facing`, and plays the effect's animation from `tick`.
 * Ground models (footprints, tracks, splashes) are lifted to sit just above the anchor; the berry soil, the mounds and
 * the exit mats' arrow keep their DS height.
 */

/** DS draw offsets (world units) by effect name prefix, from the decomp renderers. */
const OFFSETS: [RegExp, Vec3][] = [
  [/^(VERY_)?TALL_GRASS$/, [0, 0, 10]],
  [/^MUD_GRASS$/, [-0.5, 0, 5]],
  [/^(SHALLOW_WATER_RIPPLE|LANDING_DUST|REVEAL_SMOKE)$/, [0, 0, 8]],
  // ov5_021F3678: 11 units off the wall and 14 up its middle, 32 up to the ceiling its top; here the frame's bottom.
  [/^LANDING_DUST_EAST_WALL$/, [11, -2, 17]],
  [/^LANDING_DUST_WEST_WALL$/, [-11, -2, 17]],
  [/^LANDING_DUST_CEILING$/, [0, 0, 8]],
  [/^PUDDLE_SPLASH$/, [0, 0, 1]],
  [/^FOOTPRINT_(SAND|SNOW)_|^TRACK_SAND_/, [0, 0, 1]],
  [/^TRACK_SNOW_/, [0, 0, -2]],
  // ov5_021F31B4: the Poké Radar's patches stand half the tall grass's offset south of the tile centre.
  [/^RADAR_GRASS_/, [0, 0, 1]],
  // ov5_021F4E08.c: the Underground's floor marks at (x·16 + 9, z·16) less (0.5, 1, −5): 0.5 east, 3 north of the centre.
  [/^UG_FLOOR_/, [0.5, 0, -3]],
  // ov5_021F5284.c / ov5_021F5428.c: the '!' and OK over an Underground player at its position, z −10, then up 25 and z −5.
  [/^UG_EMOTE_/, [0, 25, -15]],
  // ov5_021F55CC.c: the puff stands 10 up over the north edge of its tile.
  [/^UG_SMOKE$/, [0, 10, -8]],
  // BerryPatchSparkleEffect_Render: half a tile in front of the plant.
  [/^BERRY_GROWTH_SPARKLE$/, [0, 0, 8]],
];
/**
 * Squares turned to face the camera, as the DS draws them (the Underground's '!', OK and puffs of smoke: rotated 90° about
 * X, then by the inverse camera matrix).
 */
const FACING_CAMERA = /^UG_(EMOTE_|SMOKE$)/;
/**
 * How far south of their middle these stand (`FieldOutput.standing`), for the DS's order: the puff around a player covers all
 * of them (it is before their feet, billboard.ts), and the '!' is before both.
 */
const STANDS: [RegExp, number][] = [[/^UG_SMOKE$/, 15], [/^UG_EMOTE_/, 23]];
const STAND_UP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
/**
 * Flat models drawn at their own height over the anchor (the object position), as the DS draws them: the berry soil
 * (berry_patch_effects.c, 2 units up) lies over the plot the map draws 0.5 units over the ground, and at the lift of
 * the other ground models it would fight that plot for depth. The mounds (3 units) and the arrow (2) are drawn at their
 * object's height too (ov5_021F3E54, ov5_021F636C).
 */
const DS_HEIGHT = /^(BERRY_PATCH_SOIL|DISGUISE_MOUND|HEARTHOME_GYM_CLUE)_|^WARP_ARROW$/;
/** The trench left in deep snow. */
const TRENCH = /^TRACK_SNOW_/;
/** What the player rides. */
export const MOUNT = /^(SURF_BLOB|ROCK_CLIMB_MOUNT)$/;
/** Models rotated by facing (DS: N 180°, S 0°, W 270°, E 90° about Y). */
const ROTATED = /^(SURF_BLOB|ROCK_CLIMB_MOUNT|WARP_ARROW)$/;
const YAW: Record<Facing, number> = { up: 180, down: 0, left: 270, right: 90 };
/** Footprints and tracks: opaque for 16 ticks, then alpha −2 (of 31) per tick (ov5_021F1CC8.c). */
const FADES = /^(FOOTPRINT|TRACK)_/;
const MOUNDS = /^DISGUISE_MOUND_/;
/** The effects that stand in the way as a prop does. The cutaway (cutaway.ts) leaves the others whole: dust before a player behind a ledge is not what hides them. */
const SOLID = /^VEILSTONE_GYM_/;
/** The dust on a wall or the ceiling, and how the player there is turned (degrees). */
const OFF_FLOOR: Record<string, number> = { LANDING_DUST_WEST_WALL: 90, LANDING_DUST_EAST_WALL: 270, LANDING_DUST_CEILING: 180 };
/** Surf blob bob (surf_mount_renderer.c): 1 → 4 units and back at 0.25 per tick; drawn at y + bob − 1. */
export function surfBob(tick: number): number {
  const t = tick % 24;
  return (t < 12 ? 1 + t * 0.25 : 4 - (t - 12) * 0.25) - 1;
}

/** The exit mat's arrow (ov5_021F61BC.c): 16 ticks in place, 16 ticks 2 units the way it points. */
export function arrowBob(tick: number): number {
  return Math.floor(tick / 16) % 2 ? 2 : 0;
}

export function fadeAlpha(tick: number): number {
  return Math.max(0, Math.min(31, 31 - 2 * (tick - 16))) / 31;
}

/** Frame of an effect animation at `tick`: loops, or plays once and holds its last frame. */
export function effectFrame(list: readonly { frame: number; ticks: number }[], tick: number, loop: boolean): number {
  const total = list.reduce((n, f) => n + f.ticks, 0);
  let t = loop ? tick % total : tick;
  for (const f of list) if ((t -= f.ticks) < 0) return f.frame;
  return list[list.length - 1]!.frame;
}

interface Instance {
  effect: FieldEffect;
  object: THREE.Object3D;
  /** Billboard: its texture and record. */
  sprite?: { record: BillboardSprite; texture: THREE.Texture; anchorZ: { value: number }; upright: { value: Upright } };
  /** Per-instance materials (billboard SpriteMaterial, model fades/patterns), the materials whose pictures change, and the lift to the ground. */
  materials: THREE.Material[];
  patterns: { frames: { texture: THREE.Texture; ticks: number }[]; total: number; materials: THREE.MeshBasicMaterial[] }[];
  /** Model: its glTF joint clip (the destroy-obstacle animations), posed at the effect's tick. */
  joint?: { mixer: THREE.AnimationMixer; action: THREE.AnimationAction; ticks: number };
  /** Model: its materials whose polygon alpha goes by frame (`Model.animations` `alpha`: a floor trap's smoke, Cut's slashes). */
  fades: { alpha: number[]; opaque: THREE.MeshBasicMaterial[]; parts: THREE.MeshBasicMaterial[] }[];
  /** Model: its textures that turn or move by frame (`scroll`: Cut's leaves, Rock Smash's rubble), copies of its own. */
  scrolls: { anim: Extract<TextureAnimation, { kind: 'scroll' }>; map: THREE.Texture }[];
  lift: number;
  /** Model: the z of the upright plane whose depth it takes (`FieldOutput.standing`). */
  standing?: { south: number; value: number };
  /** A trench: how much nearer it is drawn (`FieldOutput.nearer`). */
  nearer?: { value: number };
}

/** DS frames per second: a joint clip plays one frame per tick. */
const FRAME_RATE = 30;

/** The name of a material's translucent part (materials.ts). */
const partOf = (material: string) => `${material}:translucent`;

const lerp = (a: Vec3, b: Vec3, t: number) => new THREE.Vector3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);

export class FieldEffects {
  /** By `EffectView.key`; null while its first model loads. */
  private readonly live = new Map<number, Instance | null>();
  /** The effect last asked for by key: `live` still has the one before while it loads (Veilstone Gym's falling tyres, watered soil). */
  private readonly wanted = new Map<number, { effect: Id }>();
  /** What the last `update` placed, in values that are the same as long as the picture of it is. */
  readonly drawnAs: unknown[] = [];
  /** Effects that could not be drawn, reported once. */
  private readonly reported = new Set<string>();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly reg: Registries,
    private readonly assets: AssetCache,
    /** A lit, converted clone of a model (the renderer's model-object path). */
    private readonly model: (id: Id) => Promise<THREE.Object3D>,
    private readonly log: StubLog,
    private readonly failed: (what: string) => (e: unknown) => never,
  ) {}

  /** Instances still loading. */
  pending(): number {
    let n = 0;
    for (const [key, { effect }] of this.wanted) if (this.live.get(key)?.effect.id !== effect) n++;
    return n;
  }

  /** Marks texture sources held by live effects' pattern animation frames. */
  liveSources(out: Set<TextureSource>): void {
    for (const inst of this.live.values()) {
      for (const p of inst?.patterns ?? []) for (const f of p.frames) out.add(f.texture.source);
    }
  }

  clear(): void {
    this.wanted.clear();
    for (const i of this.live.values()) if (i) this.remove(i);
    this.live.clear();
  }

  private remove(i: Instance): void {
    this.scene.remove(i.object);
    i.sprite?.texture.dispose();
    // A billboard's quad is every sprite's (three.js).
    if (!i.sprite) disposeGeometries(i.object);
    if (i.joint) {
      i.joint.mixer.stopAllAction();
      i.joint.mixer.uncacheRoot(i.object);
    }
    for (const m of i.materials) m.dispose();
    for (const s of i.scrolls) s.map.dispose();
  }

  /**
   * `light`: the colour of a billboard under the area light (lighting.ts billboardLight); model effects are lit as meshes.
   * `camera`: the placed camera, which the camera-facing models turn to. `sunk`: where others than the player stand sunk in
   * the ground.
   */
  update(effects: readonly EffectView[], alpha: number, light: THREE.Color, camera: THREE.Camera, sunk: readonly Vec3[] = []): void {
    const seen = new Set<number>();
    this.drawnAs.length = 0;
    for (const e of effects) {
      seen.add(e.key);
      if (this.wanted.get(e.key)?.effect !== e.effect) this.create(e);
      const inst = this.live.get(e.key);
      // The one before stands as it was until the new one is there.
      if (inst?.effect.id === e.effect) this.place(inst, e, alpha, camera);
      if (inst?.sprite) (inst.object as THREE.Sprite).material.color.copy(light);
      // The DS draws a trench over the legs of whoever steps back into it. Our following Pokémon always stands in the
      // player's last one, and had a hole where its body was.
      if (inst?.nearer) this.drawnAs.push((inst.nearer.value = sunk.some((at) => Math.hypot(at[0] - e.cur[0], at[2] - e.cur[2]) < 24) ? AS_IT_STANDS.value : DS_NEARER.value));
    }
    for (const [key, inst] of this.live) {
      if (seen.has(key)) continue;
      if (inst) this.remove(inst);
      this.live.delete(key);
      this.wanted.delete(key);
    }
  }

  private create(e: EffectView): void {
    const effect = this.reg.fieldEffects.get(e.effect);
    if (!effect) throw new Error(`render: missing fieldEffects ${e.effect}`);
    const want = { effect: e.effect };
    this.wanted.set(e.key, want);
    if (!this.live.has(e.key)) this.live.set(e.key, null);
    const done = (inst: Instance) => {
      if (this.wanted.get(e.key) !== want) return this.remove(inst);
      const before = this.live.get(e.key);
      if (before) this.remove(before);
      this.scene.add(inst.object);
      this.live.set(e.key, inst);
    };
    if (effect.sprite) void this.billboard(effect, effect.sprite).then(done, this.failed(`effect ${effect.id}`));
    else if (effect.model) void this.modelInstance(effect, effect.model).then(done, this.failed(`effect ${effect.id}`));
    else if (!this.reported.has(effect.id)) {
      this.reported.add(effect.id);
      this.log.stub('render:fldeff', `${effect.id} has neither a model nor a sprite`);
    }
  }

  private async billboard(effect: FieldEffect, spriteId: Id): Promise<Instance> {
    const record = this.reg.sprites.get(spriteId);
    if (!record || !('atlas' in record)) throw new Error(`render: effect sprite ${spriteId} is not a billboard`);
    const texture = (await this.assets.texture(record.atlas)).clone();
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    const { material, anchorZ, plain, upright } = billboardMaterial(texture);
    // On a wall or the ceiling it is drawn as the player's turned sprite (actors.ts).
    if (effect.name in OFF_FLOOR) plain.value = 1;
    const object = new THREE.Sprite(fieldOutputs(material, { polygonId: 0, fog: true }));
    object.center.set(0.5, 0);
    object.scale.set(record.frameSize, record.frameSize, 1);
    object.renderOrder = ACTOR_ORDER;
    return { effect, object, sprite: { record, texture, anchorZ, upright }, materials: [object.material], patterns: [], fades: [], scrolls: [], lift: 0 };
  }

  private async modelInstance(effect: FieldEffect, modelId: Id): Promise<Instance> {
    const object = await this.model(modelId);
    const box = new THREE.Box3().setFromObject(object);
    // Flat models are lifted to just above the anchor; models with volume (surf blob, mount) keep their DS height.
    const lift = box.max.y - box.min.y < 0.01 && !DS_HEIGHT.test(effect.name) ? 0.5 - box.min.y : 0;
    const materials: THREE.MeshBasicMaterial[] = [];
    const south = STANDS.find(([re]) => re.test(effect.name))?.[1];
    const standing = south === undefined ? undefined : { south, value: 0 };
    const nearer = TRENCH.test(effect.name) ? { value: DS_NEARER.value } : undefined;
    object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const source = mesh.material as THREE.MeshBasicMaterial;
      const m = fieldOutputs(sharedCopy(source), { ...(source.userData.fieldOutput as FieldOutput), nearer: nearer ?? true, cutaway: SOLID.test(effect.name), ...(standing && { standing }) });
      if (FADES.test(effect.name)) m.transparent = true;
      // A flat mound 3 units up: in the depth buffer the enhanced styles' occlusion would darken the ground around it.
      if (MOUNDS.test(effect.name)) {
        m.transparent = true;
        m.depthWrite = false;
      }
      mesh.material = m;
      materials.push(m);
    });
    const inst: Instance = { effect, object, materials, patterns: [], fades: [], scrolls: [], lift, ...(standing && { standing }), ...(nearer && { nearer }) };
    const anim = Object.values(effect.animations ?? {})[0];
    // A clip names a texture animation, or a glTF joint clip; a joint clip plays the model's own patterns
    // (`Model.animations`) on the same tick (Rock Smash's dust, the waterfall's spray).
    const textureAnim = anim && this.reg.textureAnimations.get(anim.clip as Id);
    const model = this.reg.models.get(modelId);
    if (!model) throw new Error(`render: missing models ${modelId}`);
    const { scene, animations } = await this.assets.model(model.gltf);
    for (const id of model.animations ?? []) {
      const a = this.reg.textureAnimations.get(id);
      if (a?.kind === 'alpha') inst.fades.push({ alpha: a.alpha, opaque: materials.filter((m) => m.name === a.material), parts: materials.filter((m) => m.name === partOf(a.material)) });
      if (a?.kind !== 'scroll') continue;
      for (const m of materials) {
        if (!m.map || (m.name !== a.material && m.name !== partOf(a.material))) continue;
        inst.scrolls.push({ anim: a, map: (m.map = m.map.clone()) });
      }
    }
    if (anim && !textureAnim) {
      const clip = animations.find((c) => c.name === anim.clip);
      if (clip) {
        const mixer = new THREE.AnimationMixer(object);
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        action.play();
        inst.joint = { mixer, action, ticks: anim.ticks };
      }
    }
    const patterns = textureAnim ? [textureAnim] : inst.joint ? (model.animations ?? []).map((id) => this.reg.textureAnimations.get(id)) : [];
    for (const pattern of patterns) {
      if (pattern?.kind !== 'frames') continue;
      // Only the materials binding the pattern's texture swap (the glTF's own materials name it).
      const names = new Set<string>();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && said(mesh.material as THREE.Material).texture === pattern.texture) names.add((mesh.material as THREE.Material).name);
      });
      inst.patterns.push({ ...(await this.patternFrames(modelId, pattern)), materials: materials.filter((m) => [...names].some((n) => m.name === n || m.name === partOf(n))) });
    }
    return inst;
  }

  /** Pattern frames of a model effect: `<texture>~<k>__<palette>.png` next to its glTF. */
  private async patternFrames(modelId: Id, anim: Extract<TextureAnimation, { kind: 'frames' }>): Promise<{ frames: { texture: THREE.Texture; ticks: number }[]; total: number }> {
    const model = this.reg.models.get(modelId);
    if (!model) throw new Error(`render: missing models ${modelId}`);
    const { pack, path } = splitRef(model.gltf);
    const dir = path.slice(0, path.lastIndexOf('/'));
    const list = await this.assets.textureSet(`${pack}:${dir}`);
    const frames = await Promise.all(
      anim.frames.map(async (f) => {
        const name = [...list].find((n) => n.startsWith(`${f.texture}__`));
        if (!name) throw new Error(`render: ${model.gltf} lists no frame ${f.texture}`);
        return { texture: await this.assets.texture(`${pack}:${dir}/${name}.png`), ticks: f.ticks };
      }),
    );
    return { frames, total: frames.reduce((n, f) => n + f.ticks, 0) };
  }

  private place(inst: Instance, e: EffectView, alpha: number, camera: THREE.Camera): void {
    const name = inst.effect.name;
    const p = lerp(e.prev, e.cur, alpha);
    if (inst.sprite && name in OFF_FLOOR) {
      uprightAt(OFF_FLOOR[name]!, p, inst.sprite.upright.value);
      inst.sprite.upright.value.at += 1; // in front of the player's sprite, as on the DS (17 units south, not 6)
    }
    const offset = OFFSETS.find(([re]) => re.test(name))?.[1];
    if (offset && !e.rotation) p.add(new THREE.Vector3(...offset));
    const use = e.anim ?? Object.keys(inst.effect.animations ?? {})[0];
    const clip = use ? inst.effect.animations?.[use] : undefined;
    if (inst.sprite) {
      const { record, texture, anchorZ } = inst.sprite;
      const list = (use && record.animations[use]) || record.animations['stand-down']!;
      const frame = effectFrame(list, e.tick, !!clip?.loop);
      const img = texture.image as { width: number; height: number };
      texture.repeat.set(record.frameSize / img.width, -1);
      texture.offset.set((frame * record.frameSize) / img.width, 1);
      inst.object.position.copy(p);
      anchorZ.value = p.z;
      this.drawnAs.push(inst, p.x, p.y, p.z, frame);
      return;
    }
    if (name === 'SURF_BLOB' && !e.rotation) p.y += surfBob(e.tick);
    if (name === 'WARP_ARROW') {
      const yaw = (YAW[e.facing!] * Math.PI) / 180;
      p.add(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(arrowBob(e.tick)));
    }
    const facingCamera = FACING_CAMERA.test(name);
    inst.object.position.set(p.x, p.y + (e.rotation || facingCamera ? 0 : inst.lift), p.z);
    inst.object.scale.setScalar(e.scale ?? 1);
    if (inst.standing) inst.standing.value = p.z + inst.standing.south;
    if (facingCamera) inst.object.quaternion.copy(camera.quaternion).multiply(STAND_UP);
    else if (e.rotation) inst.object.rotation.set(...e.rotation.map(v => v * Math.PI / 180) as [number, number, number], 'ZYX');
    else if (ROTATED.test(name) && e.facing) inst.object.rotation.set(0, (YAW[e.facing] * Math.PI) / 180, 0);
    const opacity = FADES.test(name) ? fadeAlpha(e.tick) : 1;
    if (FADES.test(name)) for (const m of inst.materials) m.opacity = opacity;
    // Over and over, or once: past the end of its animations its tick changes nothing.
    const at = (ticks: number) => (clip?.loop ? e.tick % ticks : Math.min(e.tick, ticks - 1));
    const last = Math.max(1, inst.joint?.ticks ?? 0, ...inst.fades.map((f) => f.alpha.length), ...inst.scrolls.map((s) => s.anim.frames), ...inst.patterns.map((p) => p.total));
    this.drawnAs.push(inst, ...inst.object.position, ...inst.object.quaternion, inst.object.scale.x, opacity, at(last));
    if (inst.joint) {
      inst.joint.action.time = at(inst.joint.ticks) / FRAME_RATE;
      inst.joint.mixer.update(0);
    }
    for (const f of inst.fades) f.opaque.forEach((m, i) => showAlpha(m, f.parts[i]!, f.parts[i]!.userData.partial as boolean, f.alpha[at(f.alpha.length)]!));
    for (const { anim, map } of inst.scrolls) moveTexture(map, anim, at(anim.frames));
    for (const pattern of inst.patterns) {
      let t = at(pattern.total);
      const frame = pattern.frames.find((f) => (t -= f.ticks) < 0) ?? pattern.frames[pattern.frames.length - 1]!;
      for (const m of pattern.materials) {
        if (m.map && m.map !== frame.texture) {
          m.map = frame.texture;
          m.needsUpdate = true;
        }
      }
    }
  }
}
