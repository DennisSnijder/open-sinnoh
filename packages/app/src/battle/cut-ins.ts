/**
 * Draws the encounter cut-ins (packages/battle cut-in.ts chooses and times them; decomp encounter_effect_core.c) over the
 * whole view: `CutIns` cuts up the field's finished picture and puts the balls and pictures over it, `cutInView` moves the
 * field's camera while it is drawn. A place on the DS screen is the same share of the view, so nothing is letterboxed;
 * pictures keep their shape, at one whole scale. Black and white parts cover the view to its edges.
 *
 * Reduce flashing caps the white and ends in black instead (render/flash.ts). With "reduce motion" nothing moves: the
 * field fades to black, and the Leaders and the League stand in their places.
 */
import { reducedMotion as motion } from '@opensinnoh/render/motion';
import { CUT_IN_FLASH, CUT_INS, cutInKind, linear, quadratic } from '@opensinnoh/battle/cut-in';
import type { AnimParticle, BattleView, EncounterCutIn, FieldView, LoadedFont, Registries, Ui2dSheet } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { ParticleCamera, ParticleManager, SplRandom } from '@opensinnoh/battle/particles';
import { capFlash, reduceFlashing } from '@opensinnoh/render/flash';
import { drawText, menuFont } from '@opensinnoh/text';
import { tint } from '../tint.ts';
import { mosaicImage, ParticleTextures } from './anim/draw.ts';

type Img = CanvasImageSource & { width: number; height: number };
type Transition = NonNullable<BattleView['transition']>;

const reducedMotion = (): boolean => motion().matches;

const SCREEN = { width: 256, height: 192 } as const;

/** Black (rather than white) opening flashes: the foe's level is not the higher one, or a grunt. */
const flashesBlack = (cutIn: EncounterCutIn) => cutIn.endsWith('-lower') || cutIn === 'galactic-grunt';
/** The cut-ins that flash once and end in white. */
const endsWhite = (cutIn: EncounterCutIn) => cutIn === 'mythical' || cutIn === 'legendary';

/** The Elite Four's particles (decomp EncounterEffect_EliteFourChampion: members 107 and 108, their first emitters). */
const BURST = { system: 'cut_in_particles/107', emitters: 3 } as const;
const STRIPES = { system: 'cut_in_particles/108', emitters: 4 } as const;

/** The name of the player's picture among the sheets. */
const PLAYER = 'player';

