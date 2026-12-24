/**
 * Draws the encounter cut-ins (packages/battle cut-in.ts chooses and times them; decomp encounter_effect_core.c) over the
 * whole view: `CutIns` cuts up the field's finished picture and puts the balls and pictures over it, `cutInView` moves the
 * field's camera while it is drawn. A place on the DS screen is the same share of the view, so nothing is letterboxed;
 * pictures keep their shape, at one whole scale. Black and white parts cover the view to its edges.
 *
 * Reduce flashing caps the white (render/flash.ts); "reduce motion" keeps the camera and the waves still and the balls
 * from spinning.
 */
import { CUT_IN_FLASH, CUT_INS, cutInKind, linear, quadratic } from '@opensinnoh/battle/cut-in';
import type { BattleView, EncounterCutIn, FieldView, Registries, Ui2dSheet } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { capFlash } from '@opensinnoh/render/flash';

type Img = CanvasImageSource & { width: number; height: number };
type Transition = NonNullable<BattleView['transition']>;

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const SCREEN = { width: 256, height: 192 } as const;

/** Black (rather than white) opening flashes: the foe's level is not the higher one. */
const flashesBlack = (cutIn: EncounterCutIn) => cutIn.endsWith('-lower');

/** The sheets a cut-in draws. */
export function cutInSheets(cutIn: EncounterCutIn): string[] {
  if (!cutIn.startsWith('trainer-')) return [];
  return [`ui2d/cut_in/${cutIn === 'trainer-grass-lower' || cutIn === 'trainer-water-lower' ? 'ball_large' : 'ball'}`];
}

/** The camera's way toward its target, world units added to its distance (Camera_SetDistance). */
function cameraDistance(cutIn: EncounterCutIn, tick: number): number {
  switch (cutIn) {
    case 'grass-lower':
    case 'grass-higher': {
      const k = tick - CUT_INS.grass.slice;
      if (k <= 6) return quadratic(k, 0, 50, 30, 6);
      return cutIn === 'grass-lower' ? quadratic(k - 6, 50, 20, -100, 6) : quadratic(k - 6, 50, 0, -255, 6);
    }
    case 'cave-lower':
      return quadratic(tick - CUT_INS.cave.circle - 1, 0, -400, -2, 12);
    case 'cave-higher':
      return quadratic(tick - CUT_INS.cave.circle - 1, 0, -800, -5, 12);
    case 'trainer-grass-lower':
      return quadratic(tick - CUT_INS[cutIn].slice - 1, 0, -500, -10, 6);
    case 'trainer-grass-higher':
      return quadratic(tick - CUT_INS[cutIn].split - 1, 0, -500, -10, 8);
    case 'trainer-water-lower':
      return quadratic(tick - CUT_INS[cutIn].close - 1, 0, -500, -10, 8);
    case 'trainer-water-higher':
      return quadratic(tick - CUT_INS[cutIn].art - 7, 0, -500, -10, 16);
    case 'trainer-cave-lower':
      return quadratic(tick - CUT_INS[cutIn].circle - 1, 0, -1000, 10, 8);
    case 'trainer-cave-higher':
      return quadratic(tick - CUT_INS[cutIn].blocks - 1, 0, -1000, 10, 64);
    default:
      return 0;
  }
}

/** The nearest the camera comes, of its own distance (the DS's goes through the ground, behind the black). */
const NEAREST = 0.15;

/** The field as the cut-in's camera sees it, for the field's renderer. */
export function cutInView(view: FieldView, transition: BattleView['transition'] | undefined, registries: Registries): FieldView {
  if (!transition || view.distortion || reducedMotion.matches) return view;
  const zone = registries.zones.get(view.zone);
  const camera = zone && registries.cameras.get(zone.camera);
  if (!camera) throw new Error(`cut-in: no camera for ${view.zone}`);
  const by = cameraDistance(transition.cutIn, transition.tick);
  return by ? { ...view, cameraDistance: Math.max(by, (NEAREST - 1) * camera.distance) } : view;
}

/** The block columns' order (Unk_ov5_021F9988). */
const BLOCKS = { order: [0, 2, 5, 7, 1, 6, 3, 4], rows: 6 } as const;

/** One cut-in frame: the canvas, and where the DS's places are on it. */
class Frame {
  readonly W: number;
  readonly H: number;
  /** Device px per DS px of the pictures: whole, by the view's area. */
  readonly k: number;

