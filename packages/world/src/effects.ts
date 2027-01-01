import { baseNs } from '@opensinnoh/contracts';
import { ownNumber } from '@opensinnoh/core';
import type { Id } from '@opensinnoh/core';
import { isIce, isMud, isMudWithGrass, isShallowWater, isSnowWithShadows, onSand, onShallowSnow, onSnow, onWater } from './behaviours.ts';
import type { EffectView, Facing, Registries, StubLog, Vec3 } from '@opensinnoh/contracts';

/**
 * Field effect renderers the terrain spawns (decomp FIELD_EFFECT_RENDERER_* index = `FieldEffect.sourceIndex`;
 * src/overlay005/field_effect_renderer.c sFieldEffectRendererHandlers).
 */
export const FLDEFF = {
  /** Footprints and bike tracks in sand and snow (ov5_021F1CC8). */
  TRACKS: 0x0b,
  /** The arrow beyond an exit mat (ov5_021F61BC). */
  WARP_ARROW: 0x0e,
  SURF_MOUNT: 0x0f,
  /** The Rock Climb mount (ov5_021F2850). */
  ROCK_CLIMB_MOUNT: 0x10,
  /** Puddle splash (ov5_021F2A7C): plays its clip once. */
  SPLASH: 0x11,
  /** Mud splatter (ov5_021F2BD0): plays its clip once. */
  MUD: 0x12,
  /** Tall grass (ov5_021F2D20): rustles 12 frames, then holds its last frame while the object stands in it. */
  TALL_GRASS: 0x13,
  /** Ripple while standing in shallow water (ov5_021F3284): loops 12 frames until the object leaves. */
  RIPPLE: 0x15,
  /** Dust where a jump lands (ov5_021F3638; ov5_021F3678 on the Distortion World's walls and ceiling): plays its clip once. */
  LANDING_DUST: 0x17,
  /** Very tall grass (ov5_021F37A8): as tall grass. */
  VERY_TALL_GRASS: 0x18,
  /** Grass over mud (ov5_021F3A50): rustles 2 frames, then holds. */
  MUD_GRASS: 0x19,
  /** The cover of a disguised trainer (ov5_021F3D00): snow, sand, rock or grass. */
  DISGUISE_MOUND: 0x1a,
  /** The smoke a disguised trainer jumps out of (ov5_021F3E74): plays its clip once. */
  REVEAL_SMOKE: 0x1b,
} as const;

/**
 * The grass effect a map object's step hook spawns on its tile (map_object_move.c), or null. `place`: the
 * object is put on the tile (spawn, set position; sub_020635AC), the grass shows settled. `walk`: a walk
 * into the tile starts (sub_0206363C), the grass rustles; walking, running and cycling alike. `land`: a
 * jump lands (sub_020637D4), only tall grass rustles. A jump's start spawns none.
 */
export function grassRenderer(behaviour: string, hook: 'place' | 'walk' | 'land'): number | null {
  if (behaviour === 'TALL_GRASS') return FLDEFF.TALL_GRASS;
  if (hook === 'land') return null;
  if (behaviour === 'VERY_TALL_GRASS') return FLDEFF.VERY_TALL_GRASS;
  if (behaviour === 'MUD_WITH_GRASS' || behaviour === 'MUD_DEEP_WITH_GRASS') return FLDEFF.MUD_GRASS;
  return null;
}

/** Ground a jump lands on without raising dust (sub_02063BB4); under a bridge its water or snow counts. */
export function raisesDust(behaviour: string, elevated: boolean): boolean {
  return !(onWater(behaviour, elevated) || isShallowWater(behaviour) || isIce(behaviour) || isMud(behaviour) || isMudWithGrass(behaviour) || onSnow(behaviour, elevated));
}

/** The object an effect belongs to (a world actor): what it follows, or the tile that holds it. */
export interface Occupant {
  x: number;
  z: number;
  cur: Vec3;
  prev: Vec3;
  facing: Facing;
}

/** Tracks stay 16 frames, then fade out by 2 of 31 alpha per frame (ov5_021F1FE4): 32 frames. */
export const TRACK_TICKS = 32;

interface Live {
  key: number;
  effect: Id;
  renderer: number;
  anim: string;
  tick: number;
  /** null = until removed (mounts, ripples). */
  ticks: number | null;
  cur: Vec3;
  prev: Vec3;
  facing?: Facing;
  /** Moves with this object (the surf blob with its sync on, the Rock Climb mount, a ripple), and ends with it. */
  follow: Occupant | null;
  /** Held on a tile by the object standing on it (grass): ends once its clip has played and the object has left the tile, or when the object is gone. */
  held?: { who: Occupant; x: number; z: number; clip: number };
  leaver?: number;
  /** What it goes over into when it ends (the waterfall's splash into the water of the ride). */
  next?: Pick<Live, 'effect' | 'anim' | 'ticks'>;
}

