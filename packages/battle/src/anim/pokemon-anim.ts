/**
 * What a Pokémon's picture does when it enters (decomp pokemon_anim.c and pokemon_sprite.c TickPokemonSpriteAnim): it
 * steps through its two frames by the species' own table while a script (`BattleAnimData.pokemonAnims`) moves, stretches,
 * turns and tints the whole of it. Headless, a tick a game frame (30 Hz); the battle, the evolution, the hatching, the
 * capsule editor's Test and the summary all play the same thing on the DS, so any of them can hold a player and draw its
 * `view`.
 */
import type { PokemonEntranceView, PokemonSpriteAnim } from '@opensinnoh/contracts';
import { cosIdx, idiv, sinIdx, u16 } from './fx.ts';

/** The script's commands (generated/pokemon_anim_commands), those the games' scripts use. */
const OP = {
  End: 0,
  WaitFrame: 1,
  SetVarIf: 3,
  SetVar: 4,
  Add: 6,
  Multiply: 7,
  Subtract: 8,
  Divide: 9,
  Modulo: 10,
  Loop: 11,
  LoopEnd: 12,
  UpdateSpriteAttribute: 15,
  Sin: 16,
  UpdateAttribute: 20,
  ApplyTranslation: 21,
  ApplyScaleAndRotation: 22,
  SetOffset: 23,
  WaitTransform: 24,
  SetYNormalization: 25,
  Curve: 26,
  CurveEven: 27,
  Linear: 28,
  LinearEven: 29,
  LinearBounded: 30,
  SetStartDelay: 31,
  Fade: 32,
  WaitFade: 33,
} as const;
/** The operands' constants (generated/pokemon_anim_constants). */
const FROM_VALUE = [18, 20];
const FROM_VAR = [19, 21];
const LESS = 15;
const GREATER = 16;
const SET = 22;
const CALC = { set: 24, add: 25, increment: 26 };
const NORMALIZE = { shrunk: 27, off: 28, always: 29 };
const CURVE = { sin: 30, cos: 31, negativeSin: 32, negativeCos: 33 };
/** MON_SPRITE_X_PIVOT, the one sprite attribute the scripts set directly. */
const SPRITE_X_PIVOT = 10;
/** 100 % (MON_AFFINE_SCALE). */
const FULL = 256;
/** A script that runs this many commands in a tick never waits (MAX_ANIM_SCRIPT_COMMANDS). */
const MAX_COMMANDS = 256;

type Member = 'translateX' | 'translateY' | 'offsetX' | 'offsetY' | 'scaleX' | 'scaleY' | 'rotation';
/** UpdateAttribute's and SetOffset's attributes (ANIM_TRANSLATE_X on), and a transform's (TRANSFORM_TYPE_OFFSET_X on). */
const ATTRIBUTES: readonly Member[] = ['translateX', 'translateY', 'offsetX', 'offsetY', 'scaleX', 'scaleY', 'rotation'];
const TRANSFORMED: readonly Member[] = ['offsetX', 'offsetY', 'scaleX', 'scaleY', 'rotation'];

const pick = <T>(list: readonly T[], i: number, what: string): T => {
  const v = list[i];
  if (v === undefined) throw new Error(`pokemon anim: ${what} ${i}`);
  return v;
};

/** One value moving over some ticks; `step` returns false after its last. */
interface Transform {
  delay: number;
  step(): boolean;
}

/** The script: the whole picture's offset, scale, turn, pivot and tint. */
class Body {
  private at = 0;
  private delay: number;
  private readonly vars = new Array<number>(8).fill(0);
  private readonly m: Record<Member, number> = { translateX: 0, translateY: 0, offsetX: 0, offsetY: 0, scaleX: 0, scaleY: 0, rotation: 0 };
  private transforms: Transform[] = [];
  private waiting: 'transform' | 'fade' | null = null;
  private normalize: number = NORMALIZE.off;
  private loop: { start: number; left: number } | null = null;
  private fading: { cur: number; target: number; delay: number; counter: number; color: number } | null = null;
  /** As last applied to the sprite. */
  shown = { x: 0, y: 0, scaleX: FULL, scaleY: FULL, rotation: 0, pivotX: 0 };
  tint: { color: number; amount: number } | null = null;
  done = false;

  constructor(
    private readonly code: readonly number[],
    startDelay: number,
    private readonly flip: boolean,
  ) {
    this.delay = startDelay;
  }

  tick(): void {
    if (!this.done) {
      if (this.delay > 0) this.delay--;
      else this.run();
    }
    this.fadeStep();
  }

  private run(): void {
    // A wait goes on through the tick a transform ends in.
    const moving = this.transforms.length > 0;
    this.transforms = this.transforms.filter((t) => (t.delay > 0 ? t.delay-- > 0 : t.step()));
    if (this.waiting === 'transform') {
      if (moving) return this.apply();
      this.waiting = null;
    }
    if (this.waiting === 'fade') {
      if (this.fading) return;
      this.waiting = null;
    }
    for (let n = 0; n < MAX_COMMANDS; n++) if (!this.command()) return;
    throw new Error('pokemon anim: a script that never waits');
  }

