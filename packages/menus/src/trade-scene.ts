/**
 * The trade scene's seven phases (decomp cutscenes/trade_sequence, sTradePhaseTable for TRADE_TYPE_NORMAL), run headless
 * tick by tick: what stands where, and its sounds, messages and cries through `TradeCues`. The app draws it (`TradeView`).
 *
 * A phase is a generator, a yield a 30 Hz tick; what runs beside it is a task. The DS runs some tasks at each VBlank
 * (SysTask_ExecuteOnVBlank), so twice a tick, and its sprites step at 60 Hz too.
 *
 * The DS plays the tube and the two skies over both its screens, and swaps which one has the ball once it has left the
 * first. Here one screen follows the ball: `rise` is how far the view has gone from the lower screen up to the upper one.
 */
import type { TradeView } from '@opensinnoh/contracts';

type Vec = [x: number, y: number, z: number];
type Phase = TradeView['phase'];
type Run = Generator<void, void, void>;

export interface TradeCues {
  se(name: string): void;
  /** The trade bank's message, or null to take the box away. */
  message(n: number | null): void;
  cry(which: 'sent' | 'received'): void;
  fanfare(): void;
  fanfarePlaying(): boolean;
}

/** BG and view heights of one DS screen, in px. */
const H = 192;
const W = 256;
/** A full turn of the DS's 16-bit angles. */
const TURN = 0x10000;
const rad = (angle: number) => (angle / TURN) * 2 * Math.PI;
/** The ball model's radius (demo_trade.narc 27). */
const BALL_RADIUS = 9.6;
/** Trade3DScene_InitCamera: the camera's distance and half its field of view, in degrees. */
const CAMERA_DISTANCE = 300;
const FOV = 22;

/** The scene's camera: it turns about its target, or about itself (Camera_SetAngleAroundTarget, _AdjustAngleAroundSelf). */
class Camera {
  private angle = 0;
  position: Vec = [0, 0, CAMERA_DISTANCE];
  target: Vec = [0, 0, 0];

  constructor(
    readonly halfFov: number,
    readonly ortho = false,
  ) {}

  private arm(): Vec {
    return [0, Math.sin(rad(-this.angle)) * CAMERA_DISTANCE, Math.cos(rad(this.angle)) * CAMERA_DISTANCE];
  }

  /** About the target, which is the origin. */
  around(angle: number): this {
    this.angle = angle;
    this.position = this.arm();
    return this;
  }

  turn(by: number): this {
    this.angle += by;
    const arm = this.arm();
    this.target = this.position.map((v, i) => v - arm[i]!) as Vec;
    return this;
  }

  /** Where a point falls on the 256×192 screen, and the px a unit there takes; null behind the camera. */
  project(p: Vec): { x: number; y: number; k: number } | null {
    const [, fy, fz] = this.target.map((v, i) => (v - this.position[i]!) / CAMERA_DISTANCE) as Vec;
    const y = p[1] - this.position[1];
    const z = p[2] - this.position[2];
    const depth = y * fy + z * fz;
    const tan = Math.tan((this.halfFov * Math.PI) / 180);
    if (!this.ortho && depth <= 0) return null;
    const k = H / 2 / (tan * (this.ortho ? CAMERA_DISTANCE : depth));
    // The camera never turns sideways: its right is x, its up is in the y-z plane.
    return { x: W / 2 + p[0] * k, y: H / 2 - (y * -fz + z * fy) * k, k };
  }
}

interface Ball {
  at: Vec;
  /** 65536ths of a turn. */
  turn: Vec;
  scale: number;
  /** 0–31. */
  alpha: number;
}

/** The ball's circling in the tube: how fast and how wide, each easing to its goal over some ticks (BallPathState). */
class Ease {
  private step = 0;
  private left = 0;
  private goal: number;
  constructor(public value: number) {
    this.goal = value;
  }
  to(goal: number, ticks: number): this {
    this.step = (goal - this.value) / ticks;
    this.goal = goal;
    this.left = ticks;
    return this;
  }
  tick(): number {
    if (this.left && --this.left === 0) this.value = this.goal;
    else if (this.left) this.value += this.step;
    return this.value;
  }
}

