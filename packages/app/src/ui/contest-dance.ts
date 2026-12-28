/**
 * The Dance Competition (contracts `ContestDanceRoundView`; packages/menus contest/dance.ts owns its state and timing).
 * One picture that fills the view, on one canvas in device px: the stage, the dancers on it, the beat line across it and
 * the four step buttons (the DS touch screen's), placed by contest-dance-layout.ts at whole scales. The buttons stand
 * there for the whole round, dimmed while no step is taken, so nothing moves when their turn comes.
 *
 * The stage: the ROM's backdrop and timeline (`contest_dance/stage{v}`, `timeline{v}_*`; the backdrop is rows of one
 * colour, so it runs to the view's edges, and variant 1's hearts trim runs on beside the line), the step colour's tint,
 * the dancers (their outfits' accessories and front pictures, scaled by depth, turned, greyed), their shadows, hearts,
 * notes, the beat ball, the cursor, the player's arrow, the grades with their words; the MC's message box over the line
 * and the instruction banner over the dancers, as on the DS.
 * A button is pressed on pointer down (the DS reads a new touch), sending `step:<dir>`.
 */
import { newGameRecord, type ContestDanceRoundView, type Ui2dSheet } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { capFlash } from '@opensinnoh/render/flash';
import { messageBox, type DrawContext } from './apps.ts';
import type { Art } from './art.ts';
import { DANCE_BUTTON, danceLayout, LINE_Y, type DanceLayout } from './contest-dance-layout.ts';
import { el } from './core.ts';
import { place, sceneContext } from './evolution.ts';
import './evolution.css';
import './contest-dance.css';
import { S } from '../strings/index.ts';

type Img = HTMLImageElement;
/** The DS screen. */
const W = 256;
const H = 192;
/** ov17_0223E380: the banner's window (27 × 2 tiles from (2, 11)) in the message box's frame (2 tiles left of it, 3 right); the message window with its frame. */
const BANNER = { w: 256, h: 32, middle: 96 };
const MESSAGE = { w: 256, h: 48 };
/** ov17_022498F4: the labels' centre on their button's cell. */
const LABEL = { x: 40, y: 24 };
/** The cloth's pattern on the touch screen (contest_bg 28): squares of 16 × 12 px, free of buttons at the top left. */
const CLOTH = { w: 16, h: 12 };
/** Variant 1's hearts column at the timeline's left. */
const TRIM = 8;
/** A dancer that changes places leaves the DS screen; in a wider view it fades out over as many px from there. */
const LEAVE = 30;
/** ov22_0225B198's grey (0x254a) as a multiplier, and the touch screen's dim (ov17_0224A0E0: 6/16 toward black). */
const GREY = [10 / 31, 10 / 31, 9 / 31];
const DIM = 6 / 16;
/** A dancer's composition canvas, its centre in the middle: room for the photo's accessories around the Pokémon. */
const OUTFIT = 256;