/** The sheets a cut-in draws; `player`, the player's picture, is not among them (`CutInDeps.player`). */
export function cutInSheets(cutIn: EncounterCutIn): string[] {
  const [, name] = cutIn.split('-');
  if (cutIn.startsWith('leader-')) return ['vs', `${name}_banner`, `${name}_mugshot`].map((n) => `ui2d/cut_in/${n}`);
  if (cutIn.startsWith('league-')) {
    return [...['vs', `${name}_banner`, `${name}_mugshot`].map((n) => `ui2d/cut_in/${n}`), `ui2d/battle/${BURST.system}`, `ui2d/battle/${STRIPES.system}`];
  }
  if (cutIn === 'galactic-boss') return ['ui2d/cut_in/galactic'];
  if (cutIn === 'trainer-grass-lower' || cutIn === 'trainer-water-lower') return ['ui2d/cut_in/ball_large'];
  return cutIn.startsWith('trainer-') || cutIn === 'double' || cutIn === 'galactic-grunt' ? ['ui2d/cut_in/ball'] : [];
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

/** sLegendaryEncounterCameraParams: pitch, yaw and half the field of view (65536 a turn), and the ticks before it but one. */
const CUTS: readonly [number, number, number, number][] = [
  [0xd602, 0, 0x5c1, 4],
  [0xcf02, 0xff00, 0x601, 4],
  [0xe602, 0x1000, 0x691, 4],
  [0xd602, 0x0a00, 0x711, 3],
  [0xe102, 0xf000, 0x780, 3],
  [0xc602, 0, 0x751, 3],
  [0xe002, 0xf000, 0x800, 3],
  [0xd602, 0, 0x802, 3],
  [0xd002, 0x1000, 0x800, 3],
  [0xd902, 0xf500, 0x751, 3],
  [0xd002, 0x0a00, 0x4c1, 2],
  [0xe002, 0xf000, 0x3c1, 2],
  [0xd002, 0xf000, 0x650, 1],
  [0xe002, 0xa000, 0x241, 1],
  [0xe1a2, 0x0500, 0x500, 1],
  [0xd602, 0, 0x241, 1],
];
/** Its distance: 0x29AEC1 (fx32). */
const CUTS_DISTANCE = 0x29aec1 / 4096;
/** Degrees of a DS angle, -180 to 180. */
const degrees = (a: number) => (((a + 0x8000) % 0x10000) - 0x8000) * (360 / 0x10000);

/** The cut's camera at a tick, or null before the first. */
function cutAt(tick: number): (typeof CUTS)[number] | null {
  let at: number = CUT_INS.mythical.cuts;
  let cut: (typeof CUTS)[number] | null = null;
  for (const c of CUTS) {
    at += c[3] + 1;
    if (tick < at) break;
    cut = c;
  }
  return cut;
}

/** The field as the cut-in's camera sees it, for the field's renderer. */
export function cutInView(view: FieldView, transition: BattleView['transition'] | undefined, registries: Registries): FieldView {
  if (!transition) return view;
  // The DS turns the layers over its 3D field off here, before the flash and the white (EncounterEffect_Mythical, _Legendary).
  if (endsWhite(transition.cutIn)) view = { ...view, weatherLayerOff: true };
  if (view.distortion || reducedMotion()) return view;
  const zone = registries.zones.get(view.zone);
  const camera = zone && registries.cameras.get(zone.camera);
  if (!camera) throw new Error(`cut-in: no camera for ${view.zone}`);
  const { cutIn, tick } = transition;
  if (cutIn === 'mythical') {
    // Jumps this quick flash too.
    const cut = reduceFlashing() ? null : cutAt(tick);
    if (!cut) return view;
    const [pitch, yaw, half] = cut;
    return { ...view, viewCamera: { camera: { ...camera, id: 'cut-in:mythical' as Id, distance: CUTS_DISTANCE, angle: [degrees(pitch), degrees(yaw), 0], fovY: 2 * degrees(half) }, target: view.camera.cur } };
  }
  if (cutIn === 'legendary') {
    const wider = 2 * degrees(linear(tick - CUT_INS.legendary.widen - 1, 0, 0x100, 40));
    const distance = Math.max(NEAREST * camera.distance, camera.distance + quadratic(tick - CUT_INS.legendary.rush - 1, 0, -2350, 0.5, 8));
    return { ...view, viewCamera: { camera: { ...camera, id: 'cut-in:legendary' as Id, distance, fovY: camera.fovY + wider }, target: view.camera.cur } };
  }
  const by = cameraDistance(cutIn, tick);
  return by ? { ...view, cameraDistance: Math.max(by, (NEAREST - 1) * camera.distance) } : view;
}

/** The block columns' order (Unk_ov5_021F9988). */
const BLOCKS = { order: [0, 2, 5, 7, 1, 6, 3, 4], rows: 6 } as const;

/** What a cut-in draws with. */
interface CutInArt {
  sheet(name: string, dark?: boolean): { sheet: Ui2dSheet; img: Img } | null;
  /** The particles of a system `frame` ticks after its emitters were made. */
  particles(of: { system: string; emitters: number }, frame: number): AnimParticle[];
  readonly textures: ParticleTextures;
  /**
   * The field with its last pictures still in it (FieldMotionBlur): each tick shows `now`/16 of the field over `old`/16 of
   * the picture before. Together over 16: brighter each tick.
   */
  trail(field: HTMLCanvasElement, tick: number, now: number, old: number): HTMLCanvasElement;
  /** The message font in the names' colours. */
  font(): LoadedFont;
}

/** One cut-in frame: the canvas, and where the DS's places are on it. */
class Frame {
  readonly W: number;
  readonly H: number;
  /** Device px per DS px of the pictures: whole, by the view's area; at least `across` DS px fit its width. */
  readonly k: number;

  constructor(
    readonly ctx: CanvasRenderingContext2D,
    readonly field: HTMLCanvasElement,
    readonly t: Transition,
    readonly art: CutInArt,
    across: number,
  ) {
    this.W = ctx.canvas.width;
    this.H = ctx.canvas.height;
    this.k = Math.max(1, Math.min(Math.round(Math.sqrt((this.W * this.H) / (SCREEN.width * SCREEN.height))), Math.floor(this.W / across)));
  }

  /** A portrait view: what stands side by side on the DS is set one above the other. */
  get narrow(): boolean {
    return this.W < this.H;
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
    if (k < 0) return;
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

  trail(now: number, old: number): void {
    this.ctx.drawImage(this.art.trail(this.field, this.t.tick, reduceFlashing() ? 16 - old : now, old), 0, 0, this.W, this.H);
  }

  /** Black in `n` sectors about the centre, from their middles (the first straight up) out until they meet. */
  sectors(n: number, share: number): void {
    if (share <= 0) return;
    const { ctx, W, H } = this;
    ctx.fillStyle = '#000';
    if (share >= 1) return this.fill('#000');
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const middle = ((i / n) * 2 - 0.5) * Math.PI;
      ctx.moveTo(W / 2, H / 2);
      ctx.arc(W / 2, H / 2, W + H, middle - (share * Math.PI) / n, middle + (share * Math.PI) / n);
      ctx.closePath();
    }
    ctx.fill();
  }

  /** White over everything while the pictures get their colours. */
  white(alpha: number): void {
    this.fill('#fff', capFlash(alpha));
  }

  /** The end in white (StartScreenFade COLOR_WHITE); black with reduced flashing. */
  out(alpha: number): void {
    this.fill(reduceFlashing() ? '#000' : '#fff', alpha);
  }

  /** The VS (ov5_021E51B4) at its frame `k`: three outlines land on it one after the other (they flicker), then it is filled. */
  vs(k: number, x: number, y: number): void {
    if (k < 0) return;
    const still = reducedMotion();
    if (!still && !reduceFlashing()) for (let i = 0; i < 3 && k >= 3 * i; i++) this.put('vs', 1, x, y, { scale: linear(k - 3 * i, 2, 1, 6) });
    if (still || k >= 9) this.put('vs', 0, x, y);
  }

  /** The trainer's name, its top left at canvas (x, y). */
  name(x: number, y: number): void {
    drawText(this.ctx, this.art.font(), this.t.foe!, Math.round(x), Math.round(y), this.k);
  }

  /** A sheet's cell with its origin at canvas (x, y). `dark`: a shadow, 14/16 black (EncounterEffect_BlendTrainerSpritePltt). */
  put(name: string, cell: number, x: number, y: number, o: { scale?: number; turn?: number; alpha?: number; dark?: boolean; mosaic?: number } = {}): void {
    const s = this.art.sheet(name, o.dark);
    if (!s) return;
    const c = s.sheet.cells[cell]!;
    const { ctx } = this;
    const k = this.k * (o.scale ?? 1);
    ctx.save();
    ctx.globalAlpha = o.alpha ?? 1;
    ctx.translate(Math.round(x), Math.round(y));
    if (o.turn) ctx.rotate(o.turn * 2 * Math.PI);
    if (o.mosaic) {
      const blocks = document.createElement('canvas');
      blocks.width = c.w;
      blocks.height = c.h;
      const g = blocks.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(s.img, c.x, c.y, c.w, c.h, 0, 0, c.w, c.h);
      mosaicImage(g, c.w, c.h, o.mosaic + 1);
      ctx.drawImage(blocks, -c.ox * k, -c.oy * k, c.w * k, c.h * k);
    } else ctx.drawImage(s.img, c.x, c.y, c.w, c.h, -c.ox * k, -c.oy * k, c.w * k, c.h * k);
    ctx.restore();
  }
}

/** The screen slice (GRASS_*): the bands' offset in DS px at frame `f` (1–13). */
function slice(f: number, higher: boolean): number {
  const rest = higher ? -3 : -2;
  return Math.floor(f <= 7 ? quadratic(f, 0, rest, -12, 7) : quadratic(f - 7, rest, SCREEN.width, 30, 6));
}

/** Unk_ov5_021F9E94: a ball's DS x and its speed at the start (it ends at 128), its y from, to and speed, and its turns. */
const GRUNT_BALLS = [
  [260, -30, 0, 100, 20, 2],
  [-16, 30, 160, 100, -20, 1],
  [0, 30, -16, 100, 20, -3],
  [140, -10, 160, 100, -20, -2],
  [260, -30, 80, 100, 1, -3],
  [0, 30, 160, 100, -20, 1],
] as const;

type Faceless = Exclude<EncounterCutIn, `leader-${string}` | `league-${string}`>;

const DRAW: Record<Faceless, (f: Frame, tick: number) => void> = {
  'grass-lower': (f, t) => wildGrass(f, t, false),
  'grass-higher': (f, t) => wildGrass(f, t, true),
  'water-lower': (f, t) => wildWater(f, t, 2, 12),
  'water-higher': (f, t) => wildWater(f, t, 3, 15),
  'cave-lower': wildCave,
  'cave-higher': wildCave,
  double: (f, t) => {
    const at = CUT_INS.double;
    const k = t - at.art - 1;
    if (k >= 0 && t <= at.wedges) {
      const share = quadratic(k, 0, 1, 0, 4);
      const [dx, dy] = [share * (f.W / 2 + 32 * f.k), share * (f.H / 2 + 32 * f.k)];
      for (const [x, y] of [[0, -dy], [0, dy], [-dx, 0], [dx, 0]] as const) f.put('ball', 0, f.W / 2 + x, f.H / 2 + y);
    }
    f.sectors(4, linear(t - at.wedges - 1, 0, 1, 8));
  },
  'galactic-grunt': (f, t) => {
    const at = CUT_INS['galactic-grunt'];
    GRUNT_BALLS.forEach(([x, vx, y, y1, vy, turns], i) => {
      const k = t - at.balls[i]! - 1;
      if (k >= 0 && k < 8) f.put('ball', 0, f.x(quadratic(k, x, 128, vx, 8)), f.y(quadratic(k, y, y1, vy, 8)), { scale: quadratic(k, 2, 0.01, -0.4, 8), turn: linear(k, 0, turns, 8) });
    });
    f.sectors(4, linear(t - at.wedges - 1, 0, 1, 12));
  },
  'galactic-boss': (f, t) => {
    const at = CUT_INS['galactic-boss'];
    const k = t - at.rays - 1;
    if (t > at.art) f.put('galactic', 0, f.W / 2, f.H / 2, { alpha: linear(t - at.art - 1, 0, 1, 15), mosaic: Math.floor(linear(k, 0, 14, 16)) });
    f.sectors(8, linear(k, 0, 1, 16));
  },
  mythical: (f, t) => {
    if (t > CUT_INS.mythical.cuts) f.trail(3, 15);
    f.out(linear(t - CUT_INS.mythical.fade - 1, 0, 1, 10));
  },
  legendary: (f, t) => {
    if (t > CUT_INS.legendary.widen) f.trail(5, 13);
    f.out(linear(t - CUT_INS.legendary.fade - 1, 0, 1, 60));
  },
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

/** The Leaders' banner on its 256 × 256 picture: its rows, and the teeth of the edge it opens with (ov5_021DED20). */
const BANNER = { top: 42, bottom: 102, tooth: 16 } as const;

/** EncounterEffect_GymLeader. */
function leader(f: Frame, t: number, name: string): void {
  const at = CUT_INS.leader;
  const { ctx, W, H, k } = f;
  if (t <= at.banner) return;
  const still = reducedMotion();
  const coloured = t >= at.colour + 4;
  if (coloured) f.fill('#000', 14 / 16);
  // The banner as high up as on the DS; its rows by the DS's.
  const top = Math.round((72 / SCREEN.height) * H - 30 * k);
  const y = (row: number) => top + (row - BANNER.top) * k;
  const banner = f.art.sheet(`${name}_banner`);
  if (banner) {
    const { top: from, bottom, tooth } = BANNER;
    const edge = still ? -tooth * k : linear(t - at.banner - 1, W, -tooth * k, 6);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(W, y(from));
    for (let row = from; row < bottom; row += tooth / 2) ctx.lineTo(edge + ((row - from) % tooth ? 0 : tooth * k), y(row));
    ctx.lineTo(edge + tooth * k, y(bottom));
    ctx.lineTo(W, y(bottom));
    ctx.clip();
    const scroll = still ? 0 : ((30 * (t - at.banner)) % 256) * k;
    for (let x = -scroll; x < W; x += 256 * k) ctx.drawImage(banner.img, 0, from, 256, bottom - from, x, y(from), 256 * k, (bottom - from) * k);
    ctx.restore();
  }
  // In portrait the name goes under the VS; on the DS it stands between the VS and the Leader.
  const vsAt = f.narrow ? { x: 52 * k, y: y(62) } : { x: f.x(72), y: y(74) };
  f.vs(t - at.vs, vsAt.x, vsAt.y);
  if (t > at.mugshot) f.put(`${name}_mugshot`, 0, W - (SCREEN.width - (still ? 214 : quadratic(t - at.mugshot - 1, 272, 214, -64, 4))) * k, y(66), { dark: !coloured });
  if (coloured) f.name(f.narrow ? 32 * k : W - (SCREEN.width - 122) * k, y(f.narrow ? 84 : 80));
  f.white(t <= at.colour + 4 ? linear(t - at.colour - 1, 0, 1, 3) : linear(t - at.colour - 6, 1, 0, 3));
  f.out(linear(t - at.fade - 1, 0, 1, 15));
}

/** EncounterEffect_EliteFourChampion. */
function league(f: Frame, t: number, name: string): void {
  const at = name === 'cynthia' ? CUT_INS['league-cynthia'] : CUT_INS.league;
  const { W, H, k } = f;
  if (t <= at.faces) return;
  const still = reducedMotion();
  const coloured = t >= at.colour + 4;
  // The light behind the two, the running banners and the burst at the VS flicker: they rest with reduce flashing.
  const lively = !still && !reduceFlashing();
  if (coloured && lively) {
    // Light rushing by behind the two, over the whole view.
    const cover = Math.max(W / SCREEN.width, H / SCREEN.height);
    f.art.textures.draw(f.ctx, f.art.particles(STRIPES, t - at.colour - 5), { x: (W - SCREEN.width * cover) / 2, y: (H - SCREEN.height * cover) / 2 }, cover);
  }
  // The player at the left edge, the foe at the right one; in portrait the foe above and the player below the VS.
  const slide = t - at.faces - 1;
  const [px, fx] = still ? [56, 200] : [quadratic(slide, -128, 56, 80, 6), quadratic(slide, 384, 200, -80, 6)];
  const player = { x: px * k, y: f.narrow ? H / 2 + 42 * k : H / 2 - 4 * k };
  const foe = { x: W - (SCREEN.width - fx) * k, y: f.narrow ? H / 2 - 42 * k : H / 2 - 4 * k };
  if (!still) {
    // They tremble (two ticks each way, wider and wider), then fly apart.
    const n = Math.min(t, at.apart) - at.tremble;
    const shake = n > 0 ? quadratic(n - 1, 0, -2, 0, at.apart - at.tremble - 1) * ((n >> 1) % 2 ? -1 : 1) : 0;
    const apart = quadratic(t - at.apart - 1, 0, 192, 24, 16);
    const by = (shake - apart) * k;
    // On the DS each leaves by its own upper or lower corner; one above the other, by the corner on its side of the VS.
    const up = f.narrow ? -by : by;
    player.x += by;
    player.y += up;
    foe.x -= by;
    foe.y -= up;
  }
  const run = coloured && lively ? t - at.colour - 4 : 0;
  f.put(`${name}_banner`, run % 12, player.x + 16 * k, player.y + 4 * k);
  f.put(`${name}_banner`, 12 + (run % 11), foe.x - 16 * k, foe.y + 4 * k);
  f.put(PLAYER, 0, player.x, player.y, { dark: !coloured });
  f.put(`${name}_mugshot`, 0, foe.x, foe.y, { dark: !coloured });
  if (t >= at.burst && t <= at.apart) f.name(foe.x - 32 * k, foe.y + (f.narrow ? 6 : 12) * k);
  f.vs(t - at.vs, W / 2, H / 2);
  if (t > at.burst && t < at.colour && lively) f.art.textures.draw(f.ctx, f.art.particles(BURST, t - at.burst - 1), { x: W / 2 - (SCREEN.width / 2) * k, y: H / 2 - (SCREEN.height / 2) * k }, k);
  f.white(t <= at.colour + 4 ? linear(t - at.colour - 1, 0, 1, 3) : linear(t - at.colour - 6, 1, 0, 6));
  f.out(linear(t - at.apart - 1, 0, 1, 8));
}

export interface CutInDeps {
  registries(): Registries;
  sheet(id: Id): { sheet: Ui2dSheet; img: Img } | null;
  ns(path: string): Id;
  font(): LoadedFont;
  /** The sheet of the player's picture, which faces the League. */
  player(): Id;
}

export class CutIns implements CutInArt {
  readonly textures: ParticleTextures;
  private readonly shadows = new WeakMap<Img, HTMLCanvasElement>();
  private past: { canvas: HTMLCanvasElement; tick: number } | null = null;
  private running: { system: string; manager: ParticleManager; frame: number; drawn: AnimParticle[] } | null = null;

  constructor(private readonly deps: CutInDeps) {
    this.textures = new ParticleTextures((id) => deps.sheet(id));
  }

  /** Releases cached cut-in particle canvases and the full-screen trail canvas once the battle ends. */
  clear(): void {
    this.textures.clear();
    if (this.past) {
      this.past.canvas.width = this.past.canvas.height = 0;
      this.past = null;
    }
    this.running = null;
  }

  /** The cut-in's pictures are in. */
  ready(t: Transition): boolean {
    return cutInSheets(t.cutIn).every((name) => this.deps.sheet(this.deps.ns(name))) && (!t.cutIn.startsWith('league-') || !!this.sheet(PLAYER));
  }

  sheet(name: string, dark = false): { sheet: Ui2dSheet; img: Img } | null {
    const s = this.deps.sheet(name === PLAYER ? this.deps.player() : this.deps.ns(`ui2d/cut_in/${name}`));
    if (!s || !dark) return s;
    let img = this.shadows.get(s.img);
    if (!img) {
      img = document.createElement('canvas');
      img.width = s.img.width;
      img.height = s.img.height;
      const g = img.getContext('2d')!;
      g.drawImage(s.img, 0, 0);
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = `rgb(0 0 0 / ${14 / 16})`;
      g.fillRect(0, 0, img.width, img.height);
      this.shadows.set(s.img, img);
    }
    return { sheet: s.sheet, img };
  }

  /** The simulation runs a step a tick, from its start again when the ticks go back: the same picture at the same tick. */
  particles({ system, emitters }: { system: string; emitters: number }, frame: number): AnimParticle[] {
    if (frame < 0) return [];
    if (this.running?.system !== system || this.running.frame > frame) {
      const id = this.deps.ns(system);
      const record = this.deps.registries().particleSystems.get(id);
      if (!record) throw new Error(`cut-in: no particle system ${id}`);
      const manager = new ParticleManager(record, new ParticleCamera(), new SplRandom(1));
      for (let i = 0; i < emitters; i++) manager.createEmitter(i, () => {});
      this.running = { system, manager, frame: -1, drawn: [] };
    }
    const r = this.running;
    for (; r.frame < frame; r.frame++) {
      r.drawn = [];
      r.manager.draw(r.drawn);
      r.manager.update();
    }
    return r.drawn;
  }

  trail(field: HTMLCanvasElement, tick: number, now: number, old: number): HTMLCanvasElement {
    let past = this.past;
    if (!past || past.tick > tick || past.canvas.width !== field.width || past.canvas.height !== field.height) {
      const canvas = document.createElement('canvas');
      canvas.width = field.width;
      canvas.height = field.height;
      canvas.getContext('2d')!.drawImage(field, 0, 0);
      past = this.past = { canvas, tick };
    }
    if (past.tick < tick) {
      const g = past.canvas.getContext('2d')!;
      g.globalCompositeOperation = 'copy';
      g.globalAlpha = old / 16;
      g.drawImage(past.canvas, 0, 0);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = now / 16;
      g.drawImage(field, 0, 0);
      past.tick = tick;
    }
    return past.canvas;
  }

  font(): LoadedFont {
    const { fg, shadow } = this.deps.registries().ui2d.get(this.deps.ns('ui2d/cut_in/name'))!.textColors![0]!;
    return tint(menuFont(this.deps.font()), [fg, shadow]);
  }

  /** Draws the cut-in at its tick over the (cleared) canvas; `field` is the field's canvas, just rendered. */
  draw(ctx: CanvasRenderingContext2D, field: HTMLCanvasElement, t: Transition): void {
    const { cutIn, tick } = t;
    const faces = cutIn.startsWith('leader-') || cutIn.startsWith('league-');
    const f = new Frame(ctx, field, t, this, faces ? 192 : 1);
    if (faces) {
      f.white(CUT_IN_FLASH.one[tick] ?? 0);
      const name = cutIn.slice(cutIn.indexOf('-') + 1);
      if (cutIn.startsWith('leader-')) leader(f, tick, name);
      else league(f, tick, name);
      return;
    }
    const last = CUT_INS[cutInKind(cutIn)].ticks - 1;
    if (tick >= last) return endsWhite(cutIn) ? f.out(1) : f.fill('#000');
    const flash = endsWhite(cutIn) ? CUT_IN_FLASH.one : CUT_IN_FLASH.two;
    if (reducedMotion()) return f.fill('#000', linear(tick - flash.length, 0, 1, last - flash.length));
    DRAW[cutIn as Faceless](f, tick);
    if (flashesBlack(cutIn)) f.fill('#000', flash[tick] ?? 0);
    else f.white((reduceFlashing() ? CUT_IN_FLASH.one : flash)[tick] ?? 0); // reduced: once
  }
}

/** The cut-in's last tick, all black (or white): the game waits here for the battle's pictures. */
export const cutInEnded = (t: Transition): boolean => t.tick >= CUT_INS[cutInKind(t.cutIn)].ticks - 1;

/** The cut-in has come to its own pictures. */
export function cutInDrawsArt(t: Transition): boolean {
  const at = CUT_INS[cutInKind(t.cutIn)];
  return 'art' in at && t.tick >= at.art;
}