const TUBE_CAMERA = 60384;
const SKY_LOW = 6371;
const SKY_HIGH = 4432;
const SKY_FOV = 11;
/** The sky's ball: where its circle's centre starts and ends, the circle and its turns (ball_flyby_phase.c, receive_ball_phase.c). */
const NEAR: Vec = [0, -175.125, 226];
const NEAR_ARRIVED: Vec = [0, -195.125, 201];
const FAR: Vec = [0, 982.75, -444];
const SKY_ORBIT = { x: 18.5, y: 24.75, from: 55408, speed: 2736 };
/** Where the ball is a point in the sky: its circle and size. */
const FAR_ORBIT = 0.5;
const FAR_SCALE = 0.125;
const FAR_TICKS = 12;
/** The view's climb (or fall) between the DS's two screens, ours. */
const RISE_TICKS = 8;
/** TradeTubePhase_CreateSprites: 20 beams at x 12 + r % 232, y −28 + r % 452, r the DS's Mersenne Twister from its fixed seed. */
const BEAMS = 20;
const BEAM_SEED = 56182737;
const BEAM_SPEED = 33;
const BEAM_END = 424;
const BEAM_START = -28;
/** One DS animation frame lasts two of `trade/ball`'s 60 Hz ticks. */
const CLOSING = [0, 1, 2, 3, 4, 4, 5, 5, 6, 6];
const OPENING = [6, 6, 5, 5, 4, 4, 3, 2, 1, 0];
const SPARKLE = [10, 10, 11, 11, 12, 12, 13, 13, 14, 14];

/** The first `n` numbers of the DS's Mersenne Twister (MTRNG_SetSeed, MTRNG_Next) from `seed`. */
function twister(seed: number, n: number): number[] {
  const mt = new Uint32Array(624);
  mt[0] = seed;
  for (let i = 1; i < 624; i++) mt[i] = Math.imul(1812433253, mt[i - 1]! ^ (mt[i - 1]! >>> 30)) + i;
  return Array.from({ length: n }, (_, i) => {
    const y = (mt[i]! & 0x80000000) | (mt[i + 1]! & 0x7fffffff);
    let r = mt[i + 397]! ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
    r ^= r >>> 11;
    r ^= (r << 7) & 0x9d2c5680;
    r ^= (r << 15) & 0xefc60000;
    return (r ^ (r >>> 18)) >>> 0;
  });
}

export class TradeScene {
  phase: Phase = 'send';
  /** Ticks since the phase began. */
  time = 0;
  private readonly run: Run;
  private tasks: { run: Run; perTick: 1 | 2; done: boolean }[] = [];
  private camera = new Camera(FOV);
  private ball: Ball | null = null;
  private view_: Pick<TradeView, 'mon' | 'white' | 'disc' | 'light' | 'pass' | 'ds' | 'fade'> & { rise: number } = this.empty();
  /** The ball belongs to the screen the view goes to (false: to the one it leaves). */
  private swapped = false;

  constructor(private readonly cues: TradeCues) {
    this.run = this.scene();
  }

  /** One 30 Hz tick; true once the scene is over. */
  tick(): boolean {
    this.time++;
    if (this.run.next().done) return true;
    // A task started by another in this tick waits for the next.
    for (const t of [...this.tasks]) for (let i = 0; i < t.perTick && !t.done; i++) if (t.run.next().done) t.done = true;
    this.tasks = this.tasks.filter((t) => !t.done);
    return false;
  }

