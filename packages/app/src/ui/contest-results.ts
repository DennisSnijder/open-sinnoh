/**
 * The final results of a contest (contracts `ContestResultsView`; packages/menus contest/results.ts owns the state and
 * all timing) on one canvas in DS px, at a whole number of device px each: the hall with the four Pokémon, then the
 * score board with its bars and places, the winner's band and the confetti. Positions are the decomp's
 * (ov17_02250744.c). On big landscape views it is a window over the dimmed field, as the other DS scenes; elsewhere it
 * fills the room, its art run on past the DS screen's edges. The hall stands on the audience the DS shows on its
 * touch screen, in view on upright phones.
 *
 * With reduced motion the lights and icons stand still, the bars, the band and the winner are at their places at once
 * and no confetti falls. With reduced flashing the cameras' flashes are soft and the end fades to black, not white.
 */
import type { AssetRef, ContestResultsView, ContestView } from '@opensinnoh/contracts';
import { FlashLimiter, reduceFlashing } from '@opensinnoh/render/flash';
import { panelScale } from '../battle/scene.ts';
import { S } from '../strings/index.ts';
import { messageBox, type DrawContext } from './apps.ts';
import { ICON_ANIM, type Art } from './art.ts';
import { el } from './core.ts';
import { place, sceneContext } from './evolution.ts';
import { drawFront } from './front-picture.ts';
import './contest-results.css';

const W = 256;
const H = 192;
/** The message window with its frame, at the foot of the picture. */
const MESSAGE = 48;
/**
 * How each picture runs on past its left and right edges: the px that repeat, by rows (`to` exclusive). The DS screen
 * ends there; the patterns do not.
 */
const REPEAT = {
  hall: [{ to: 120, px: 8 }, { to: 136, px: 80 }, { to: 153, px: 96 }, { to: 192, px: 32 }],
  audience: [{ to: 192, px: 256 }],
  board: [{ to: 192, px: 8 }],
  band: [{ to: 96, px: 8 }],
} as const;
/** The four Pokémon on the stage, left to right (their pictures' centres; the leftmost in front). */
const STAGE = { x: [44, 100, 156, 212], y: 70 };
/** The turning lights: place, cell, 1/65536 of a turn a tick. */
const LIGHTS = [
  { x: 13, y: 172, cell: 1, turn: -0x180 },
  { x: 37, y: 164, cell: 1, turn: 0x300 },
  { x: 64, y: 176, cell: 0, turn: -0x80 },
  { x: 192, y: 176, cell: 0, turn: 0x80 },
  { x: 219, y: 164, cell: 1, turn: -0x300 },
  { x: 243, y: 172, cell: 1, turn: 0x180 },
];
/** The board: a row's height, its icon, names, bars (16 px a cell) and place. */
const ROW = { h: 32, icon: { x: 28, y: 20 }, mon: 48, trainer: 128, name: 11, bar: { x: 48, y: 32, cell: 16 }, place: { x: 232, y: 13 } };
const NAME = ['#686860', '#c0c8c8'] as const;
/** The band's middle row, and the rows it opens above and below. */
const BAND = { y: 96, open: 48 };

type Img = HTMLImageElement;

class ResultsScene {
  readonly root = el('section', 'ds-scene results-scene');
  private readonly stage = el('div', 'ds-scene-stage');
  private readonly canvas = document.createElement('canvas');
  private readonly boxes = el('div', 'ds-scene-boxes');
  private readonly fade = el('div', 'results-fade');
  private readonly table = el('div', 'sr-only contest-results');
  private readonly g: CanvasRenderingContext2D;
  private readonly images = new Map<string, Img | null>();
  private readonly flash = new FlashLimiter();
  private boxKey = '';
  private tableKey = '';
  private last: { d: DrawContext; view: ContestView } | null = null;

  constructor(private readonly art: Art) {
    this.canvas.className = 'ds-scene-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.g = this.canvas.getContext('2d')!;
    this.stage.append(this.canvas, this.boxes, this.fade);
    this.root.append(this.stage, this.table);
    this.root.setAttribute('aria-label', S.aria.contestResults);
  }

  private image(ref: AssetRef): Img | null {
    if (this.images.has(ref)) return this.images.get(ref)!;
    this.images.set(ref, null);
    void this.art.image(ref).then((img) => {
      this.images.set(ref, img);
      if (this.last && this.root.isConnected) this.draw(this.last.d, this.last.view);
    });
    return null;
  }

  /** A sheet's cell with its origin at (x, y), turned by `angle` (radians). */
  private cell(path: string, n: number, x: number, y: number, angle = 0): void {
    const sheet = this.art.sheet(path);
    const c = sheet?.cells[n];
    const img = c ? this.image(sheet!.atlas) : null;
    if (!c || !img) return;
    this.g.save();
    this.g.translate(Math.round(x), Math.round(y));
    this.g.rotate(angle);
    this.g.drawImage(img, c.x, c.y, c.w, c.h, -c.ox, -c.oy, c.w, c.h);
    this.g.restore();
  }