/** A track's piece by the way before and the way of the step (Unk_ov5_022003C4): straight along an axis, a corner where they turn. */
function trackPiece(from: Facing, facing: Facing): string {
  const upright = (f: Facing) => f === 'up' || f === 'down';
  if (upright(from) === upright(facing)) return upright(facing) ? 'VERTICAL' : 'HORIZONTAL';
  if (upright(from)) return `${from === 'up' ? 'UP' : 'DOWN'}_${facing === 'left' ? 'RIGHT' : 'LEFT'}`;
  return `${facing === 'up' ? 'DOWN' : 'UP'}_${from === 'left' ? 'LEFT' : 'RIGHT'}`;
}

/**
 * A renderer with one record per drawn model (the Platinum import splits FIELD_EFFECT_RENDERER_0B into
 * FOOTPRINT_<SAND|SNOW>_<DIR> and TRACK_<SAND|SNOW>_<PIECE>) picks its record by use and facing; bike tracks and
 * snow trenches by the facing before too (`from`).
 */
function recordName(anim: string, facing: Facing = 'down', from: Facing = facing): string | undefined {
  if (anim.startsWith('dust')) return `LANDING_${anim.toUpperCase().replaceAll('-', '_')}`;
  if (anim.startsWith('mound-')) return `DISGUISE_${anim.toUpperCase().replace('-', '_')}`;
  const dir = facing.toUpperCase();
  const piece = trackPiece(from, facing);
  return { footprints: `FOOTPRINT_SAND_${dir}`, 'bike-tracks': `TRACK_SAND_${piece}`, 'snow-shallow': `FOOTPRINT_SNOW_${dir}`, 'snow-shadow': `FOOTPRINT_SNOW_${dir}`, 'snow-deep': `TRACK_SNOW_${piece}` }[anim];
}

/**
 * sub_02063994: the tracks a step leaves on the tile `from` it left, by the sprite's kind of them (`Sprite.ground`): feet or
 * a tyre's line; deep snow keeps the same trench for both.
 */
export function leaveTracks(effects: Effects, tracks: 'footprints' | 'bike', from: string, elevated: boolean, at: Vec3, facing: Facing, faced: Facing | undefined): void {
  const add = (anim: string) => void effects.add(FLDEFF.TRACKS, anim, at, { facing, from: faced, ticks: TRACK_TICKS });
  if (isSnowWithShadows(from) && tracks === 'footprints') add('snow-shadow');
  if (onSand(from, elevated)) return add(tracks === 'bike' ? 'bike-tracks' : 'footprints');
  if (from === 'SNOW_DEEP' || from === 'SNOW_DEEPER' || from === 'SNOW_DEEPEST') return add('snow-deep');
  if (onShallowSnow(from, elevated)) add('snow-shallow');
}

/** The live field effects of the current map (not saved; a map load clears them). */
export class Effects {
  private live: Live[] = [];
  private nextKey = 1;
  /** What starts now is of this leaver (EffectView.leaver). */
  leaver: number | undefined;
  private readonly byIndex = new Map<number, { id: Id; name: string }[]>();

  constructor(
    private readonly reg: Registries,
    private readonly log: StubLog,
  ) {
    // The renderers are the base game's, by its numbers (several effects share one: the footprints and tracks).
    const base = baseNs(reg);
    for (const e of reg.fieldEffects.values()) {
      const n = ownNumber(e, base);
      if (n !== undefined) this.byIndex.set(n, [...(this.byIndex.get(n) ?? []), { id: e.id, name: e.name }]);
    }
  }

  /** The `fieldEffects` record a renderer draws, or null in a pack without one (logged as a stub). */
  record(renderer: number, anim: string, facing?: Facing, from?: Facing): Id | null {
    const records = this.byIndex.get(renderer) ?? [];
    const effect = records.length > 1 ? records.find((r) => r.name === recordName(anim, facing, from))?.id : records[0]?.id;
    if (records.length > 1 && !effect) throw new Error(`world: no fieldEffects record of renderer 0x${renderer.toString(16)} for ${anim} facing ${facing}`);
    if (!effect) this.log.stub(`fldeff:0x${renderer.toString(16)}`, `no fieldEffects record for renderer 0x${renderer.toString(16)} (${anim})`);
    return effect ?? null;
  }