  view(): Omit<TradeView, 'app' | 'background' | 'sent' | 'received' | 'message'> {
    const { rise, ...v } = this.view_;
    const at = this.ball && this.camera.project(this.ball.at);
    return {
      phase: this.phase,
      tick: this.time,
      ...v,
      ...(v.ds ? { ds: { ...v.ds, lit: [...v.ds.lit], beams: v.ds.beams.map((b) => ({ ...b })) } } : {}),
      rise,
      ball: this.ball && at && this.ball.alpha
        ? {
            position: [...this.ball.at],
            rotation: this.ball.turn.map((a) => rad(a & 0xffff)) as Vec,
            scale: this.ball.scale,
            alpha: this.ball.alpha / 31,
            camera: { position: [...this.camera.position], target: [...this.camera.target], halfFov: this.camera.halfFov, ortho: this.camera.ortho },
            screen: { x: at.x, y: at.y, r: BALL_RADIUS * this.ball.scale * at.k },
            upper: this.swapped !== (this.phase === 'arrive'),
          }
        : null,
    };
  }

  private empty(): TradeScene['view_'] {
    return { mon: null, white: 0, disc: false, light: null, pass: null, ds: null, fade: null, rise: 0 };
  }

  private start(run: Run, perTick: 1 | 2 = 1): { done: boolean } {
    const task = { run, perTick, done: false };
    this.tasks.push(task);
    return task;
  }

  private *wait(ticks: number): Run {
    for (let i = 0; i < ticks; i++) yield;
  }

  private *until(done: () => boolean): Run {
    while (!done()) yield;
  }

  /** StartScreenFade: `level` sixteenths of the colour, over `steps` ticks. */
  private fade(color: 'white' | 'black', to: 'in' | 'out', steps: number): { done: boolean } {
    const v = this.view_;
    const at = (n: number) => (v.fade = { color, level: Math.round(((to === 'out' ? n : steps - n) / steps) * 16) });
    at(0);
    return this.start(
      (function* () {
        for (let n = 1; n <= steps; n++) {
          at(n);
          yield;
        }
        if (to === 'in') v.fade = null;
      })(),
    );
  }

  /** BrightnessAnimState: the Pokémon and the ball toward white and back, a step a VBlank. */
  private whiten(from: number, to: number, steps: number): { done: boolean } {
    const v = this.view_;
    v.white = from;
    return this.start(
      (function* () {
        for (let n = 1; n <= steps; n++) {
          v.white = Math.round(from + ((to - from) * n) / steps);
          yield;
        }
      })(),
      2,
    );
  }

  /** A `trade/ball` animation played once. */
  private light(cells: number[], y: number): { done: boolean } {
    const v = this.view_;
    v.light = { cell: cells[0]!, x: W / 2, y };
    return this.start(
      (function* () {
        for (const cell of cells) {
          v.light = { cell, x: W / 2, y };
          yield;
        }
        v.light = null;
      })(),
    );
  }

  private *scene(): Run {
    const phases: [Phase, () => Run][] = [
      ['send', () => this.send()],
      ['tube', () => this.tube()],
      ['flyby', () => this.flyby()],
      ['wormhole', () => this.wormhole()],
      ['arrive', () => this.arrive()],
      ['reveal', () => this.reveal()],
      ['receive', () => this.receive()],
    ];
    for (const [name, phase] of phases) {
      this.phase = name;
      this.time = 0;
      this.tasks = [];
      this.ball = null;
      this.swapped = false;
      this.view_ = this.empty();
      yield* phase();
    }
  }

  private inView(): boolean {
    const at = this.camera.project(this.ball!.at);
    if (!at) return false;
    const r = BALL_RADIUS * this.ball!.scale * at.k;
    return at.x + r > 0 && at.x - r < W && at.y + r > 0 && at.y - r < H;
  }

  /** The DS's screen swap: the view goes to the other screen, whose camera and ball these are now. */
  private swap(camera: Camera): void {
    const v = this.view_;
    const from = v.rise;
    this.camera = camera;
    this.swapped = true;
    this.start(
      (function* () {
        for (let n = 1; n <= RISE_TICKS; n++) {
          v.rise = Math.abs(from - n / RISE_TICKS);
          yield;
        }
      })(),
    );
  }