  /** Rows `from` to `to` of a picture at `y`, centred and run on to both sides; a flat colour without it (the fixture). */
  private across(name: keyof typeof REPEAT, flat: string, y: number, from = 0, to = H): void {
    const { g } = this;
    const { width } = this.canvas;
    const sheet = this.art.sheet(name === 'hall' ? 'contest/judging_stage' : `contest/results_${name}`);
    const img = sheet ? this.image(sheet.atlas) : null;
    if (!img) {
      g.fillStyle = flat;
      g.fillRect(0, y, width, to - from);
      return;
    }
    const left = (width - W) / 2;
    g.drawImage(img, 0, from, W, to - from, left, y, W, to - from);
    let top = 0;
    for (const { to: end, px } of REPEAT[name]) {
      const a = Math.max(from, top);
      const h = Math.min(to, end) - a;
      top = end;
      if (h <= 0) continue;
      for (let x = 0; x < left; x += px) {
        g.drawImage(img, 0, a, px, h, left - x - px, y + a - from, px, h);
        g.drawImage(img, W - px, a, px, h, left + W + x, y + a - from, px, h);
      }
    }
  }

  draw(ctx: DrawContext, view: ContestView): void {
    this.last = { d: ctx, view };
    const v = view.results!;
    const { k, w, h } = this.layout(ctx);
    const d = sceneContext(ctx, k);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.g.imageSmoothingEnabled = false;
    if (v.scene === 'hall') this.hall(d, v, w, h, still);
    else this.board(d, v, w, h, still);
    const flash = this.flash.apply(v.flash / 16);
    if (flash > 0) {
      this.g.globalAlpha = flash;
      this.g.fillStyle = '#fff';
      this.g.fillRect(0, 0, w, h);
      this.g.globalAlpha = 1;
    }
    this.fade.style.background = v.fade?.color === 'white' && !reduceFlashing() ? '#fff' : '#000';
    this.fade.style.opacity = String((v.fade?.level ?? 0) / 16);
    this.drawMessage(d, view, w, h);
    this.describe(v);
  }

  /** CSS px per DS px and the canvas in DS px: the DS screen in the window, else the room (an even number wider). */
  private layout(d: DrawContext): { k: number; w: number; h: number } {
    const size = d.size ?? { width: innerWidth, height: innerHeight };
    const dpr = devicePixelRatio || 1;
    const panel = panelScale(size.width, size.height, d.compact);
    const k = panel || Math.max(1, Math.floor(Math.min(size.width / W, size.height / H) * dpr)) / dpr;
    const w = panel ? W : W + 2 * Math.max(0, Math.ceil((size.width / k - W) / 2));
    const h = panel ? H : Math.max(H, Math.floor(size.height / k));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.root.classList.toggle('is-window', panel > 0);
    this.stage.style.setProperty('--k', `${k}px`);
    this.stage.style.setProperty('--dot', `${k}px`);
    this.stage.style.width = `${w * k}px`;
    this.stage.style.height = `${h * k}px`;
    return { k, w, h };
  }

  private hall(d: DrawContext, v: ContestResultsView, w: number, h: number, still: boolean): void {
    const { g } = this;
    const left = (w - W) / 2;
    // Upright, the stage and the audience under it are one picture at the page's foot, the backdrop's top above it.
    const top = d.compact ? Math.max(0, h - 2 * H) : h - H;
    for (let y = top - 8; y > -8; y -= 8) this.across('hall', '#003aff', y, 0, 8);
    this.across('hall', '#5a50b0', top);
    if (top + H < h) this.across('audience', '#101020', top + H);
    for (const l of LIGHTS) this.cell('contest/results_lights', l.cell, left + l.x, top + l.y, still ? 0 : (v.tick * l.turn * 2 * Math.PI) / 0x10000);
    // The leftmost stands in front of the others.
    v.rows.map((r, i) => ({ r, i })).reverse().forEach(({ r, i }) => this.front(d, r, left + STAGE.x[i]!, top + STAGE.y, true));
    g.globalAlpha = 1;
  }

  private front(d: DrawContext, r: ContestResultsView['rows'][number], x: number, y: number, standing: boolean): void {
    const pictures = d.registries.pokemonSprites.get(r.species);
    const form = pictures?.forms[r.form] ?? pictures?.forms[0];
    const img = form ? this.image(r.shiny ? form.shinyAtlas : form.atlas) : null;
    if (!form || !img) return;
    const face = (r.female && form.frontFemale) || form.front;
    drawFront(this.g, img, face.y, { x, y: y + (standing ? face.yOffset : 0), k: 1 }, {});
  }

