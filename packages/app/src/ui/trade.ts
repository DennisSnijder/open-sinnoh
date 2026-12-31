/**
 * The trade scene (`TradeView`; packages/menus trade-scene.ts owns what stands where): one 256×192 DS screen on a canvas
 * laid out as the other DS scenes (evolution.ts `layoutScene`), with the DS message box. The tube and the two skies play
 * over both DS screens: this one shows the part of the two, one above the other, that `rise` says. Packs without the
 * art or the ball's model (the fixture) get flat stand-ins.
 */
import { baseNs, type TradeView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { spokenText } from '@opensinnoh/text';
import { capFlash } from '@opensinnoh/render/flash';
import { messageBox, type DrawContext } from './apps.ts';
import type { Art } from './art.ts';
import { el } from './core.ts';
import { layoutScene, MESSAGE, place, sceneContext } from './evolution.ts';
import { drawFront, WHITE } from './front-picture.ts';
import { TradeBall } from './trade-ball.ts';
import { S } from '../strings/index.ts';

const W = 256;
const H = 192;
/** Where the Pokémon stands (its 80×80 picture's centre) and the disc under it (send_phase.c). */
const MON = { x: 128, y: 80 };
const DISC = { cell: 7, x: 128, y: 100 };
/** The two Pokémon's centres' x in the wormhole. */
const PASS = { sent: 200, received: 56 };
/** The DS picture's rows, and how far above the lower screen's its upper screen starts (tube_phase.c). */
const TUBE_ROWS = 1024;
const TUBE_UPPER = 256;
/** The rings are added at half their light (tube_phase.c G2_SetBlendAlpha), and the DS's grey without the ROM's picture. */
const RING_LIGHT = 0.5;
const TUBE_GREY = '#424242';
/** The second half of a streak of light is this far under the first. */
const BEAM_HALF = 56;
/** The skies' two pictures do not meet (the DS has its hinge between them): the upper one goes on, mirrored, over this many of the lower one's rows as it fades. */
const SKY_JOIN = 48;

type Img = HTMLImageElement;

class TradeCanvas {
  readonly root = el('section', 'ds-scene trade-scene');
  private readonly canvas = document.createElement('canvas');
  private readonly boxes = el('div', 'ds-scene-boxes');
  private readonly stage = el('div', 'ds-scene-stage', this.canvas, this.boxes);
  private readonly g: CanvasRenderingContext2D;
  private readonly images = new Map<string, Img | null>();
  private readonly ball: TradeBall | null;
  /** The last drawn view: redrawn when a picture finishes loading. */
  private last: { d: DrawContext; v: TradeView } | null = null;

  constructor(
    private readonly art: Art,
    registries: DrawContext['registries'],
  ) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.canvas.className = 'ds-scene-canvas trade-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.g = this.canvas.getContext('2d')!;
    this.root.append(this.stage);
    const model = registries.models.get(`${baseNs(registries)}:MODEL_TRADE_BALL` as Id);
    this.ball = model ? new TradeBall(art.source, model.gltf, this.again) : null;
  }

  private readonly again = () => {
    if (this.last && this.root.isConnected) this.draw(this.last.d, this.last.v);
  };

  private image(ref: string): Img | null {
    if (!this.images.has(ref)) {
      this.images.set(ref, null);
      void this.art.image(ref as Id).then((img) => {
        this.images.set(ref, img);
        this.again();
      });
    }
    return this.images.get(ref)!;
  }

  /** A cell of a sheet with its origin at (x, y); false when the pack has no such sheet. */
  private cell(path: string, n: number, x: number, y: number): boolean {
    const sheet = this.art.sheet(path);
    if (!sheet) return false;
    const c = sheet.cells[n]!;
    const img = this.image(sheet.atlas);
    if (img && c.w) this.g.drawImage(img, c.x, c.y, c.w, c.h, x - c.ox, y - c.oy, c.w, c.h);
    return true;
  }

  private joinSkies(path: string, lower: number): void {
    const sheet = this.art.sheet(path);
    const img = sheet && this.image(sheet.atlas);
    if (!img) return;
    const c = sheet.cells[0]!;
    for (let r = 0; r < SKY_JOIN; r++) {
      this.g.globalAlpha = 1 - r / SKY_JOIN;
      this.g.drawImage(img, c.x, c.y + c.h - 1 - r, c.w, 1, 0, lower + r, c.w, 1);
    }
    this.g.globalAlpha = 1;
  }

  private fill(color: string, alpha = 1, y = 0): void {
    this.g.globalAlpha = alpha;
    this.g.fillStyle = color;
    this.g.fillRect(0, y, W, H);
    this.g.globalAlpha = 1;
  }

  draw(ctx: DrawContext, v: TradeView): HTMLElement {
    this.last = { d: ctx, v };
    const d = sceneContext(ctx, layoutScene(ctx, this.root, this.stage));
    this.root.dataset.phase = v.phase;
    this.root.setAttribute('aria-label', v.message ? spokenText(v.message.text) : S.aria.trade);
    const g = this.g;
    g.imageSmoothingEnabled = false;
    // The upper screen's row 0 and the lower one's on this one.
    const upper = Math.round((v.rise - 1) * H);
    const lower = upper + H;
    this.fill('#000');
    if (v.phase === 'flyby' || v.phase === 'arrive') {
      for (const [n, y] of [upper, lower].entries()) if (!this.cell(`trade/sky_${v.background}`, n, 0, y)) this.fill('#5868c8', 1, y);
      if (v.rise > 0 && v.rise < 1) this.joinSkies(`trade/sky_${v.background}`, lower);
    } else if (v.phase === 'wormhole' && !this.cell('trade/wormhole', 0, 0, 0)) this.fill('#404048');
    if (v.ds) this.drawDs(v, v.ds, upper, lower);
    if (v.disc && !this.cell('trade/ball', DISC.cell, DISC.x, DISC.y)) {
      g.fillStyle = '#808080';
      g.beginPath();
      g.ellipse(DISC.x, DISC.y + 16, 40, 16, 0, 0, Math.PI * 2);
      g.fill();
    }
    const white = { color: WHITE, amount: capFlash(v.white / 16) * 16 };
    if (v.mon) this.drawMon(d, v[v.mon], MON.x, MON.y, { white, stand: true });
    if (v.pass) {
      this.drawMon(d, v.received, PASS.received, v.pass.received, { mirrored: v.received.mirrored });
      this.drawMon(d, v.sent, PASS.sent, v.pass.sent, {});
    }
    if (v.ball) this.drawBall(v.ball, v.phase !== 'send' && v.phase !== 'receive', white.amount / 16, v.ball.upper ? upper : lower);
    if (v.light && !this.cell('trade/ball', v.light.cell, v.light.x, v.light.y)) {
      g.fillStyle = 'rgb(255 240 160 / 0.6)';
      g.beginPath();
      g.arc(v.light.x, v.light.y, 16, 0, Math.PI * 2);
      g.fill();
    }
    if (v.fade) this.fill(v.fade.color === 'white' ? '#fff' : '#000', v.fade.color === 'white' ? capFlash(v.fade.level / 16) : v.fade.level / 16);
    this.drawMessage(d, v);
    return this.root;
  }

  /** The rows a screen shows of the DS and its beam of light, the rings under them on the lower screen. */
  private drawDs(v: TradeView, ds: NonNullable<TradeView['ds']>, upper: number, lower: number): void {
    const g = this.g;
    const sheet = this.art.sheet(`trade/tube_${v.background}`);
    const cell = sheet?.cells[ds.map === 'send' ? 0 : 1];
    const img = sheet && this.image(sheet.atlas);
    this.fill(TUBE_GREY);
    const rows = (top: number, at: number) => {
      if (!img || !cell) return;
      const { scale, centre } = ds;
      g.save();
      g.beginPath();
      g.rect(0, at, W, H);
      g.clip();
      // Row r of the picture is drawn at `centre` + (r − top − centre) / scale.
      const start = Math.floor((top + centre - centre * scale) / TUBE_ROWS) * TUBE_ROWS;
      for (let r = start; r < top + centre + (H - centre) * scale; r += TUBE_ROWS)
        g.drawImage(img, cell.x, cell.y, cell.w, cell.h, (W / 2) * (1 - 1 / scale), at + centre + (r - top - centre) / scale, W / scale, TUBE_ROWS / scale);
      g.restore();
    };
    rows(ds.y, lower);
    if (v.rise) rows(ds.y - TUBE_UPPER, upper);
    if (ds.lit.length) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = capFlash(RING_LIGHT);
      for (const n of ds.lit)
        if (!this.cell('trade/rings', n, 0, lower - ds.ringsY)) {
          g.strokeStyle = '#fff';
          g.lineWidth = 6;
          g.beginPath();
          g.arc(W / 2, lower - ds.ringsY + 128, n * 8, 0, Math.PI * 2);
          g.stroke();
        }
      g.restore();
    }
    for (const b of ds.beams) for (const half of [0, 1]) this.cell('trade/beams', half, b.x, upper + b.y + half * BEAM_HALF);
  }

  private drawMon(d: DrawContext, m: TradeView['sent'], x: number, y: number, look: { white?: { color: number; amount: number }; stand?: boolean; mirrored?: boolean }): void {
    const sprites = d.registries.pokemonSprites.get(m.species);
    const form = sprites?.forms[m.form] ?? sprites?.forms[0];
    if (!form) {
      this.g.fillStyle = '#d06048';
      this.g.fillRect(x - 24, y - 24, 48, 48);
      return;
    }
    const img = this.image(m.shiny ? form.shinyAtlas : form.atlas);
    if (!img) return;
    const face = (m.female && form.frontFemale) || form.front;
    drawFront(this.g, img, face.y, { x, y: y + (look.stand ? face.yOffset : 0), k: 1 }, { entrance: m.entrance, mirrored: !!look.mirrored, ...(look.white ? { fade: look.white } : {}) });
  }

  private drawBall(b: NonNullable<TradeView['ball']>, edged: boolean, white: number, top: number): void {
    const g = this.g;
    g.save();
    g.beginPath();
    g.rect(0, top, W, H);
    g.clip();
    g.globalAlpha = b.alpha;
    // The DS marks a solid shape's edge (G3X_SetEdgeColorTable); a see-through one has none.
    if (this.ball) {
      const picture = this.ball.picture(b, edged && b.alpha === 1, white);
      if (picture) g.drawImage(picture, 0, top);
    } else {
      g.fillStyle = white ? '#fff' : '#e04040';
      g.beginPath();
      g.arc(b.screen.x, top + b.screen.y, b.screen.r, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  private message: string | null = null;
  private messageScale = 0;

  private drawMessage(d: DrawContext, v: TradeView): void {
    const text = v.message?.text ?? null;
    if (text === this.message && d.scale === this.messageScale) return;
    this.message = text;
    this.messageScale = d.scale;
    this.boxes.replaceChildren();
    if (!v.message) return;
    const box = messageBox(d, v.message);
    box.classList.add('ds-scene-message');
    place(box, MESSAGE);
    this.boxes.append(box);
  }

  dispose(): void {
    this.ball?.dispose();
    this.images.clear();
    this.last = null;
    this.canvas.width = this.canvas.height = 0;
  }
}

const scenes = new WeakMap<Art, TradeCanvas>();

export function trade(ctx: DrawContext, v: TradeView): HTMLElement {
  let scene = scenes.get(ctx.art);
  if (!scene) scenes.set(ctx.art, (scene = new TradeCanvas(ctx.art, ctx.registries)));
  return scene.draw(ctx, v);
}

/** Disposes the trade scene's dedicated WebGL context once the trade UI has closed. */
export function disposeTrade(art: Art): void {
  const scene = scenes.get(art);
  if (!scene) return;
  scene.dispose();
  scenes.delete(art);
}