  /** send_phase.c. */
  private *send(): Run {
    const v = this.view_;
    this.camera = new Camera(FOV);
    v.mon = 'sent';
    const lit = this.fade('black', 'in', 16);
    yield* this.until(() => lit.done);
    v.disc = true;
    yield* this.wait(11);
    this.cues.message(0);
    yield* this.wait(61);
    this.cues.message(1);
    this.cues.cry('sent');
    yield* this.wait(61);
    this.cues.message(null);
    yield* this.wait(21);
    // TradeSendPhase_ThrowBall.
    this.cues.se('SEQ_SE_DP_KOUKAN01');
    const white = this.whiten(0, 16, 12);
    yield* this.until(() => white.done);
    v.mon = null;
    const closed = this.light(CLOSING, 90);
    yield* this.until(() => closed.done);
    this.ball = { at: [0, 26.5, 115.5], turn: [0, 0xf000, 0], scale: 1, alpha: 31 };
    this.whiten(16, 0, 16);
    const bounce = { count: 0 };
    const bounced = this.start(this.bounce(this.ball, bounce));
    yield* this.until(() => bounce.count >= 2);
    const dark = this.fade('black', 'out', 24);
    yield* this.until(() => dark.done && bounced.done);
  }

  /** BallBounceState_Task: the ball drops on the disc, rolls a little and lies still. */
  private *bounce(ball: Ball, bounce: { count: number }): Run {
    let speed = 12128 / 4096;
    let spin = 0;
    let rest = 0;
    for (;;) {
      if (!rest) {
        const falling = speed < 0;
        ball.at[1] += speed;
        speed -= 1920 / 4096;
        if (falling && ball.at[1] <= -4) {
          ball.at[1] = -4;
          speed *= -0.44;
          if (speed < 4000 / 4096) rest = 1;
          this.cues.se('SEQ_SE_DP_KON');
          bounce.count++;
          if (bounce.count === 1) spin = 176;
          if (bounce.count === 3) spin += 80;
        }
      }
      ball.turn[0] += spin;
      ball.turn[2] -= spin;
      ball.at[0] += (spin * 5) / 4096;
      ball.at[2] += (spin * 5) / 4096;
      if (rest) {
        spin -= 14;
        if (++rest > 31) return;
      }
      yield;
    }
  }

  /** PaletteShimmerEffect: every 30 ticks a ring of light runs out of the DS (`way` 1) or into it (-1), a step every two ticks. */
  private *signal(way: 1 | -1, stop: { stop: boolean }): Run {
    const lit = this.view_.ds!.lit;
    let next = 0;
    let rings: { at: number; age: number }[] = [];
    while (!stop.stop || rings.length) {
      if (!stop.stop && --next <= 0) {
        this.cues.se('SEQ_SE_DP_KOUKAN08');
        next = 30;
        rings.push({ at: way === 1 ? -1 : 16, age: 0 });
      }
      for (const r of rings) if (++r.age % 2 === 0) r.at += way;
      rings = rings.filter((r) => r.age < 32);
      lit.splice(0, lit.length, ...rings.map((r) => r.at).filter((n) => n > 0 && n < 16));
      yield;
    }
  }

  /** BgScaleAnimation: the DS picture's size, `scale` map px a screen px, changing ever faster. Runs at each VBlank. */
  private *zoom(to: number): Run {
    const ds = this.view_.ds!;
    const from = ds.scale;
    for (let rate = 1; ; rate += 296) {
      const step = Math.floor((ds.scale * rate) / 32) / 4096;
      ds.scale = from < to ? Math.min(to, ds.scale + step) : Math.max(to, ds.scale - step);
      if (ds.scale === to) return;
      yield;
    }
  }

