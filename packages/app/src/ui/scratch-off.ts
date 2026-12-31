/**
 * The Battle Frontier's Scratch-Off Cards (contracts `ScratchOffView`; packages/menus scratch-off.ts and services
 * `ScratchOffGame` own the state and timing), drawn on one canvas as one composition (no split screens): the prize board
 * (the DS's top screen) stands behind, and the card (the bottom screen) in front of it from `CARD_Y` down, its frame
 * over the board's foot.
 * - Picking: the board shows the four cards' picture and "Please select card no. n."; the four cards deal in from the
 *   left and the picked one grows and slides off with the row (decomp State_BringInSelectableCards,
 *   State_PullOutSelectedCard). Playing: the board and the card slide in in the picked colour, the board lists the four
 *   prizes' Pokémon and names, the card's nine Pokémon lie under the silver cover, which the stylus clears in 6×6
 *   squares; the first two revealed cells flash in boxes when they match; the win banner shows the three Pokémon (Ditto
 *   turning into the match through a mosaic), "Too bad!" a loss; NEXT CARD (CANCEL on the last) asks to stop.
 * - Input: the stylus on the card is `scratch:<x>,<y>` in bottom-screen px while it is down; the cards, NEXT CARD /
 *   CANCEL and YES / NO are buttons. The keys play it too (packages/menus scratch-off.ts).
 * Packs without the art (the fixture) get plain shapes in the same places.
 */
import type { ScratchOffView, Ui2dSheet } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { messageBox, stop, type DrawContext } from './apps.ts';
import type { Art } from './art.ts';
import { el } from './core.ts';
import { place, sceneContext } from './evolution.ts';
import './scratch-off.css';
import { language, S } from '../strings/index.ts';

type Img = HTMLImageElement;
const W = 256;
/** The card's top in the composition: its frame joins the board's bottom frame (the board's last 8 px under it). */
const CARD_Y = 184;
const H = CARD_Y + 192;
/** sSelectableCardPositions, sScratchMonPositions, the cards' and cells' boxes (bottom-screen px). */
const PICK_AT = [0, 56, 112, 168];
const PICK_Y = 36;
const PICK_BOXES = [
  { x: 0, y: 42, w: 80, h: 112 },
  { x: 88, y: 42, w: 50, h: 112 },
  { x: 144, y: 42, w: 51, h: 112 },
  { x: 204, y: 42, w: 50, h: 112 },
];
const MON_AT = [
  [57, 18], [124, 18], [191, 18],
  [57, 66], [124, 66], [191, 66],
  [57, 114], [124, 114], [191, 114],
] as const;
const CELL_BOXES = [
  [32, 21, 89, 54], [102, 21, 157, 54], [170, 21, 227, 54],
  [32, 68, 89, 100], [102, 68, 157, 100], [170, 68, 227, 100],
  [32, 114, 89, 148], [102, 114, 157, 148], [170, 114, 227, 148],
] as const;
/** xCardCenteringSteps / yCardCenteringSteps: the picked card's path while it grows. */
const CENTERING_X = [
  [9, 9, 9, 8, 7, 6, 5, 4],
  [2, 2, 2, 1, 1, 1, 1, 1],
  [-8, -8, -8, -7, -7, -6, -5, -4],
  [-18, -16, -15, -14, -13, -12, -10, -8],
];
/** The prize rows on the board: the Pokémon at (60, 26 + 42i); the names centred in 88-px windows at x 136. */
const ITEM_Y = [24, 64, 112, 152];
const ITEM_DY = [10, 12, 6, 8];
const PLAIN = ['#3870f8', '#f058a8', '#f88828', '#38b848'];

function animCell(sheet: Ui2dSheet | undefined, anim: number, frame: number): number | null {
  const a = sheet?.animations?.[anim];
  if (!a?.frames.length) return null;
  const total = a.frames.reduce((n, f) => n + f.ticks, 0);
  let t = a.mode === 'forward' ? Math.min(frame, total - 1) : frame % total;
  for (const f of a.frames) {
    if (t < f.ticks) return f.cell;
    t -= f.ticks;
  }
  return a.frames.at(-1)!.cell;
}

