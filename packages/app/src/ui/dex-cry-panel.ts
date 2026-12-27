/**
 * The Pokédex cry page's machine (decomp applications/pokedex/crysub.c), the DS's touch screen from y 40 down: the ROM's
 * panel with the Poké Ball, the wheel that turns behind its holes as the cry plays, the switch, the dial, PLAY and
 * LOOP, on one canvas with a button over each. The page keeps it as the machine's state changes (dex-cry.ts), so a
 * finger never loses the ball it holds or the dial it turns.
 */
import { reducedMotion } from '@opensinnoh/render/motion';
import type { DexCryControl, DexCryView, Ui2dSheet } from '@opensinnoh/contracts';
import { S } from '../strings/index.ts';
import type { DrawContext } from './apps.ts';
import { at } from './board.ts';
import { el } from './core.ts';

export const PANEL = { width: 256, height: 152 } as const;
type Rect = readonly [number, number, number, number];
type Img = CanvasImageSource;

/** Places on the panel (crysub.c's, 40 up). */
const WHEEL = { x: 179, y: 75, middle: 67 };
const BALL = { x: 179, y: 83, r: 72, low: 91 };
const DIAL = { x: 51, y: 117, r: 32, notch: (Math.PI * 2) / 22, max: 8 };
const SWITCH = { x: 64, y: 27, label: 44 };
const PLAY = { x: 180, y: 91 };
const LOOP = { x: 230, y: 126 };
/** cry_dials' animations: off and on. */
const ANIMS = { mode: [4, 0], dial: 1, play: [3, 2], loop: [6, 5] } as const;
/** The game ticks PLAY stays down as it is pressed. */
const PRESS = 4;
/** Where the pad's cursor goes. */
const CURSOR: Record<DexCryControl, Rect> = {
  mode: [22, 10, 84, 52], reverb: [6, 78, 44, 16], filter: [68, 78, 40, 16],
  left: [120, 48, 40, 34], right: [198, 48, 40, 34], low: [128, 112, 70, 34], play: [156, 67, 48, 48], loop: [212, 108, 36, 36],
};

/** Where an animation is `t` DS frames after it began; it stays on its last frame. */
function frameAt(s: Ui2dSheet, anim: number, t: number): Ui2dSheet['cells'][number] {
  const { frames } = s.animations![anim]!;
  let i = 0;
  for (let left = t; i < frames.length - 1 && left >= frames[i]!.ticks; i++) left -= frames[i]!.ticks;
  return s.cells[frames[i]!.cell]!;
}

export class CryPanel {
  readonly el: HTMLElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly buttons: { mode: HTMLElement; loop: HTMLElement; dial: HTMLElement; cursor: HTMLElement };
  private art: { panel: Img; held: Img; wheel: Img; dials: Img; sheet: Ui2dSheet } | null = null;
  private readonly plain: boolean;
  private readonly still = reducedMotion().matches;
  /** Since when (ticks) each two-way control shows what it shows. */
  private readonly turned = new Map<string, { on: boolean; since: number }>();
  /** Where the finger on the ball is, and the last the game was told, at most once a tick. */
  private finger: string | null = null;
  private told: { id: string | null; tick: number } = { id: null, tick: -1 };

