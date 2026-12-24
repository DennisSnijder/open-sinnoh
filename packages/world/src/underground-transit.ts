/**
 * The map change to or from the Underground (decomp field_map_change.c: FieldTask_MapChangeToUnderground,
 * _FromUnderground, without the DS Wireless prompt and its save) and the move to or from the secret base
 * (SecretBases_MoveToFromSecretBaseTask), a step per tick.
 *
 * Going down: the BGM fades (Sound_FadeOutBGM 30 frames) while the player jumps into the hole and the screen fades, the map
 * changes (facing down) once the BGM is quiet, the player falls in, then the top screen's 30-frame fade in. Going up: the top
 * screen's fade out, then the BGM fades while the player rises and the screen fades to white, the map changes, the player
 * jumps out of the hole (underground-transition.ts draws both). The secret base's move keeps the BGM and only fades out and in.
 */
import type { Id } from '@opensinnoh/core';
import type { Facing } from '@opensinnoh/contracts';
import { WARP_FADE_TICKS } from './mapchange.ts';
import { UgTransition, type UgTransitionHost, type UgTransitionPart } from './underground-transition.ts';

/** BrightnessController_StartTransition(30, …): the Underground's top screen fading in after the way down, out before the way up. */
const TOP_SCREEN_FADE = 30;

export interface UndergroundTransitHost extends UgTransitionHost {
  gender(): 'male' | 'female';
  fadeOutBgm(): void;
  bgmFading(): boolean;
  /** Loads the Underground (`down`) or the surface, the player facing down. */
  changeMap(zone: Id, x: number, z: number, down: boolean): void;
  /** Loads the same zone at another place, the visit's Underground kept. */
  moveWithin(zone: Id, x: number, z: number, facing: Facing): void;
}

/** A move to or from the secret base: which way the player faces there, and what follows. */
interface BaseMove {
  facing: Facing;
  then: () => void;
}

export class UndergroundTransit {
  /**
   * The Underground's phases: `top` (the top screen's fade before going up: `wait`), `start` (the BGM fades, the jump or the
   * rise: `anim`), `load` (the map change once the BGM is quiet), `arrive` (the fall or the jump out), `settle` (the top
   * screen's fade after going down: `wait`). The base's: `out` and `in`, the fades around the move.
   */
  private now: { phase: 'out' | 'in' | 'top' | 'start' | 'load' | 'arrive' | 'settle'; zone: Id; x: number; z: number; down: boolean; base?: BaseMove; anim?: UgTransition; wait?: number } | null = null;

  constructor(private readonly h: UndergroundTransitHost) {}

  busy(): boolean {
    return this.now !== null;
  }

  /** On the way up to the surface. */
  leaving(): boolean {
    return this.now !== null && !this.now.down && !this.now.base;
  }

  /** The way down or up while it draws. */
  view() {
    return this.now?.anim?.view() ?? null;
  }

  start(zone: Id, x: number, z: number, down: boolean, base?: BaseMove): void {
    if (base) {
      this.now = { phase: 'out', zone, x, z, down, base };
      this.h.fade('out', WARP_FADE_TICKS, 'black');
      return;
    }
    if (!down) {
      // FieldTask_MapChangeFromUnderground: the top screen ends and fades out first (BrightnessController 30 frames).
      this.now = { phase: 'top', zone, x, z, down, wait: TOP_SCREEN_FADE };
      return;
    }
    this.h.fadeOutBgm();
    this.now = { phase: 'start', zone, x, z, down, anim: this.anim('enter-start') };
  }

  private anim(part: UgTransitionPart): UgTransition {
    return new UgTransition(part, this.h.gender(), this.h);
  }

  step(): void {
    const t = this.now;
    if (!t) return;
    if (t.base) {
      if (!this.h.fadeDone()) return;
      if (t.phase === 'in') {
        this.now = null;
        t.base.then();
        return;
      }
      this.h.moveWithin(t.zone, t.x, t.z, t.base.facing);
      t.phase = 'in';
      this.h.fade('in', WARP_FADE_TICKS, 'black');
      return;
    }
    switch (t.phase) {
      case 'top':
        if (--t.wait! > 0) return;
        this.h.fadeOutBgm();
        t.phase = 'start';
        t.anim = this.anim('exit-start');
        return;
      case 'start':
        t.anim!.step();
        if (t.anim!.done) t.phase = 'load';
        return;
      case 'load':
        if (this.h.bgmFading()) return;
        this.h.changeMap(t.zone, t.x, t.z, t.down);
        t.phase = 'arrive';
        t.anim = this.anim(t.down ? 'enter-arrive' : 'exit-arrive');
        t.anim.step();
        return;
      case 'arrive':
        t.anim!.step();
        if (!t.anim!.done) return;
        if (!t.down) {
          this.now = null;
          return;
        }
        // FieldTask_MapChangeToUnderground's last state: the top screen's fade in (BrightnessController 30 frames).
        t.phase = 'settle';
        t.wait = TOP_SCREEN_FADE;
        return;
      case 'settle':
        if (--t.wait! <= 0) this.now = null;
        return;
      default:
        throw new Error(`world: the Underground's map change has no phase ${t.phase}`);
    }
  }
}