  /**
   * Starts an effect at a position (nothing in a pack without its record). Effects that play a clip once take its length from the record's `animations[anim]`.
   * A `held` effect stays while `who` is on tile x/z (see `Live.held`); `settled` starts it on its clip's
   * last frame (the DS user int 0: the object was placed there, not walked in).
   */
  add(renderer: number, anim: string, at: Vec3, opts: { facing?: Facing; from?: Facing; follow?: Occupant; ticks?: number | null; held?: { who: Occupant; x: number; z: number; settled: boolean } } = {}): number | null {
    const effect = this.record(renderer, anim, opts.facing, opts.from);
    if (!effect) return null;
    let ticks = opts.ticks;
    let tick = 0;
    let held: Live['held'];
    if (ticks === undefined || opts.held) {
      const clip = this.reg.fieldEffects.get(effect)!.animations?.[anim];
      if (!clip) throw new Error(`world: fieldEffects ${effect} has no '${anim}' animation`);
      ticks = clip.ticks;
      if (opts.held) {
        const { who, x, z, settled } = opts.held;
        held = { who, x, z, clip: clip.ticks };
        ticks = null;
        if (settled) tick = clip.ticks - 1;
      }
    }
    const key = this.nextKey++;
    this.live.push({ key, effect, renderer, anim, tick, ticks, cur: [...at], prev: [...at], follow: opts.follow ?? null, ...(opts.facing ? { facing: opts.facing } : {}), ...(held ? { held } : {}), ...(this.leaver === undefined ? {} : { leaver: this.leaver }) });
    return key;
  }

  /**
   * Starts an effect found by record name (the field moves' animations, which no FIELD_EFFECT_RENDERER drives). It lasts its
   * record clip `anim`, a looping one until it is removed, and goes over into `then` when it ends, under the same key. A pack
   * without the record logs a stub.
   */
  addNamed(name: string, anim: string, at: Vec3, opts: { follow?: Occupant; then?: { name: string; anim: string } } = {}): number | null {
    const play = this.named(name, anim);
    if (!play) return null;
    const next = opts.then && this.named(opts.then.name, opts.then.anim);
    const key = this.nextKey++;
    this.live.push({ key, ...play, renderer: -1, tick: 0, cur: [...at], prev: [...at], follow: opts.follow ?? null, ...(next ? { next } : {}) });
    return key;
  }

  private named(name: string, anim: string): Pick<Live, 'effect' | 'anim' | 'ticks'> | null {
    const effect = [...this.reg.fieldEffects.values()].find((e) => e.name === name);
    if (!effect) {
      this.log.stub(`fldeff:${name}`, `no fieldEffects record named ${name}`);
      return null;
    }
    const clip = effect.animations?.[anim];
    if (!clip) throw new Error(`world: fieldEffects ${effect.id} has no '${anim}' animation`);
    return { effect: effect.id, anim, ticks: clip.loop ? null : clip.ticks };
  }

  /** The live effect of a renderer that follows `who`, or null. */
  following(renderer: number, who: Occupant): number | null {
    return this.live.find((e) => e.renderer === renderer && e.follow === who)?.key ?? null;
  }

  /** What `who` stands in or takes along is a leaver's from now on. */
  handOver(who: Occupant, leaver: number): void {
    for (const e of this.live) if (e.follow === who || e.held?.who === who) e.leaver = leaver;
  }

  has(key: number | null): boolean {
    return key !== null && this.live.some((e) => e.key === key);
  }

  remove(key: number | null): void {
    this.live = this.live.filter((e) => e.key !== key);
  }

  /** Puts an effect elsewhere at once, without a slide between. */
  place(key: number, at: Vec3): void {
    const e = this.live.find((x) => x.key === key);
    if (!e) throw new Error(`world: no live effect ${key}`);
    e.cur = [...at];
  }

  /** Pins a following effect to a position (the surf blob while the player jumps on or off it). */
  setFollow(key: number | null, follow: Occupant | null): void {
    const e = this.live.find((x) => x.key === key);
    if (e) e.follow = follow;
  }

  clear(): void {
    this.live = [];
  }

  /**
   * One tick: ages every effect, ends the timed ones, moves the following ones with their object. A held
   * effect ends when its object is not among `present`, or once `tick` reaches its clip length (the DS
   * plays the rustle to its end first) and the object stands elsewhere (ov5_021F2FAC).
   */
  step(present: readonly Occupant[]): void {
    for (const e of this.live) {
      e.tick++;
      e.prev = e.follow ? [...e.follow.prev] : [...e.cur];
      if (e.follow) {
        e.cur = [...e.follow.cur];
        e.facing = e.follow.facing;
      }
      if (e.next && e.tick === e.ticks) {
        Object.assign(e, e.next, { tick: 0 });
        delete e.next;
      }
    }
    this.live = this.live.filter((e) => {
      const h = e.held;
      if (e.follow && !present.includes(e.follow)) return false;
      if (h) return present.includes(h.who) && (e.tick < h.clip || (h.who.x === h.x && h.who.z === h.z));
      return e.ticks === null || e.tick < e.ticks;
    });
  }

  view(): EffectView[] {
    return this.live.map((e) => ({ key: e.key, effect: e.effect, cur: [...e.cur], prev: [...e.prev], anim: e.anim, tick: e.tick, ...(e.facing ? { facing: e.facing } : {}), ...(e.leaver === undefined ? {} : { leaver: e.leaver }) }));
  }
}