  private board(d: DrawContext, v: ContestResultsView, w: number, h: number, still: boolean): void {
    const { g } = this;
    const left = (w - W) / 2;
    // The rows in the middle of what the message leaves; the board's own check runs on above and below.
    const top = Math.floor((h - MESSAGE - (H - MESSAGE)) / 2);
    for (let y = top % 8 ? (top % 8) - 8 : 0; y < h; y += 8) this.across('board', '#f8e8f0', y, H - 8, H);
    this.across('board', '#f8e8f0', top);
    v.rows.forEach((r, i) => {
      const y = top + ROW.h * i;
      this.icon(d, r, left + ROW.icon.x, y + ROW.icon.y, still ? 0 : v.tick);
      d.paint?.(g, r.mon, NAME, left + ROW.mon, y + ROW.name);
      d.paint?.(g, r.trainer, NAME, left + ROW.trainer, y + ROW.name);
      let x = ROW.bar.x;
      r.bars.forEach((b, round) => {
        const length = still ? b.full : b.length;
        // A sheet's cell per round and px of the last piece: 1 + 16 · round + px − 1.
        for (let at = 0; at < length; at += ROW.bar.cell) this.cell('contest/results_bars', 16 * round + Math.min(ROW.bar.cell, length - at), left + x + at, y + ROW.bar.y);
        x += b.full;
      });
      if (r.place !== null) this.cell('contest/results_places', r.place, left + ROW.place.x, y + ROW.place.y);
    });
    const open = v.band && still ? BAND.open : v.band;
    if (open) this.across('band', '#f8d868', top + BAND.y - open, BAND.open - open, BAND.open + open);
    // What crosses the DS screen crosses the page.
    const px = (x: number) => (x * w) / W;
    if (v.winner) this.front(d, v.rows[v.winner.row]!, still ? w / 2 : px(v.winner.x), top + BAND.y, false);
    if (!still) for (const c of v.confetti) this.cell('contest/results_confetti', c.kind, px(c.x), (c.y * h) / H);
  }

  /** The Pokémon's icon, in its two frames' time (`ICON_ANIM.hpMax`). */
  private icon(d: DrawContext, r: ContestResultsView['rows'][number], x: number, y: number, tick: number): void {
    const pictures = d.registries.pokemonSprites.get(r.species);
    const img = pictures ? this.image((pictures.forms[r.form] ?? pictures.forms[0]!).icon) : null;
    if (!img) return;
    const frames = this.art.sheet('pokemon/icon_frames')?.animations?.[ICON_ANIM.hpMax]?.frames ?? [];
    let t = tick % (frames.reduce((n, f) => n + f.ticks, 0) || 1);
    const frame = frames.find((f) => (t -= f.ticks) < 0)?.cell ?? 0;
    this.g.drawImage(img, 0, frame * 32, 32, 32, x - 16, y - 16, 32, 32);
  }

  /** The board keeps its message window, empty between the MC's lines. */
  private drawMessage(d: DrawContext, { message, results }: ContestView, w: number, h: number): void {
    const key = JSON.stringify([message, results!.scene, d.frame, d.scale, w, h]);
    if (key === this.boxKey) return;
    this.boxKey = key;
    if (!message && results!.scene === 'hall') return this.boxes.replaceChildren();
    const box = messageBox(d, message?.text ?? '', message?.waiting ?? false);
    box.classList.add('ds-scene-message');
    place(box, { x: (w - W) / 2, y: h - MESSAGE, w: W, h: MESSAGE });
    this.boxes.replaceChildren(box);
  }

  /** The board in words, for screen readers. */
  private describe(v: ContestResultsView): void {
    const rows = v.scene === 'hall' ? [] : v.rows.map((r) => [String(r.entry), r.trainer, r.mon, ...[...r.points, r.total].flatMap((p, i) => (p === null ? [] : [`${v.headings[i]!} ${p}`])), ...(r.place === null ? [] : [S.aria.contestPlace(r.place + 1)])].join(', '));
    const key = rows.join('\n');
    if (key === this.tableKey) return;
    this.tableKey = key;
    this.table.replaceChildren(...rows.map((text) => el('p', 'contest-row', text)));
  }
}

const scenes = new WeakMap<Art, ResultsScene>();

/** The scene's root, redrawn in place while the view changes every tick. */
export function resultsScene(d: DrawContext, v: ContestView): HTMLElement {
  let scene = scenes.get(d.art);
  if (!scene || !scene.root.isConnected) scenes.set(d.art, (scene = new ResultsScene(d.art)));
  scene.draw(d, v);
  return scene.root;
}