class ScratchOffScene {
  readonly root = el('section', 'ds-scene scratch-scene');
  private readonly stage = el('div', 'ds-scene-stage');
  private readonly canvas = document.createElement('canvas');
  private readonly boxes = el('div', 'ds-scene-boxes');
  private readonly g: CanvasRenderingContext2D;
  /** The silver cover of the card being played, cleared where the stylus scratched (`erased`). */
  private readonly cover = document.createElement('canvas');
  private coverKey = '';
  private coverDone = 0;
  private readonly images = new Map<string, Img | null>();
  private boxesKey = '';
  private last: { d: DrawContext; v: ScratchOffView } | null = null;
  private pointer: number | null = null;

  constructor(private readonly art: Art) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.canvas.className = 'ds-scene-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.g = this.canvas.getContext('2d')!;
    this.cover.width = W;
    this.cover.height = 192;
    this.stage.append(this.canvas, this.boxes);
    this.root.append(this.stage);
    this.root.setAttribute('aria-label', S.aria.scratchOff);
    // The stylus on the card (decomp TouchScreen_CheckRectangleHeld while scratching): down and moving send the
    // bottom-screen point, up lifts it.
    const point = (e: PointerEvent) => {
      const r = this.canvas.getBoundingClientRect();
      return `scratch:${Math.floor(((e.clientX - r.left) / r.width) * W)},${Math.floor(((e.clientY - r.top) / r.height) * H) - CARD_Y}`;
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.last?.v.phase !== 'scratch') return;
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this.pointer = e.pointerId;
      this.last.d.tap(point(e));
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.pointer && this.last) this.last.d.tap(point(e));
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer || !this.last) return;
      this.pointer = null;
      this.last.d.tap('scratch-up');
    };
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointercancel', up);
  }

  private image(ref: Id): Img | null {
    if (this.images.has(ref)) return this.images.get(ref)!;
    this.images.set(ref, null);
    void this.art.image(ref).then((img) => {
      this.images.set(ref, img);
      this.coverKey = '';
      if (this.last && this.root.isConnected) this.draw(this.last.d, this.last.v);
    });
    return null;
  }

  /** Draws a sheet's cell (index or name) with its origin at (x, y) on `g`; false when the pack has no such sheet. */
  private cell(path: string, cell: number | string | null, x: number, y: number, o: { scale?: number; g?: CanvasRenderingContext2D } = {}): boolean {
    const sheet = this.art.sheet(path);
    if (!sheet) return false;
    const index = typeof cell === 'string' ? (sheet.names?.indexOf(cell) ?? -1) : cell;
    const c = index === null || index < 0 ? undefined : sheet.cells[index];
    const img = c ? this.image(sheet.atlas) : null;
    if (!img || !c) return true;
    const g = o.g ?? this.g;
    g.save();
    g.translate(Math.round(x), Math.round(y));
    const s = o.scale ?? 1;
    g.scale(s, s);
    g.drawImage(img, c.x, c.y, c.w, c.h, -c.ox, -c.oy, c.w, c.h);
    g.restore();
    return true;
  }

  private anim(path: string, anim: number, frame: number, x: number, y: number, o: { scale?: number } = {}): boolean {
    return this.cell(path, animCell(this.art.sheet(path), anim, frame), x, y, o);
  }

  /** A cell's Pokémon (the mons sheet's animation = the cell value), or a plain square. */
  private mon(value: number, x: number, y: number, frame: number): void {
    if (!this.anim('scratch/mons', value, frame, x, y)) {
      this.g.fillStyle = ['#f8d030', '#f05070', '#6890f0', '#78c850', '#b888e0'][value] ?? '#888';
      this.g.fillRect(x - 12, y - 12, 24, 24);
    }
  }

  /** The card's slide: 0 in place, negative from the left (card-in), positive to the right (card-out). */
  private slide(v: ScratchOffView): number {
    if (v.phase === 'card-in') return Math.min(0, -256 + 16 * v.t);
    if (v.phase === 'card-out') return Math.min(256, 16 * v.t);
    return 0;
  }

  /**
   * The Pokémon sprites' slide: the DS stops moving them one step before the backgrounds (State_SetupScratchCard checks
   * the end before it moves them), so they rest 16 px left of their table positions until the card slides away.
   */
  private monSlide(v: ScratchOffView, dx: number): number {
    if (v.phase === 'card-out') return dx;
    return Math.min(-16, dx);
  }

  draw(ctx: DrawContext, v: ScratchOffView): void {
    this.last = { d: ctx, v };
    const k = layoutScratch(ctx, this.stage);
    const d = sceneContext(ctx, k);
    const g = this.g;
    g.imageSmoothingEnabled = false;
    g.globalAlpha = 1;
    if (!this.cell('scratch/backdrop', 'top', 0, 0, { scale: 32 })) {
      g.fillStyle = '#a8a8f0';
      g.fillRect(0, 0, W, CARD_Y);
    }
    const playing = !['fade-in', 'deal', 'pick', 'pull'].includes(v.phase) || (v.phase === 'fade-in' && v.picks.length > 0);
    const colour = v.picks[v.card] ?? v.picks.at(-1) ?? 0;
    const dx = this.slide(v);

    // The board: the cards' picture while picking; the prize board (BG2 sub, sliding with the card) while playing.
    if (playing) {
      this.cell('scratch/board', 'default', 0, 0);
      if (!this.cell('scratch/board', `card-${colour}`, dx, 0)) {
        g.fillStyle = PLAIN[colour]!;
        g.fillRect(dx + 8, 8, 240, 168);
      }
      v.items.forEach((_, i) => this.mon(i, 60 + this.monSlide(v, dx), 26 + i * 42, v.tick));
    } else if (!this.cell('scratch/board', 'default', 0, 0)) {
      g.fillStyle = '#a8a8f0';
      g.fillRect(0, 0, W, 192);
    }

    // The bottom screen.
    g.save();
    g.beginPath();
    g.rect(0, CARD_Y, W, 192);
    g.clip();
    if (!this.cell('scratch/backdrop', 'bottom', 0, CARD_Y, { scale: 32 })) {
      g.fillStyle = '#202040';
      g.fillRect(0, CARD_Y, W, 192);
    }
    if (v.phase === 'deal' || v.phase === 'pick' || v.phase === 'pull' || (v.phase === 'fade-in' && !playing)) this.drawPick(v);
    else if (playing) this.drawCard(v, colour, dx);
    g.restore();

    if (v.win) this.drawWin(v);
    // The fade is over the prizes' names and the buttons too, not only the canvas.
    this.root.style.filter = v.fade ? `brightness(${1 - v.fade / 16})` : '';
    this.drawBoxes(d, v, playing, dx);
  }

  private drawPick(v: ScratchOffView): void {
    const g = this.g;
    const picked = v.phase === 'pull' ? v.picks.at(-1)! : -1;
    // The deal: the last card first, each from x −256 at 32 px a frame (State_BringInSelectableCards).
    const order = [3, 2, 1, 0];
    const pullSlide = v.phase === 'pull' ? Math.max(0, v.t - 8) * 16 : 0;
    const draw = (i: number) => {
      let x = PICK_AT[i]!;
      let y = PICK_Y;
      let scale = 1;
      if (v.phase === 'deal') {
        const start = order.indexOf(i) * 8;
        if (v.t < start) return;
        x += Math.min(0, -256 + 32 * (v.t - start + 1));
      } else if (v.phase === 'fade-in') return;
      if (i === picked) {
        const steps = Math.min(8, v.t);
        for (let s = 0; s < steps; s++) {
          x += CENTERING_X[i]![s]!;
          y -= 4;
        }
        scale = 1 + Math.min(8, v.t) / 16;
      }
      x += pullSlide;
      if (!this.cell('scratch/cards', i, x, CARD_Y + y, { scale })) {
        g.fillStyle = PLAIN[i]!;
        g.fillRect(x, CARD_Y + y, 88 * scale, 120 * scale);
      }
    };
    for (const i of order) if (i !== picked) draw(i);
    if (picked >= 0) draw(picked);
  }

  private drawCard(v: ScratchOffView, colour: number, dx: number): void {
    const g = this.g;
    if (!this.cell('scratch/card', `card-${colour}`, dx, CARD_Y)) {
      g.fillStyle = PLAIN[colour]!;
      g.fillRect(dx + 8, CARD_Y + 8, 240, 168);
    }
    const mx = this.monSlide(v, dx);
    v.cells.forEach((value, i) => this.mon(value, MON_AT[i]![0] + mx, CARD_Y + MON_AT[i]![1], 0));
    this.drawCover(v);
    g.drawImage(this.cover, dx, CARD_Y);
    // The first two revealed cells' boxes while they match (HighlightMatchingPair).
    if (v.pair && v.revealed.length === 2) {
      for (const c of v.revealed) {
        if (!this.anim('scratch/boxes', 2, 0, MON_AT[c]![0] - 36 + dx, CARD_Y + MON_AT[c]![1] - 10)) {
          g.strokeStyle = (v.tick >> 2) % 2 ? '#f8f8f8' : '#f8d030';
          g.strokeRect(MON_AT[c]![0] - 36 + dx + 0.5, CARD_Y + MON_AT[c]![1] - 10 + 0.5, 72, 24);
        }
      }
    }
    // NEXT CARD / CANCEL (the box sprite behind the button's label), the centre box for "Start card" and "Too bad!".
    if (['start', 'scratch', 'confirm', 'win', 'lose'].includes(v.phase)) {
      const last = v.card === 2;
      this.anim('scratch/boxes', last ? 0 : 1, 0, last ? 88 : 68, CARD_Y + 160);
    }
    if (v.phase === 'start' || v.phase === 'lose') this.anim('scratch/boxes', 3, 0, 68, CARD_Y + 68);
    // The keys' cursor on a cell.
    if (v.phase === 'scratch') {
      const [l, t, r, b] = CELL_BOXES[v.cursor]!;
      g.strokeStyle = '#f8f8f8';
      g.lineWidth = 2;
      g.strokeRect(l + 1, CARD_Y + t + 1, r - l - 1, b - t - 1);
      g.lineWidth = 1;
    }
  }

  /** The cover: the ROM's silver cells (or plain grey), cleared in each erased sample's 6×6 square inside its cell. */
  private drawCover(v: ScratchOffView): void {
    const key = `${v.card}|${v.picks.join()}|${this.images.size}`;
    const g = this.cover.getContext('2d')!;
    if (key !== this.coverKey || v.erased.length < this.coverDone) {
      this.coverKey = key;
      this.coverDone = 0;
      g.clearRect(0, 0, W, 192);
      if (!this.cell('scratch/cover', 0, 0, 0, { g })) {
        g.fillStyle = '#b8b8c8';
        for (const [l, t, r, b] of CELL_BOXES) g.fillRect(l, t, r - l + 1, b - t + 1);
      }
    }
    for (let i = this.coverDone; i < v.erased.length; i += 2) {
      const x = v.erased[i]!;
      const y = v.erased[i + 1]!;
      const cell = CELL_BOXES.find(([l, t, r, b]) => x >= l && x <= r && y >= t && y <= b);
      if (!cell) continue;
      const [l, t, r, b] = cell;
      const x0 = Math.max(l, x - 3);
      const y0 = Math.max(t, y - 3);
      g.clearRect(x0, y0, Math.min(r + 1, x + 3) - x0, Math.min(b + 1, y + 3) - y0);
    }
    this.coverDone = v.erased.length;
  }

  /** The win banner and the three revealed Pokémon; Ditto takes the match's form mid-mosaic (UpdateTransformingDitto). */
  private drawWin(v: ScratchOffView): void {
    const w = v.win!;
    const g = this.g;
    if (!this.anim('scratch/win', 0, v.t, 38, CARD_Y + 56)) {
      g.fillStyle = '#f8c838';
      g.fillRect(38, CARD_Y + 56, 176, 64);
    }
    const ditto = w.mons.includes(4);
    const turned = !ditto || v.t >= 35;
    const blur = ditto && v.t >= 30 && v.t < 40;
    [52, 108, 164].forEach((x, i) => {
      const value = w.mons[i] === 4 && turned ? w.value : w.mons[i]!;
      this.mon(value, x, CARD_Y + 68, v.t);
      if (blur) {
        g.globalAlpha = 0.5;
        g.fillStyle = '#f8f8f8';
        g.fillRect(x - 20, CARD_Y + 48, 40, 40);
        g.globalAlpha = 1;
      }
    });
  }

  /** The texts and the touch targets (DOM, at composition px). */
  private drawBoxes(d: DrawContext, v: ScratchOffView, playing: boolean, dx: number): void {
    const key = JSON.stringify([v.phase, v.card, v.cursor, v.text, v.confirm, playing ? v.items : null, dx, d.frame, d.scale]);
    if (key === this.boxesKey) return;
    this.boxesKey = key;
    const parts: HTMLElement[] = [];
    if (playing) {
      v.items.forEach((it, i) => {
        // Centred on the plate; the Japanese game prints them from its left (window 19, 4 px in).
        const japanese = language() === 'ja';
        const name = el('span', japanese ? 'scratch-name start' : 'scratch-name', d.text(it.name));
        place(name, { x: (japanese ? 156 : 136) + dx, y: ITEM_Y[i]! + ITEM_DY[i]!, w: 88, h: 16 });
        parts.push(name);
      });
    }
    if (v.phase === 'pick') {
      PICK_BOXES.forEach((b, i) => {
        const card = stop(d, `card:${i}`, [], 'scratch-target scratch-card', v.cursor === i);
        card.setAttribute('aria-label', S.aria.pickCard(i));
        place(card, { ...b, y: CARD_Y + b.y });
        parts.push(card);
      });
    }
    if (v.text.message && (v.phase === 'deal' || v.phase === 'pick')) {
      const box = messageBox(d, { text: v.text.message, waiting: false });
      box.classList.add('ds-scene-message');
      place(box, { x: 16, y: 152, w: 216, h: 32 });
      parts.push(box);
    }
    if (v.text.message && (v.phase === 'start' || v.phase === 'lose')) {
      const msg = el('span', 'scratch-center', d.text(v.text.message));
      place(msg, { x: 80, y: CARD_Y + 72, w: 96, h: 32 });
      parts.push(msg);
    }
    if (['start', 'scratch', 'confirm', 'win', 'lose'].includes(v.phase)) {
      const last = v.card === 2;
      const skip = stop(d, 'skip', [d.text(v.text.skip)], 'scratch-target scratch-skip', false);
      place(skip, last ? { x: 104, y: CARD_Y + 164, w: 52, h: 28 } : { x: 76, y: CARD_Y + 164, w: 104, h: 28 });
      parts.push(skip);
    }
    if (v.phase === 'scratch') {
      const label = el('span', 'sr-only', S.aria.scratchCard);
      parts.push(label);
    }
    if (v.confirm) {
      const box = messageBox(d, { text: v.text.stop, waiting: false });
      box.classList.add('ds-scene-message');
      place(box, { x: 16, y: CARD_Y + 8, w: 216, h: 32 });
      parts.push(box);
      const yes = stop(d, 'yes', [d.text(v.text.yes)], 'scratch-target scratch-yesno', v.confirm.yes);
      const no = stop(d, 'no', [d.text(v.text.no)], 'scratch-target scratch-yesno', !v.confirm.yes);
      place(yes, { x: 192, y: CARD_Y + 64, w: 56, h: 24 });
      place(no, { x: 192, y: CARD_Y + 96, w: 56, h: 24 });
      parts.push(yes, no);
    }
    this.boxes.replaceChildren(...parts);
  }
}

/** Whole device pixels per DS pixel when that fills at least three quarters of the room, else the exact fit. */
function layoutScratch(d: DrawContext, stage: HTMLElement): number {
  const size = d.size ?? { width: innerWidth, height: innerHeight };
  const dpr = devicePixelRatio || 1;
  const fit = Math.min(size.width / W, size.height / H);
  const whole = Math.floor(fit * dpr) / dpr;
  const k = whole >= fit * 0.75 ? whole : fit;
  stage.style.setProperty('--k', `${k}px`);
  stage.style.setProperty('--dot', `${k}px`);
  stage.style.width = `${W * k}px`;
  stage.style.height = `${H * k}px`;
  return k;
}

const scenes = new WeakMap<Art, ScratchOffScene>();

export function scratchOff(d: DrawContext, v: ScratchOffView): HTMLElement {
  let scene = scenes.get(d.art);
  if (!scene || !scene.root.isConnected) scenes.set(d.art, (scene = new ScratchOffScene(d.art)));
  scene.draw(d, v);
  return scene.root;
}