  private word(): number {
    const w = this.code[this.at++];
    if (w === undefined) throw new Error('pokemon anim: the script runs past its end');
    return w;
  }

  /** An operand: a number, or a variable's when `kind` says so. */
  private operand(kind: number): number {
    const w = this.word();
    if (FROM_VALUE.includes(kind)) return w;
    if (!FROM_VAR.includes(kind)) throw new Error(`pokemon anim: operand kind ${kind}`);
    return pick(this.vars, w, 'variable');
  }

  /** Runs a command; false when the script waits for the next tick. */
  private command(): boolean {
    const { vars, m } = this;
    const op = this.word();
    switch (op) {
      case OP.End:
        this.shown = { x: 0, y: 0, scaleX: FULL, scaleY: FULL, rotation: 0, pivotX: 0 };
        this.done = true;
        return false;
      case OP.WaitFrame:
        return false;
      case OP.SetVarIf: {
        const kind = this.word();
        const left = pick(vars, this.word(), 'variable');
        const right = this.operand(kind);
        const condition = this.word();
        const from = this.word();
        const to = this.word();
        const value = this.operand(from);
        if (condition === LESS ? left < right : condition === GREATER ? left > right : left === right) vars[to] = value;
        return true;
      }
      case OP.SetVar: {
        const to = this.word();
        vars[to] = this.word();
        return true;
      }
      case OP.Add:
      case OP.Multiply: {
        const to = this.word();
        const kind = this.word();
        const a = pick(vars, this.word(), 'variable');
        const b = this.operand(kind);
        vars[to] = op === OP.Add ? a + b : a * b;
        return true;
      }
      case OP.Subtract:
      case OP.Divide:
      case OP.Modulo: {
        const to = this.word();
        const kinds = [this.word(), this.word()] as const;
        const a = this.operand(kinds[0]);
        const b = this.operand(kinds[1]);
        vars[to] = op === OP.Subtract ? a - b : op === OP.Divide ? idiv(a, b) : a % b;
        return true;
      }
      case OP.Loop:
        if (this.loop) throw new Error('pokemon anim: a loop in a loop');
        this.loop = { left: this.word(), start: this.at };
        return true;
      case OP.LoopEnd:
        if (!this.loop) throw new Error('pokemon anim: the end of no loop');
        if (--this.loop.left > 0) this.at = this.loop.start;
        else this.loop = null;
        return true;
      case OP.UpdateSpriteAttribute: {
        const attribute = this.word();
        if (attribute !== SPRITE_X_PIVOT) throw new Error(`pokemon anim: sprite attribute ${attribute}`);
        const value = this.operand(this.word());
        this.shown.pivotX = this.word() === SET ? value : this.shown.pivotX + value;
        return true;
      }
      case OP.Sin: {
        const to = this.word();
        const angle = pick(vars, this.word(), 'variable');
        const amplitude = this.operand(this.word());
        const offset = this.operand(this.word());
        vars[to] = (sinIdx(angle + offset) * amplitude) >> 12;
        return true;
      }
      case OP.UpdateAttribute: {
        const attribute = pick(ATTRIBUTES, this.word() - 8, 'attribute');
        const value = this.operand(this.word());
        m[attribute] = this.word() === SET ? value : m[attribute] + value;
        return true;
      }
      case OP.ApplyTranslation:
        this.applyTranslation();
        return true;
      case OP.ApplyScaleAndRotation:
        this.applyScaleAndRotation();
        return true;
      case OP.SetOffset: {
        const value = pick(vars, this.word(), 'variable');
        // Either name of an axis sets its offset.
        m[pick(['offsetX', 'offsetY', 'offsetX', 'offsetY'] as const, this.word() - 8, 'attribute')] = value;
        return true;
      }
      case OP.WaitTransform:
        this.waiting = 'transform';
        this.apply();
        return false;
      case OP.SetYNormalization:
        this.normalize = this.word();
        return true;
      case OP.Curve:
      case OP.CurveEven:
      case OP.Linear:
      case OP.LinearEven:
      case OP.LinearBounded: {
        const t = this.transform(op);
        if (t.delay > 0) t.delay--;
        else if (!t.step()) return true;
        this.transforms.push(t);
        return true;
      }
      case OP.SetStartDelay:
        this.delay = this.word();
        return false;
      case OP.Fade: {
        const [cur, target, delay, color] = [this.word(), this.word(), this.word(), this.word()];
        this.fading = { cur, target, delay, counter: 0, color };
        return true;
      }
      case OP.WaitFade:
        if (!this.fading) return true;
        this.waiting = 'fade';
        return false;
      default:
        throw new Error(`pokemon anim: command ${op}`);
    }
  }