  constructor(
    readonly ctx: CanvasRenderingContext2D,
    readonly field: HTMLCanvasElement,
    readonly sheet: (name: string) => { sheet: Ui2dSheet; img: Img } | null,
  ) {
    this.W = ctx.canvas.width;
    this.H = ctx.canvas.height;
    this.k = Math.max(1, Math.round(Math.sqrt((this.W * this.H) / (SCREEN.width * SCREEN.height))));
  }

  /** A DS column or row: a share of the view inside the screen, the pictures' px beyond its edges. */
  x(v: number): number {
    return v < 0 ? v * this.k : v > SCREEN.width ? this.W + (v - SCREEN.width) * this.k : (v / SCREEN.width) * this.W;
  }
  y(v: number): number {
    return v < 0 ? v * this.k : v > SCREEN.height ? this.H + (v - SCREEN.height) * this.k : (v / SCREEN.height) * this.H;
  }

  fill(color: string, alpha = 1): void {
    if (alpha <= 0) return;
    this.ctx.globalAlpha = alpha;
    this.ctx.fillStyle = color;
    this.ctx.fillRect(0, 0, this.W, this.H);
    this.ctx.globalAlpha = 1;
  }

  /** The field's rows from `y`, `h` of them (device px), moved by `dx`. The field's canvas may have fewer pixels than this one. */
  rows(y: number, h: number, dx: number): void {
    const ky = this.field.height / this.H;
    this.ctx.drawImage(this.field, 0, y * ky, this.field.width, h * ky, dx, y, this.W, h);
  }

  /** The field over black in `n` bands, each moved by `dx(band)` DS px. */
  bands(n: number, dx: (band: number) => number): void {
    this.fill('#000');
    for (let i = 0; i < n; i++) {
      const y = Math.round((i * this.H) / n);
      this.rows(y, Math.round(((i + 1) * this.H) / n) - y, (dx(i) * this.W) / SCREEN.width);
    }
  }

  /** ScreenScrollManager_ScrollX: the 192 rows in `waves` sine waves `size` px wide, 8 rows on a tick; `split`: every other pair of rows the other way. */
  waves(k: number, waves: number, size: number, split = false): void {
    if (k < 0 || reducedMotion.matches) return;
    this.bands(SCREEN.height, (i) => {
      const dx = -Math.floor(Math.sin((((i + 8 * k) % SCREEN.height) * waves * 2 * Math.PI) / SCREEN.height) * size);
      return split && (i >> 1) % 2 ? -dx : dx;
    });
  }

  /** Black but for a circle at DS (x, y) of `share` of the radius that covers the view. */
  circle(x: number, y: number, share: number): void {
    const { ctx, W, H } = this;
    const [cx, cy] = [(x / SCREEN.width) * W, (y / SCREEN.height) * H];
    const all = Math.max(...[0, W].flatMap((px) => [0, H].map((py) => Math.hypot(px - cx, py - cy))));
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    if (share > 0) ctx.arc(cx, cy, share * all, 0, 2 * Math.PI);
    ctx.fill('evenodd');
  }

  /** A sheet's cell with its origin at canvas (x, y). */
  put(name: string, cell: number, x: number, y: number, o: { scale?: number; turn?: number; alpha?: number } = {}): void {
    const s = this.sheet(name);
    if (!s) return;
    const c = s.sheet.cells[cell]!;
    const { ctx } = this;
    const k = this.k * (o.scale ?? 1);
    ctx.save();
    ctx.globalAlpha = o.alpha ?? 1;
    ctx.translate(Math.round(x), Math.round(y));
    if (o.turn && !reducedMotion.matches) ctx.rotate(o.turn * 2 * Math.PI);
    ctx.drawImage(s.img, c.x, c.y, c.w, c.h, -c.ox * k, -c.oy * k, c.w * k, c.h * k);
    ctx.restore();
  }
}

/** The screen slice (GRASS_*): the bands' offset in DS px at frame `f` (1–13). */
function slice(f: number, higher: boolean): number {
  const rest = higher ? -3 : -2;
  return Math.floor(f <= 7 ? quadratic(f, 0, rest, -12, 7) : quadratic(f - 7, rest, SCREEN.width, 30, 6));
}