  constructor(
    private readonly d: DrawContext,
    private cry: DexCryView,
  ) {
    const canvas = document.createElement('canvas');
    const k = Math.max(1, Math.round(d.unit * (devicePixelRatio || 1)));
    canvas.width = PANEL.width * k;
    canvas.height = PANEL.height * k;
    canvas.className = 'dex-stage-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    this.g = canvas.getContext('2d')!;
    this.g.scale(k, k);
    this.g.imageSmoothingEnabled = false;
    const button = (id: () => string, label: string, rect: Rect, className = '') => {
      const b = at(el('button', `dex-cry-button ${className}`.trim()), ...rect);
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => d.tap(id()));
      return b;
    };
    const mode = button(() => 'cry:mode', S.aria.cryMode, CURSOR.mode);
    const loop = button(() => 'cry:loop', S.aria.cryLoop, CURSOR.loop, 'round');
    const play = button(() => 'cry:play', S.aria.playCry, CURSOR.play, 'round');
    const turn = (by: number) => `cry:dial:${Math.max(-DIAL.max, Math.min(DIAL.max, this.cry.dial + by))}`;
    const cursor = el('span', 'dex-cry-cursor');
    cursor.setAttribute('aria-hidden', 'true');
    this.buttons = { mode, loop, dial: this.dial(), cursor };
    for (const [b, id] of [[mode, 'cry:mode'], [loop, 'cry:loop'], [play, 'cry:play']] as const) b.dataset.tap = id;
    this.el = el('div', 'dex-cry-panel', canvas, this.ball(), this.buttons.dial, button(() => turn(-1), S.aria.cryReverb, CURSOR.reverb), button(() => turn(1), S.aria.cryFilter, CURSOR.filter), mode, play, loop, cursor);
    this.plain = !d.art.sheet('pokedex/cry_panel');
    if (!this.plain) void this.load();
  }

  private async load(): Promise<void> {
    const image = (path: string) => this.d.art.image(this.d.art.sheet(path)!.atlas);
    const [panel, held, wheel, dials] = await Promise.all(['pokedex/cry_panel', 'pokedex/cry_panel_held', 'pokedex/cry_wheel', 'pokedex/cry_dials'].map(image));
    this.art = { panel: panel!, held: held!, wheel: wheel!, dials: dials!, sheet: this.d.art.sheet('pokedex/cry_dials')! };
  }

  /** The dial under a finger: it turns with it, a notch at a time. */
  private dial(): HTMLElement {
    const dial = at(el('div', 'dex-cry-dial'), DIAL.x - DIAL.r, DIAL.y - DIAL.r, DIAL.r * 2, DIAL.r * 2);
    dial.setAttribute('role', 'slider');
    dial.setAttribute('aria-label', S.aria.cryDial);
    dial.setAttribute('aria-valuemin', String(-DIAL.max));
    dial.setAttribute('aria-valuemax', String(DIAL.max));
    let grip: { angle: number; turned: number; sent: number } | null = null;
    const angle = (e: PointerEvent) => {
      const b = dial.getBoundingClientRect();
      return Math.atan2(e.clientY - b.top - b.height / 2, e.clientX - b.left - b.width / 2);
    };
    dial.addEventListener('pointerdown', (e) => {
      dial.setPointerCapture(e.pointerId);
      grip = { angle: angle(e), turned: this.cry.dial, sent: this.cry.dial };
    });
    dial.addEventListener('pointermove', (e) => {
      if (!grip) return;
      const to = angle(e);
      grip.turned = Math.max(-DIAL.max, Math.min(DIAL.max, grip.turned + Math.atan2(Math.sin(to - grip.angle), Math.cos(to - grip.angle)) / DIAL.notch));
      grip.angle = to;
      const notch = Math.round(grip.turned);
      if (notch !== grip.sent) this.d.tap(`cry:dial:${(grip.sent = notch)}`);
    });
    for (const end of ['pointerup', 'pointercancel'] as const) dial.addEventListener(end, () => (grip = null));
    return dial;
  }

  /** The Poké Ball under a finger: held where it is, told to the game once a tick (`draw`). */
  private ball(): HTMLElement {
    const ball = at(el('div', 'dex-cry-ball'), BALL.x - BALL.r, BALL.y - BALL.r, BALL.r * 2, BALL.r * 2);
    const hold = (e: PointerEvent) => {
      const b = ball.getBoundingClientRect();
      const k = (BALL.r * 2) / b.width;
      const x = Math.round((e.clientX - b.left) * k - BALL.r);
      const y = (e.clientY - b.top) * k + BALL.y - BALL.r;
      this.finger = `cry:ball:${Math.max(-BALL.r, Math.min(BALL.r, x))}:${y < BALL.low ? 'high' : 'low'}`;
    };
    ball.addEventListener('pointerdown', (e) => {
      ball.setPointerCapture(e.pointerId);
      hold(e);
    });
    ball.addEventListener('pointermove', (e) => {
      if (this.finger) hold(e);
    });
    for (const end of ['pointerup', 'pointercancel'] as const) ball.addEventListener(end, () => (this.finger = null));
    return ball;
  }

  set(cry: DexCryView): void {
    this.cry = cry;
  }

  /** The cell of a two-way control: its animation runs as it changes (twice the DS's speed, as crysub.c sets). */
  private cell(name: 'mode' | 'play' | 'loop', on: boolean, tick: number): Ui2dSheet['cells'][number] {
    const was = this.turned.get(name);
    if (was?.on !== on) this.turned.set(name, { on, since: was && !this.still ? tick : -Infinity });
    return frameAt(this.art!.sheet, ANIMS[name][on ? 1 : 0], (tick - this.turned.get(name)!.since) * 2);
  }

  /** One picture: `turn` is the wheel's (0–1), `cryTicks` how long the cry has played (null: none). */
  draw(tick: number, turn: number, cryTicks: number | null): void {
    if (this.finger !== this.told.id && tick !== this.told.tick) {
      this.d.tap(this.finger ?? 'cry:ball:up');
      this.told = { id: this.finger, tick };
    }
    const { cry, g } = this;
    const { mode, loop, dial, cursor } = this.buttons;
    mode.setAttribute('aria-label', `${S.aria.cryMode}: ${cry.label}`);
    loop.setAttribute('aria-pressed', String(cry.loop));
    dial.setAttribute('aria-valuenow', String(cry.dial));
    this.el.dataset.ball = cry.ball ? (cry.ball.low ? 'low' : 'high') : '';
    this.el.dataset.dial = String(cry.dial);
    if (cursor.dataset.on !== cry.cursor) at(cursor, ...CURSOR[(cursor.dataset.on = cry.cursor) as DexCryControl]);
    const down = cry.loop ? cry.playing : cryTicks !== null && cryTicks < PRESS;
    g.clearRect(0, 0, PANEL.width, PANEL.height);
    const label = () => this.d.paint?.(g, cry.label, 'ink', Math.round(SWITCH.x - this.d.measure(cry.label) / 2), SWITCH.label);
    const about = (x: number, y: number, angle: number, paint: () => void) => {
      g.save();
      g.translate(x, y);
      g.rotate(angle);
      paint();
      g.restore();
    };
    if (this.plain) {
      this.drawPlain(down, about);
      return void label();
    }
    if (!this.art) return;
    const { art } = this;
    const put = (c: Ui2dSheet['cells'][number], x = 0, y = 0) => g.drawImage(art.dials, c.x, c.y, c.w, c.h, x - c.ox, y - c.oy, c.w, c.h);
    about(WHEEL.x, WHEEL.y, this.still ? 0 : turn * Math.PI * 2, () => g.drawImage(art.wheel, -WHEEL.middle, -WHEEL.middle));
    g.drawImage(cry.ball && !cry.ball.low ? art.held : art.panel, 0, 0);
    put(this.cell('mode', cry.mode === 'pan', tick), SWITCH.x, SWITCH.y);
    about(DIAL.x, DIAL.y, cry.dial * DIAL.notch, () => put(frameAt(art.sheet, ANIMS.dial, 0)));
    put(this.cell('play', down, tick), PLAY.x, PLAY.y);
    put(this.cell('loop', cry.loop, tick), LOOP.x, LOOP.y);
    label();
  }

  /** The machine without the ROM's art (the fixture, the demo): the same parts at the same places, in plain shapes. */
  private drawPlain(down: boolean, about: (x: number, y: number, angle: number, paint: () => void) => void): void {
    const { cry, g } = this;
    const disc = (x: number, y: number, r: number, fill: string, from = 0, to = Math.PI * 2) => {
      g.fillStyle = fill;
      g.beginPath();
      g.arc(x, y, r, from, to);
      g.fill();
    };
    const wedge = (x: number, y: number, fill: string) => {
      g.fillStyle = fill;
      g.beginPath();
      g.moveTo(x - 6, y - 8);
      g.lineTo(x + 9, y);
      g.lineTo(x - 6, y + 8);
      g.fill();
    };
    g.fillStyle = '#e9e6c8';
    g.fillRect(0, 0, PANEL.width, PANEL.height);
    disc(BALL.x, BALL.y, 66, cry.ball?.low ? '#cfcba0' : '#fbf8e4');
    disc(BALL.x, BALL.y, 66, cry.ball && !cry.ball.low ? '#f0a050' : '#d86a5c', Math.PI, 0);
    disc(PLAY.x, PLAY.y, 24, '#fff');
    wedge(PLAY.x, PLAY.y, down ? '#d86a5c' : '#2f4a3a');
    disc(LOOP.x, LOOP.y, 16, '#fff');
    g.strokeStyle = cry.loop ? '#d86a5c' : '#2f4a3a';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(LOOP.x, LOOP.y, 8, 0.6, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#8f8b6a';
    g.fillRect(SWITCH.x - 38, SWITCH.y - 6, 76, 12);
    g.fillStyle = '#fff';
    g.fillRect(SWITCH.x + (cry.mode === 'pan' ? 4 : -34), SWITCH.y - 9, 30, 18);
    disc(DIAL.x, DIAL.y, 26, '#6d6a52');
    about(DIAL.x, DIAL.y, cry.dial * DIAL.notch, () => {
      g.fillStyle = '#fff';
      g.fillRect(-2, -24, 4, 12);
    });
  }
}