  /** A transform command's operands: how it joins the value, its delay, then its own. */
  private transform(op: number): Transform {
    const { m } = this;
    const calc = this.word();
    const delay = this.word();
    const curve = op === OP.Curve || op === OP.CurveEven;
    const shape = curve ? this.word() : 0;
    const member = pick(TRANSFORMED, this.word() - 35, 'transform');
    const original = m[member];
    const put = (v: number) => {
      m[member] = calc === CALC.set ? v : calc === CALC.add ? original + v : m[member] + v;
    };
    let n = 0;
    if (curve) {
      const [amplitude, turn, from, ticks] = [this.word(), this.word(), this.word(), this.word()];
      return {
        delay,
        step: () => {
          n++;
          const angle = u16((op === OP.Curve ? turn * n : idiv(turn * n, ticks)) + from);
          const wave = ((shape === CURVE.sin || shape === CURVE.negativeSin ? sinIdx(angle) : cosIdx(angle)) * amplitude) >> 12;
          put(shape === CURVE.sin || shape === CURVE.cos ? wave : -wave);
          return n < ticks;
        },
      };
    }
    if (op === OP.LinearEven) {
      const [distance, ticks] = [this.word(), this.word()];
      return {
        delay,
        step: () => {
          put(idiv(++n * distance, ticks));
          return n < ticks;
        },
      };
    }
    // A speed and its growth a tick, summed: for some ticks, or until a bound.
    const [speed, growth, last] = [this.word(), this.word(), this.word()];
    let sum = 0;
    return {
      delay,
      step: () => {
        const by = speed + growth * n++;
        sum += by;
        let more = n < last;
        if (op === OP.LinearBounded) {
          const base = calc === CALC.add ? original : 0;
          more = by < 0 ? base + sum > last : base + sum < last;
          if (!more) sum = last - base;
        }
        put(sum);
        return more;
      },
    };
  }

  private apply(): void {
    this.applyTranslation();
    this.applyScaleAndRotation();
  }

  private applyTranslation(): void {
    const { m } = this;
    this.shown.x = (m.translateX + m.offsetX) * (this.flip ? -1 : 1);
    this.shown.y = m.translateY + m.offsetY;
  }

  private applyScaleAndRotation(): void {
    const { m, shown } = this;
    shown.scaleX = FULL + m.scaleX;
    shown.scaleY = FULL + m.scaleY;
    shown.rotation = u16(m.rotation);
    // Shrunk about its middle, the picture comes down to keep its feet where they are.
    if (this.normalize === NORMALIZE.always || (this.normalize === NORMALIZE.shrunk && m.scaleY < 0)) shown.y += idiv(-m.scaleY, 8);
  }

  /** PokemonSprite_StartFade's steps: the tint moves one of 16 a tick, after `delay` more each. */
  private fadeStep(): void {
    const f = this.fading;
    if (!f) return;
    if (f.counter > 0) {
      f.counter--;
      return;
    }
    f.counter = f.delay;
    this.tint = f.cur ? { color: f.color, amount: f.cur } : null;
    if (f.cur === f.target) this.fading = null;
    else f.cur += f.cur > f.target ? -1 : 1;
  }
}

export class PokemonAnimPlayer {
  /** The frame table's row showing, and the ticks before the next; past the last row, the first picture for good. */
  private row = 0;
  private left: number;
  private readonly body: Body;

  /**
   * `anim`: the species' front or back animation. `scripts`: `BattleAnimData.pokemonAnims`. `flip`: the picture is drawn
   * mirrored (as the summary does), so it moves the other way. The view is the first frame's from the start.
   */
  constructor(
    private readonly anim: PokemonSpriteAnim,
    scripts: readonly (readonly number[])[],
    flip = false,
  ) {
    this.left = anim.frames[0]?.ticks ?? 0;
    this.body = new Body(pick(scripts, anim.animation, 'script'), anim.startDelay, flip);
  }

  /** The picture and the body have both come to rest. */
  get done(): boolean {
    return this.row >= this.anim.frames.length && this.body.done;
  }

  tick(): void {
    if (this.row < this.anim.frames.length && this.left-- <= 0) this.left = this.anim.frames[++this.row]?.ticks ?? 0;
    this.body.tick();
  }

  get view(): PokemonEntranceView {
    const f = this.anim.frames[this.row];
    const { x, y, scaleX, scaleY, rotation, pivotX } = this.body.shown;
    return {
      frame: f?.frame === 1 ? 1 : 0,
      // The table's own dx moves the picture; its dy is never read (MON_SPRITE_X_OFFSET alone).
      dx: x + (f?.dx ?? 0),
      dy: y,
      scaleX: scaleX / FULL,
      scaleY: scaleY / FULL,
      rotation: rotation / 0x10000,
      pivotX,
      fade: this.body.tint,
    };
  }
}