  /** tube_phase.c: the DS calls, the ball circles over it and shoots up; then it rides the beam of light. */
  private *tube(): Run {
    const v = this.view_;
    const ds = (v.ds = { map: 'send', scale: 1152 / 4096, centre: 144, y: 0, lit: [], ringsY: 0, beams: [] } as NonNullable<TradeView['ds']>);
    this.camera = new Camera(FOV).around(TUBE_CAMERA);
    const stop = { stop: false };
    this.start(this.signal(1, stop));
    const zoomed = this.start(this.zoom(1), 2);
    const lit = this.fade('black', 'in', 8);
    yield* this.until(() => lit.done && zoomed.done);
    yield* this.wait(9);
    const ball: Ball = (this.ball = { at: [0, -55.5, 0], turn: [0, 0, 0], scale: 1.75, alpha: 0 });
    const speed = new Ease(16384).to(3328, 30);
    const wide = { x: new Ease(0).to(41, 30), z: new Ease(0).to(20, 30) };
    const spin = [new Ease(0), new Ease(0), new Ease(0)] as const;
    let angle = 0;
    /** BallPathState_Tick. */
    const circle = () => {
      speed.tick();
      angle += speed.value;
      ball.at[0] = Math.cos(rad(angle)) * wide.x.tick();
      ball.at[2] = Math.sin(rad(angle)) * wide.z.tick();
      ball.turn[1] += speed.value;
      spin.forEach((s, i) => (ball.turn[i]! += s.tick()));
    };
    for (let n = 1; n <= 30; n++) {
      ball.alpha = Math.min(31, Math.floor((31 * n) / 24));
      ball.at[1] += (-8 + 55.5) / 30;
      circle();
      yield;
    }
    wide.x.to(4, 60);
    wide.z.to(4, 60);
    spin[0].to(-0x800, 30);
    for (let up = 0.125; this.inView(); up += 0.125) {
      ball.at[1] += up;
      circle();
      yield;
    }
    // BallPathState_StartReturn: the same ball from below, on the upper screen, seen level.
    this.swap(new Camera(FOV, true));
    ball.scale = 2;
    ball.at[1] = -128;
    wide.x.to(0, 20);
    wide.z.to(0, 20);
    spin[1].to(-speed.value, 30);
    spin[2].to(0x100, 50);
    this.start(this.beam(ds, stop));
    for (const [to, ticks] of [[-17, 20], [-17, 110], [-58.5, 53], [-58.5, 2]] as const) {
      const step = (to - ball.at[1]) / ticks;
      for (let n = 0; n < ticks; n++) {
        ball.at[1] += step;
        circle();
        yield;
      }
    }
    while (this.inView()) {
      ball.at[1] += 32;
      circle();
      yield;
    }
    const white = this.fade('white', 'out', 4);
    yield* this.until(() => white.done);
  }

  /** TradeTubePhase_Exit, TubeBgScrollState and TubeParticleScrollState: the last ring out, then down comes the light. */
  private *beam(ds: NonNullable<TradeView['ds']>, stop: { stop: boolean }): Run {
    yield* this.wait(3);
    stop.stop = true;
    yield* this.until(() => !ds.lit.length);
    yield* this.wait(3);
    this.start(this.beams(ds));
    let speed = 0;
    let gone = 0;
    for (let n = 0; ; n++) {
      if (n === 40) this.cues.se('SEQ_SE_DP_KOUKAN10');
      // Two VBlanks.
      for (let i = 0; i < 2 && gone < 512; i++) gone += speed += 288 / 4096;
      ds.y = -Math.floor(gone);
      yield;
    }
  }

  private *beams(ds: NonNullable<TradeView['ds']>): Run {
    const r = twister(BEAM_SEED, BEAMS * 2);
    const all = Array.from({ length: BEAMS }, (_, i) => ({ x: 12 + (r[i * 2]! % 232), y: BEAM_START + (r[i * 2 + 1]! % 452), shown: false }));
    yield* this.until(() => ds.y <= -128);
    for (let n = 1; ; n++) {
      all.forEach((b, i) => {
        b.y += BEAM_SPEED;
        if (b.y < BEAM_END) return;
        b.y += BEAM_START - BEAM_END;
        // One more beam may come in every 13 ticks.
        if (i < Math.floor(n / 13)) b.shown = true;
      });
      ds.beams = all.filter((b) => b.shown).map(({ x, y }) => ({ x, y }));
      yield;
    }
  }