const DRAW: Record<EncounterCutIn, (f: Frame, tick: number) => void> = {
  'grass-lower': (f, t) => wildGrass(f, t, false),
  'grass-higher': (f, t) => wildGrass(f, t, true),
  'water-lower': (f, t) => wildWater(f, t, 2, 12),
  'water-higher': (f, t) => wildWater(f, t, 3, 15),
  'cave-lower': wildCave,
  'cave-higher': wildCave,
  'trainer-grass-lower': (f, t) => {
    const at = CUT_INS['trainer-grass-lower'];
    const k = t - at.slice - 1;
    if (k < 0) {
      if (t <= at.art) return;
      const grow = { scale: quadratic(t - at.art - 1, 0.01, 1, 0, 10), turn: linear(t - at.art - 1, 0, 1, 10) };
      return f.put('ball_large', 0, f.W / 2, f.H / 2, grow);
    }
    // The top half goes left with the ball's, the bottom half right.
    const dx = quadratic(k, 0, SCREEN.width, 10, 6);
    f.bands(2, (i) => (i ? dx : -dx));
    const by = (dx / SCREEN.width) * (f.W / 2 + 64 * f.k);
    f.put('ball_large', 1, f.W / 2 - by, f.H / 2);
    f.put('ball_large', 2, f.W / 2 + by, f.H / 2);
  },
  'trainer-grass-higher': (f, t) => {
    const at = CUT_INS['trainer-grass-higher'];
    const k = t - at.split - 1;
    if (k < 0) {
      const s = t - at.art - 1;
      if (s < 0) return;
      const dx = linear(s, -1, 1, 8) * (f.W / 2 + 32 * f.k);
      f.put('ball', 0, f.W / 2 - dx, f.H / 3, { turn: linear(s, 0, 2, 8) });
      f.put('ball', 0, f.W / 2 + dx, (f.H * 2) / 3, { turn: -linear(s, 0, 2, 8) });
      return;
    }
    // The top half leaves to the top left corner, the bottom half to the bottom right one.
    const x = Math.round((quadratic(k, 0, 255, 1, 8) / 255) * f.W);
    const y = Math.round((quadratic(k, 0, 96, 1, 8) / SCREEN.height) * f.H);
    const { ctx, W, H } = f;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.rect(0, 0, W - x, H / 2 - y);
    ctx.rect(x, H / 2 + y, W - x, H / 2 - y);
    ctx.fill('evenodd');
  },
  'trainer-water-lower': (f, t) => {
    const at = CUT_INS['trainer-water-lower'];
    f.waves(t - at.shake, 2, 12);
    const k = t - at.close - 1;
    if (t <= at.art) return;
    const s = t - at.art - 1;
    if (k < 0) return f.put('ball_large', 0, f.W / 2, f.H / 2, { alpha: linear(s, 0, 1, 8), turn: linear(s, 0, 1, 8) });
    f.put('ball_large', 0, f.W / 2, f.H / 2, { scale: quadratic(k, 1, 0.01, 0.1, 8) });
    // A black box grows from the centre over the ball.
    const share = linear(k + 1, 0, 1, 8);
    f.ctx.fillStyle = '#000';
    f.ctx.fillRect((f.W / 2) * (1 - share), (f.H / 2) * (1 - share), f.W * share, f.H * share);
  },
  'trainer-water-higher': (f, t) => {
    const at = CUT_INS['trainer-water-higher'];
    f.waves(t - at.shake, 2, 12, true);
    // Left, right, then the middle: a ball going up with black under it.
    [0, 2, 1].forEach((column, i) => {
      const k = t - at.columns[i]!;
      if (k < 0) return;
      const [x0, x1] = [Math.round((column * f.W) / 3), Math.round(((column + 1) * f.W) / 3)];
      const top = Math.round(f.y(linear(k, 280, -32, 6)));
      f.ctx.fillStyle = '#000';
      f.ctx.fillRect(x0, top, x1 - x0, f.H - top);
      if (k <= 6) f.put('ball', 0, (x0 + x1) / 2, f.y(linear(k, 231, -32, 6)), { turn: linear(k, 0, i === 1 ? -1 : 1, 6) });
    });
  },
  'trainer-cave-lower': (f, t) => {
    const at = CUT_INS['trainer-cave-lower'];
    const s = t - at.art - 1;
    if (s < 0) return;
    if (t < at.circle) return f.put('ball', 0, f.W / 2, f.y(quadratic(s, -32, 224, 2, 12)), { scale: quadratic(s, 0.1, 2, 0, 12), turn: linear(s, 0, 1, 12) });
    // A circle around a point under the screen: the black comes down from the top.
    f.circle(128, 288, linear(t - at.circle, 512 / 315, 0, 8));
  },
  'trainer-cave-higher': (f, t) => {
    const at = CUT_INS['trainer-cave-higher'];
    [128, 208, 48].forEach((x, i) => {
      const k = t - at.balls[i]!;
      if (k >= 0 && k <= 5) f.put('ball', 0, f.x(x), f.y(linear(k, -32, 224, 5)), { turn: linear(k, 0, i === 1 ? -1 : 1, 5) });
    });
    // The DS's 8 × 6 blocks, one a tick from the bottom row up; a wider or taller view has more, all in the same time.
    const { rows, order } = BLOCKS;
    const size = Math.ceil(f.H / Math.max(rows, Math.round((rows * f.H * 4) / (f.W * 3))));
    const columns = Math.ceil(f.W / size);
    const across = Array.from({ length: columns }, (_, c) => c).sort((a, b) => order.indexOf(a % 8 as 0) - order.indexOf(b % 8 as 0) || a - b);
    const down = Math.ceil(f.H / size);
    const n = Math.round((linear(t - at.blocks, 0, 48, 48) / 48) * columns * down);
    f.ctx.fillStyle = '#000';
    for (let i = 0; i < n; i++) f.ctx.fillRect(across[i % columns]! * size, f.H - (Math.floor(i / columns) + 1) * size, size, size);
  },
};