function animFrame(sheet: Ui2dSheet | undefined, anim: number, frame: number): number | null {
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

const rgb = (c: number) => `rgb(${((c & 31) * 255) / 31} ${(((c >> 5) & 31) * 255) / 31} ${(((c >> 10) & 31) * 255) / 31})`;

/** How much of a dancer at `x` shows: all on the DS screen, less the further it has left it. */
const present = (x: number) => Math.max(0, 1 - Math.max(0, -x, x - W) / LEAVE);

class DanceScene {
  readonly root = el('section', 'ds-scene contest-dance-scene');
  private readonly room = el('div', 'dance-room');
  private readonly canvas = document.createElement('canvas');
  /** The DS screen's place for the dancers (the grades' words in it), and the message box's and banner's. */
  private readonly stage = el('div', 'ds-scene-boxes dance-stage');
  private readonly talk = el('div', 'ds-scene-boxes dance-talk');
  private readonly pad = el('div', 'dance-pad');
  private readonly g: CanvasRenderingContext2D;
  private readonly scratch = document.createElement('canvas');
  private readonly mask = document.createElement('canvas');
  private readonly images = new Map<string, Img | null>();
  private readonly cuts = new Map<string, HTMLCanvasElement>();
  private placedKey = '';
  private placed!: DanceLayout;
  /** Where the room's top left is on the canvas, device px. */
  private origin = { x: 0, y: 0 };
  private boxKey = '';
  private padKey = '';
  private labels: HTMLElement[] = [];
  private last: { d: DrawContext; v: ContestDanceRoundView } | null = null;

  constructor(private readonly art: Art) {
    this.canvas.className = 'ds-scene-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.g = this.canvas.getContext('2d')!;
    for (const c of [this.scratch, this.mask]) {
      c.width = OUTFIT;
      c.height = OUTFIT;
    }
    this.room.append(this.pad, this.stage, this.talk);
    this.root.append(this.canvas, this.room);
    this.root.setAttribute('aria-label', S.aria.dance);
  }

  private image(ref: Id): Img | null {
    if (this.images.has(ref)) return this.images.get(ref)!;
    this.images.set(ref, null);
    void this.art.image(ref).then((img) => {
      this.images.set(ref, img);
      if (this.last && this.root.isConnected) this.draw(this.last.d, this.last.v);
    });
    return null;
  }

  /** Composes the round in the room (the view less the touch controls, the HUD's row and the notch); the canvas is the whole view. */
  private layout(d: DrawContext): DanceLayout {
    const size = d.size ?? { width: innerWidth, height: innerHeight };
    const dpr = devicePixelRatio || 1;
    // The view's edges are known once the scene is in it: the first draw fills the room only.
    const shown = this.root.isConnected;
    const key = JSON.stringify([size.width, size.height, dpr, shown]);
    if (key === this.placedKey) return this.placed;
    this.placedKey = key;
    const l = (this.placed = danceLayout(Math.round(size.width * dpr), Math.round(size.height * dpr)));
    const view = shown ? this.root.getBoundingClientRect() : { x: 0, y: 0, ...size };
    const room = shown ? this.room.getBoundingClientRect() : view;
    this.origin = { x: Math.round((room.x - view.x) * dpr), y: Math.round((room.y - view.y) * dpr) };
    this.canvas.width = Math.round(view.width * dpr);
    this.canvas.height = Math.round(view.height * dpr);
    const box = (e: HTMLElement, k: number, x: number, y: number, w: number, h: number) => {
      e.style.setProperty('--k', `${k / dpr}px`);
      e.style.setProperty('--dot', `${k / dpr}px`);
      Object.assign(e.style, { left: `${x / dpr}px`, top: `${y / dpr}px`, width: `${(w * k) / dpr}px`, height: `${(h * k) / dpr}px` });
    };
    box(this.stage, l.stage.k, l.stage.x, l.stage.y, W, H);
    box(this.talk, l.text, l.line.x + ((l.line.k - l.text) * W) / 2, l.line.bottom - MESSAGE.h * l.text, MESSAGE.w, MESSAGE.h);
    return l;
  }

  /** Draws in DS px at a place of the composition from here on. */
  private frame({ k, x, y }: { k: number; x: number; y: number }): void {
    this.g.setTransform(k, 0, 0, k, this.origin.x + x, this.origin.y + y);
  }

  private cell(path: string, cell: number | null, x: number, y: number, scale = 1): void {
    const sheet = this.art.sheet(path);
    const c = cell === null ? undefined : sheet?.cells[cell];
    const img = sheet && c ? this.image(sheet.atlas) : null;
    if (!img || !c) return;
    const g = this.g;
    g.save();
    g.translate(Math.round(x), Math.round(y));
    g.scale(scale, scale);
    g.drawImage(img, c.x, c.y, c.w, c.h, -c.ox, -c.oy, c.w, c.h);
    g.restore();
  }

  private anim(path: string, anim: number, frame: number, x: number, y: number, scale = 1): void {
    this.cell(path, animFrame(this.art.sheet(path), anim, frame), x, y, scale);
  }

  /** A one-cell sheet's picture (or its first `width` px) at (x, y). */
  private picture(path: string, x: number, y: number, width?: number): void {
    const sheet = this.art.sheet(path);
    const img = sheet ? this.image(sheet.atlas) : null;
    const c = sheet?.cells[0];
    if (!img || !c) return;
    const w = Math.min(width ?? c.w, c.w);
    if (w > 0) this.g.drawImage(img, c.x, c.y, w, c.h, x, y, w, c.h);
  }

  draw(ctx: DrawContext, v: ContestDanceRoundView): void {
    this.last = { d: ctx, v };
    const l = this.layout(ctx);
    const g = this.g;
    const { width, height } = this.canvas;
    /** A colour over the view from device px row `y`, `h` rows. */
    const wash = (color: string, alpha: number, y = 0, h = height) => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = alpha;
      g.fillStyle = color;
      g.fillRect(0, y, width, h);
      g.globalAlpha = 1;
    };
    g.imageSmoothingEnabled = false;
    g.globalCompositeOperation = 'source-over';
    const top = this.origin.y + l.line.top;
    const bottom = this.origin.y + l.line.bottom;
    wash('#f8b8d8', 1);
    const stage = this.art.sheet(`contest_dance/stage${v.variant}`);
    const back = stage ? this.image(stage.atlas) : null;
    const c = stage?.cells[0];
    this.root.classList.toggle('rom', !!back);
    if (back && c) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      const y = this.origin.y + l.stage.y;
      if (y > 0) g.drawImage(back, c.x, c.y, 1, 1, 0, 0, width, y);
      g.drawImage(back, c.x, c.y, 1, LINE_Y, 0, y, width, LINE_Y * l.stage.k);
    }
    // ov17_0224C864: the stage (not the timeline) blends toward the last step's colour.
    if (v.tint) wash(rgb(v.tint.color), v.tint.level / 16, 0, top);
    this.drawCloth(l, bottom, !v.buttons || v.buttons.dim);
    this.drawButtons(l, v.buttons);
    this.drawLine(l, v);
    this.frame(l.stage);
    let accessories = 0;
    for (const m of v.dancers) {
      g.globalAlpha = present(m.x);
      this.cell('contest_dance/shadow', 0, m.x, m.ground, m.scale / 256);
      accessories += this.dancer(ctx, m);
    }
    g.globalAlpha = 1;
    this.root.dataset.accessories = String(accessories);
    for (const h of v.hearts) this.anim('contest_dance/hearts', h.anim, 0, h.x, h.y);
    this.drawBeat(l, v);
    this.frame(l.stage);
    if (v.arrow) {
      g.globalAlpha = present(v.arrow.x);
      this.cell('contest_dance/arrow', 0, v.arrow.x, v.arrow.y);
      g.globalAlpha = 1;
    }
    for (const gr of v.grades) this.anim('contest_dance/grades', gr.grade, gr.frame, gr.x, gr.y);
    if (v.flash) wash('#fff', capFlash(v.flash / 16));
    if (v.fade) wash('#000', v.fade / 16);
    this.drawBoxes(ctx, l, v);
    this.drawPad(ctx, l, v);
  }

  /** The timeline (DS rows 152–191) with its fill and flash, and the hearts trim to the view's edges. */
  private drawLine(l: DanceLayout, v: ContestDanceRoundView): void {
    const g = this.g;
    this.frame(l.line);
    const rows = H - LINE_Y;
    const strip = (variant: number, x: number, w: number, to: number) => {
      const sheet = this.art.sheet(`contest_dance/stage${variant}`);
      const img = sheet ? this.image(sheet.atlas) : null;
      const c = sheet?.cells[0];
      if (img && c) g.drawImage(img, c.x + x, c.y + LINE_Y, w, rows, to, LINE_Y, w, rows);
    };
    const { width } = this.canvas;
    const { x, k } = l.line;
    for (let to = -TRIM; to * k > -(this.origin.x + x) - TRIM * k; to -= TRIM) strip(1, 0, TRIM, to);
    for (let to = W; this.origin.x + x + to * k < width; to += TRIM) strip(1, 0, TRIM, to);
    strip(v.variant, 0, W, 0);
    const tl = v.timeline;
    const left = (W - (v.variant === 0 ? 256 : 240)) / 2;
    this.picture(`contest_dance/timeline${v.variant}_empty`, left, LINE_Y);
    this.picture(`contest_dance/timeline${v.variant}_full`, left, LINE_Y, tl.fill);
    if (tl.flash) {
      g.globalAlpha = capFlash(tl.flash.level / 16);
      g.fillStyle = '#fff';
      g.fillRect(tl.flash.half * 128, LINE_Y, 128, rows);
      g.globalAlpha = 1;
    }
  }

  /** What moves on the timeline: the notes, the beat ball, the cursor. */
  private drawBeat(l: DanceLayout, { timeline: tl }: ContestDanceRoundView): void {
    this.frame(l.line);
    for (const n of tl.notes) this.anim(`contest_dance/note${n.code}`, n.anim, n.frame, n.x, n.y);
    if (tl.cursor !== null) this.cell('contest_dance/cursor', 0, tl.cursor, 0x16 * 8);
    if (!tl.ball) return;
    // The ball bounces on the line at the dancers' scale, so it reaches the one in front no higher than on the DS.
    const { k } = l.stage;
    this.frame({ k, x: l.line.x + tl.ball.x * l.line.k, y: l.stage.y });
    this.anim('contest_dance/ball', 0, tl.ball.frame, 0, tl.ball.y);
  }

  /** The touch screen's cloth from the timeline to the view's end, dimmed with the buttons on it. */
  private drawCloth(l: DanceLayout, bottom: number, dim: boolean): void {
    const { width, height } = this.canvas;
    const sheet = this.art.sheet('contest_dance/buttons');
    const img = sheet ? this.image(sheet.atlas) : null;
    const c = sheet?.cells[0];
    if (bottom >= height || !img || !c) return;
    const g = this.g;
    const { k } = l.pad;
    g.setTransform(k, 0, 0, k, 0, bottom);
    for (let y = 0; bottom + y * k < height; y += CLOTH.h) for (let x = 0; x * k < width; x += CLOTH.w) g.drawImage(img, c.x, c.y, CLOTH.w, CLOTH.h, x, y, CLOTH.w, CLOTH.h);
    if (!dim) return;
    g.fillStyle = `rgb(0 0 0 / ${DIM})`;
    g.fillRect(0, 0, width, height);
  }

  /** The step buttons, the pressed one at its press step (ov17_02249DA0). */
  private drawButtons(l: DanceLayout, b: ContestDanceRoundView['buttons']): void {
    const g = this.g;
    l.pad.at.forEach((at, dir) => {
      const press = b?.press;
      const pic = this.button(press?.dir === dir && press.step !== null ? `contest_dance/buttons${dir}_${press.step}` : 'contest_dance/buttons', dir, !b || b.dim);
      this.frame({ k: l.pad.k, ...at });
      if (pic) g.drawImage(pic, 0, 0);
      else {
        // A pack without the art: a flat button.
        g.fillStyle = '#c8c8d0';
        g.beginPath();
        g.arc(40, 40, 38, 0, Math.PI * 2);
        g.fill();
      }
    });
  }

  /** A step button cut out of the touch screen's picture `path` (where it differs from the cloth); null until that has loaded. */
  private button(path: string, dir: number, dim: boolean): HTMLCanvasElement | null {
    const key = `${path}|${dir}|${dim}`;
    const done = this.cuts.get(key);
    if (done) return done;
    const sheet = this.art.sheet(path);
    const img = sheet ? this.image(sheet.atlas) : null;
    const c = sheet?.cells[0];
    const r = this.rects()[dir];
    if (!img || !c || !r) return null;
    const { w, h } = DANCE_BUTTON;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, c.x, c.y, CLOTH.w, CLOTH.h, 0, 0, CLOTH.w, CLOTH.h);
    const cloth = g.getImageData(0, 0, CLOTH.w, CLOTH.h).data;
    g.drawImage(img, c.x + r.x, c.y + r.y, w, h, 0, 0, w, h);
    const pic = g.getImageData(0, 0, w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        const q = (((r.y + y) % CLOTH.h) * CLOTH.w + ((r.x + x) % CLOTH.w)) * 4;
        if ([0, 1, 2].every((i) => pic.data[p + i] === cloth[q + i])) pic.data[p + 3] = 0;
        else if (dim) for (const i of [0, 1, 2]) pic.data[p + i]! *= 1 - DIM;
      }
    g.putImageData(pic, 0, 0);
    this.cuts.set(key, canvas);
    return canvas;
  }

  /** The buttons' touch rects on the DS touch screen, by direction. */
  private rects(): { x: number; y: number; w: number; h: number }[] {
    return newGameRecord(this.last!.d.registries).contests?.dance.buttons ?? [];
  }

  /**
   * A dancer: its outfit's accessories and its front picture composed about its centre (decomp ov22_0225AFD4's dress-up
   * record), then scaled, turned and greyed as one (ov22_0225B198's colour multiplies every palette). Returns the
   * accessories drawn (their pictures loaded).
   */
  private dancer(d: DrawContext, m: ContestDanceRoundView['dancers'][number]): number {
    const pics = d.registries.pokemonSprites.get(m.species);
    const form = pics?.forms[m.form] ?? pics?.forms[0];
    const img = form ? this.image(m.shiny ? form.shinyAtlas : form.atlas) : null;
    if (!form || !img) return 0;
    const face = (m.female && form.frontFemale) || form.front;
    const sc = this.scratch.getContext('2d')!;
    sc.globalCompositeOperation = 'source-over';
    sc.clearRect(0, 0, OUTFIT, OUTFIT);
    const c = OUTFIT / 2;
    const mon = () => sc.drawImage(img, 0, face.y, 80, 80, c - 40, c - 40, 80, 80);
    let drawn = 0;
    m.accessories.forEach((a, i) => {
      if (i === m.monAt) mon();
      if (this.accessory(sc, a.accessory, c + a.x, c + a.y)) drawn++;
    });
    if (m.monAt >= m.accessories.length) mon();
    if (m.shade) {
      const mask = this.mask.getContext('2d')!;
      mask.clearRect(0, 0, OUTFIT, OUTFIT);
      mask.drawImage(this.scratch, 0, 0);
      const k = m.shade / 16;
      const [r, gg, b] = GREY.map((x) => Math.round(255 * (1 - k + k * x)));
      sc.globalCompositeOperation = 'multiply';
      sc.fillStyle = `rgb(${r} ${gg} ${b})`;
      sc.fillRect(0, 0, OUTFIT, OUTFIT);
      sc.globalCompositeOperation = 'destination-in';
      sc.drawImage(this.mask, 0, 0);
    }
    const g = this.g;
    g.save();
    g.translate(m.x, m.y);
    if (m.angle) g.rotate((m.angle * Math.PI) / 180);
    g.scale(m.scale / 256, m.scale / 256);
    g.drawImage(this.scratch, -c, -c);
    g.restore();
    return drawn;
  }

  /** An accessory's picture (`contest/accessories` cell `id`) with its top-left at (x, y); false until it has loaded. */
  private accessory(g: CanvasRenderingContext2D, id: number, x: number, y: number): boolean {
    const sheet = this.art.sheet('contest/accessories');
    const c = sheet?.cells[id];
    const img = sheet && c ? this.image(sheet.atlas) : null;
    if (!img || !c) return false;
    g.drawImage(img, c.x, c.y, c.w, c.h, x - c.ox, y - c.oy, c.w, c.h);
    return true;
  }

  private drawBoxes(ctx: DrawContext, l: DanceLayout, v: ContestDanceRoundView): void {
    const key = JSON.stringify([v.message, v.banner, v.grades.map((gr) => [gr.x, gr.y, gr.text]), ctx.frame, this.placedKey]);
    if (key === this.boxKey) return;
    this.boxKey = key;
    const d = sceneContext(ctx, l.stage.k / (devicePixelRatio || 1));
    this.stage.replaceChildren(
      ...v.grades.map((gr) => {
        const t = el('div', 'dance-grade', d.text(gr.text, 'ink'));
        place(t, { x: gr.x - 40, y: gr.y - 8, w: 80, h: 16 });
        return t;
      }),
    );
    const base = sceneContext(ctx, l.text / (devicePixelRatio || 1));
    const talk: DrawContext = { ...base, flow: (s, lines, palette = 'contest', k) => base.flow(s, lines, palette, k) };
    const parts: HTMLElement[] = [];
    if (v.banner) {
      const b = messageBox(talk, { text: v.banner, waiting: false });
      b.classList.add('ds-scene-message', 'dance-banner');
      // Over the dancers' middle, inside the view: from the message box's place to theirs.
      const talkX = l.line.x + 128 * l.line.k - (MESSAGE.w / 2) * l.text;
      const x = (Math.max(0, l.stage.x + 128 * l.stage.k - (BANNER.w / 2) * l.text) - talkX) / l.text;
      const y = (l.stage.y + BANNER.middle * l.stage.k - l.line.bottom) / l.text + MESSAGE.h - BANNER.h / 2;
      place(b, { x, y, w: BANNER.w, h: BANNER.h });
      parts.push(b);
    }
    if (v.message) {
      const box = messageBox(talk, v.message);
      box.classList.add('ds-scene-message');
      place(box, { x: 0, y: 0, ...MESSAGE });
      parts.push(box);
    }
    this.talk.replaceChildren(...parts);
  }

  /**
   * The step buttons' touch areas (the DS rects) and labels over the canvas. Built once per composition and kept, so a
   * touch never lands on a replaced element: each tick only moves the pressed label and sets their light.
   */
  private drawPad(ctx: DrawContext, l: DanceLayout, v: ContestDanceRoundView): void {
    const b = v.buttons;
    this.pad.classList.toggle('shown', !!b);
    this.pad.style.setProperty('--light', String((!b || b.dim ? 1 - DIM : 1) * (1 - v.fade / 16)));
    if (!b) return;
    const key = JSON.stringify([this.placedKey, b.labels]);
    if (key !== this.padKey) {
      this.padKey = key;
      const k = l.pad.k / (devicePixelRatio || 1);
      const d = sceneContext(ctx, k);
      this.pad.style.setProperty('--k', `${k}px`);
      this.labels = [];
      this.pad.replaceChildren(
        ...this.rects().map((r, dir) => {
          const hit = el('div', 'dance-step');
          const at = l.pad.at[dir]!;
          const dpr = devicePixelRatio || 1;
          Object.assign(hit.style, { left: `${at.x / dpr}px`, top: `${at.y / dpr}px`, width: `${r.w * k}px`, height: `${r.h * k}px` });
          hit.dataset.tap = `step:${dir}`;
          hit.setAttribute('role', 'button');
          hit.setAttribute('aria-label', S.aria.danceDirections[dir]!);
          hit.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            this.last?.d.tap(`step:${dir}`);
          });
          const label = el('span', 'dance-label', d.text(b.labels[dir]!, 'light'));
          this.labels.push(label);
          hit.append(label);
          return hit;
        }),
      );
    }
    this.labels.forEach((label, dir) => place(label, { x: LABEL.x - 32, y: LABEL.y - 8 + (b.press?.dir === dir ? b.press.label : 0), w: 64, h: 16 }));
  }
}

const scenes = new WeakMap<Art, DanceScene>();

export function contestDance(d: DrawContext, v: ContestDanceRoundView): HTMLElement {
  let scene = scenes.get(d.art);
  if (!scene || !scene.root.isConnected) scenes.set(d.art, (scene = new DanceScene(d.art)));
  scene.draw(d, v);
  return scene.root;
}