  /**
   * The ball on its circle in the sky, `way` round it: a tick's `move` takes the circle's centre on by `step`, `grow`
   * its size (0 a point in the sky, 1 as near).
   */
  private orbit(way: 1 | -1, centre: Vec, size: number): { move(step: Vec): void; grow(by: number): void } {
    const ball: Ball = (this.ball = { at: [...centre], turn: [0x2000, 0xe000, 0], scale: 1, alpha: 31 });
    let angle = SKY_ORBIT.from;
    const place = () => {
      const wide = (r: number) => r * size + FAR_ORBIT * (1 - size);
      ball.at = [centre[0] + Math.cos(rad(angle)) * wide(SKY_ORBIT.x), centre[1] + Math.sin(rad(angle)) * wide(SKY_ORBIT.y), centre[2]];
      ball.scale = size + FAR_SCALE * (1 - size);
      angle -= way * SKY_ORBIT.speed;
      ball.turn[0] += way * 0x300;
    };
    return {
      move(step) {
        centre = centre.map((v, i) => v + step[i]!) as Vec;
        place();
      },
      grow(by) {
        size += by;
        place();
      },
    };
  }

  /** ball_flyby_phase.c: the sent ball flies off into the sky, and is gone in a sparkle. */
  private *flyby(): Run {
    this.camera = new Camera(SKY_FOV).around(SKY_LOW);
    this.fade('white', 'in', 3);
    yield* this.wait(12);
    this.cues.se('SEQ_SE_DP_KOUKAN06');
    const orbit = this.orbit(1, NEAR, 1);
    const step = FAR.map((v, i) => (v - NEAR[i]!) / 60) as Vec;
    let seen = false;
    for (let n = 0; n < 60; n++) {
      orbit.move(step);
      const inside = this.inView();
      if (seen && !inside && !this.swapped) this.swap(new Camera(SKY_FOV).around(SKY_LOW).turn(SKY_HIGH));
      seen ||= inside;
      yield;
    }
    for (let n = 0; n < FAR_TICKS; n++) {
      orbit.grow(-1 / FAR_TICKS);
      yield;
    }
    this.ball = null;
    yield* this.wait(9);
    this.cues.se('SEQ_SE_DP_KOUKAN07');
    const gone = this.light(SPARKLE, H / 2);
    yield* this.until(() => gone.done);
    const white = this.fade('white', 'out', 16);
    yield* this.until(() => white.done);
  }

  /** wormhole_phase.c: the sent Pokémon rises on the right past the received one, coming down on the left (60 VBlanks). */
  private *wormhole(): Run {
    const v = this.view_;
    const at = (k: number) => (v.pass = { sent: Math.floor(424 - 336 * k), received: Math.floor(-40 + 128 * k) });
    at(0);
    const lit = this.fade('white', 'in', 8);
    yield* this.until(() => lit.done);
    for (let n = 1; n <= 30; n++) {
      at(n / 30);
      yield;
    }
    this.cues.se('SEQ_SE_DP_KOUKAN03');
    const white = this.fade('white', 'out', 16);
    yield* this.until(() => white.done);
  }

  /** receive_ball_phase.c: a sparkle, and the other ball comes down out of the sky. */
  private *arrive(): Run {
    this.view_.rise = 1;
    this.camera = new Camera(SKY_FOV).around(SKY_LOW).turn(SKY_HIGH);
    const lit = this.fade('white', 'in', 8);
    yield* this.until(() => lit.done);
    const seen = this.light(SPARKLE, H / 2);
    yield* this.until(() => seen.done);
    this.cues.se('SEQ_SE_DP_KOUKAN05');
    const orbit = this.orbit(-1, FAR, 0);
    for (let n = 0; n < FAR_TICKS; n++) {
      orbit.grow(1 / FAR_TICKS);
      yield;
    }
    const step = NEAR_ARRIVED.map((v, i) => (v - FAR[i]!) / 70) as Vec;
    for (let n = 0; n < 70; n++) {
      if (!this.swapped && !this.inView()) this.swap(new Camera(SKY_FOV).around(SKY_LOW));
      orbit.move(step);
      yield;
    }
    this.ball = null;
    yield* this.wait(9);
    const white = this.fade('white', 'out', 16);
    yield* this.until(() => white.done);
  }