function wildGrass(f: Frame, t: number, higher: boolean): void {
  const k = t - CUT_INS.grass.slice + 1;
  if (k <= 0) return;
  // The bands keep the DS's height (2 or 5 rows).
  const dx = slice(Math.min(k, 13), higher);
  f.bands(Math.ceil(SCREEN.height / (higher ? 2 : 5)), (i) => (i % 2 ? dx : -dx));
}

function wildWater(f: Frame, t: number, waves: number, size: number): void {
  const at = CUT_INS.water;
  f.waves(t - at.shake, waves, size);
  const share = linear(t - at.fade - 1, 0, 1, 8);
  if (t <= at.fade) return;
  f.ctx.fillStyle = '#000';
  for (let i = 0; i < 3; i++) f.ctx.fillRect(0, Math.round((i * f.H) / 3), f.W, Math.ceil((share * f.H) / 3));
}

function wildCave(f: Frame, t: number): void {
  const k = t - CUT_INS.cave.circle;
  if (k > 0) f.circle(128, 96, linear(k, 256 / 160, 0, 12));
}

export class CutIns {
  constructor(private readonly sheet: (id: Id) => { sheet: Ui2dSheet; img: Img } | null, private readonly ns: (path: string) => Id) {}

  /** The cut-in's pictures are in. */
  ready(t: Transition): boolean {
    return cutInSheets(t.cutIn).every((name) => this.sheet(this.ns(name)));
  }

  /** Draws the cut-in at its tick over the (cleared) canvas; `field` is the field's canvas, just rendered. */
  draw(ctx: CanvasRenderingContext2D, field: HTMLCanvasElement, t: Transition): void {
    const f = new Frame(ctx, field, (name) => this.sheet(this.ns(`ui2d/cut_in/${name}`)));
    if (cutInEnded(t)) return f.fill('#000');
    DRAW[t.cutIn](f, t.tick);
    const flash = CUT_IN_FLASH.two[t.tick] ?? 0;
    if (flashesBlack(t.cutIn)) f.fill('#000', flash);
    else f.fill('#fff', capFlash(flash));
  }
}

/** The cut-in's last tick, all black: the game waits here for the battle's pictures. */
export const cutInEnded = (t: Transition): boolean => t.tick >= CUT_INS[cutInKind(t.cutIn)].ticks - 1;

/** The cut-in has come to its own pictures. */
export function cutInDrawsArt(t: Transition): boolean {
  const at = CUT_INS[cutInKind(t.cutIn)];
  return 'art' in at && t.tick >= at.art;
}