  /** pokemon_reveal_phase.c: the ball rides the light down to the DS and goes into it, and the view goes after it. */
  private *reveal(): Run {
    const v = this.view_;
    const ds = (v.ds = { map: 'receive', scale: 1, centre: 56, y: -384, lit: [], ringsY: 67, beams: [] } as NonNullable<TradeView['ds']>);
    this.camera = new Camera(FOV, true);
    const ball: Ball = (this.ball = { at: [0, 140, 0], turn: [0, 0, 0], scale: 2, alpha: 31 });
    this.start(
      (function* () {
        for (;;) {
          ball.turn[1] += 0x1000;
          yield;
        }
      })(),
    );
    const lit = this.fade('white', 'in', 8);
    yield* this.until(() => lit.done);
    for (let n = 1; n <= 29; n++) {
      if (n <= 16) ball.at[1] -= 90 / 16;
      // From the tenth tick, 40 VBlanks.
      if (n > 9) ds.y = -384 + Math.floor((384 * (n - 9)) / 20);
      yield;
    }
    const stop = { stop: false };
    const signal = this.start(this.signal(-1, stop));
    yield* this.wait(32);
    for (let n = 1; n <= 40; n++) {
      ball.alpha = Math.floor((31 * (40 - n)) / 40);
      yield;
    }
    stop.stop = true;
    yield* this.until(() => signal.done);
    const zoomed = this.start(this.zoom(1024 / 4096), 2);
    yield* this.wait(14);
    const dark = this.fade('black', 'out', 8);
    yield* this.until(() => dark.done && zoomed.done);
  }

  /** receive_phase.c: the ball drops on the disc, springs back and opens on the received Pokémon. */
  private *receive(): Run {
    const v = this.view_;
    this.camera = new Camera(FOV);
    const lit = this.fade('black', 'in', 16);
    yield* this.until(() => lit.done);
    v.disc = true;
    // BallOpenState_Task.
    const ball: Ball = (this.ball = { at: [0, 19, 120], turn: [0, 0xf000, 0], scale: 1, alpha: 0 });
    const spin = new Ease(4096);
    this.start(
      (function* () {
        for (;;) {
          ball.turn[1] += spin.tick();
          yield;
        }
      })(),
    );
    for (let n = 1; n <= 20; n++) {
      ball.alpha = Math.floor((31 * n) / 20);
      yield;
    }
    spin.to(384, 30);
    yield* this.wait(13);
    let speed = 0;
    for (; ball.at[1] >= -11; speed -= 1920 / 4096) {
      ball.at[1] += speed;
      yield;
    }
    this.cues.se('SEQ_SE_DP_KON');
    this.whiten(0, 16, 8);
    for (speed = -speed; ball.at[1] < 19; yield) ball.at[1] = Math.min(19, ball.at[1] + speed);
    this.ball = null;
    this.light(OPENING, 90);
    yield* this.wait(11);
    v.mon = 'received';
    const shown = this.whiten(16, 0, 12);
    yield* this.until(() => shown.done);
    this.cues.cry('received');
    yield* this.wait(32 + 10);
    this.cues.message(2);
    this.cues.fanfare();
    yield* this.wait(60);
    yield* this.until(() => !this.cues.fanfarePlaying());
    this.cues.message(3);
    yield* this.wait(61);
    this.cues.message(null);
    yield* this.wait(11);
    const dark = this.fade('black', 'out', 16);
    yield* this.until(() => dark.done);
  }
}
