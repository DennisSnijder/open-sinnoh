/**
 * Rowan's intro, Oak's (`OakIntroView`: HeartGold's, the same scene with Marill's sprite and no touch screen) and the
 * setup before them (contracts `RowanIntroView`; packages/menus rowan-intro.ts, oak-intro.ts and
 * title/setup.ts own the timing): one 256×192 DS screen on a canvas at a whole number of device pixels per DS
 * pixel, as large as fits but at most `MAX_SCALE` CSS px per DS pixel, centred on black (full width on phones).
 * The message box, the choice windows (the ROM's frames) and ADVENTURE INFO's text are DOM at their DS places;
 * the Poké Ball's button and the two avatars are tap targets. Back to front (decomp RowanIntro_InitGraphics): the
 * backdrop (BG3), the people (BG1, BG2) at their opacity, the flash toward white, the Pokémon (BG2, not flashed),
 * then the master brightness over everything. Packs without the art (the fixture) get plain stand-ins.
 */
import type { OakIntroView, RowanIntroView, Ui2dSheet } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { readsAreNoisy, steady } from '@opensinnoh/render/canvas-reads';
import { capFlash } from '@opensinnoh/render/flash';
import { uiScales } from '../layout.ts';
import { drawApp, framed, messageBox, stop, type DrawContext } from './apps.ts';
import { runOn, type Art } from './art.ts';
import { el } from './core.ts';
import { MESSAGE, place, sceneContext } from './evolution.ts';
import './evolution.css';
import { S } from '../strings/index.ts';

const W = 256;
const H = 192;
/** CSS px per DS px at most (a 1024×768 screen): big screens get the scene centred, not stretched. */
export const MAX_SCALE = 4;
const PICTURE = 80;
/** RowanIntro_WasPokeballOpened: a touch within 16 px of (128, 100). */
const BALL_BUTTON = { x: 112, y: 84, w: 32, h: 32 };
/** Stand-in people (no `intro/people` sheet): where the DS pictures stand. */
const STAND_IN = { x: 100, y: 24, w: 56, h: 112 };
/** The menu question's window (packages/menus `LOOK`; the look's is as wide), in DS px; and its distance to the view's edge, in CSS px. */
const MENU = { w: 88, h: 48 };
const EDGE = 8;
type Rect = NonNullable<RowanIntroView['menu']>['rect'];

const rgb555 = (c: number) => `rgb(${[c & 31, (c >> 5) & 31, (c >> 10) & 31].map((v) => Math.round((v * 255) / 31)).join(' ')})`;

/** Whole device pixels per DS pixel, capped. */
export function introScale(width: number, height: number, dpr: number): number {
  return Math.max(1, Math.min(Math.floor(Math.min(width / W, height / H) * dpr), MAX_SCALE * dpr)) / dpr;
}

/**
 * The backdrop's edge colour per row (read at runtime, so nothing of the ROM is stored): the colour the screen's
 * backdrop runs on with past its sides. The picture itself is drawn on the stage (ADVENTURE INFO's backdrop has a
 * box in its middle); a row whose two edge pixels differ fails loudly, as it could not run on past the screen
 * (not in a browser that changes what a canvas reads back: there the art is not at fault).
 */
function bandRows(img: HTMLImageElement, c: Ui2dSheet['cells'][number]): string[] {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = c.h;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, c.x, c.y, 1, c.h, 0, 0, 1, c.h);
  g.drawImage(img, c.x + c.w - 1, c.y, 1, c.h, 1, 0, 1, c.h);
  const px = steady(g.getImageData(0, 0, 2, c.h)).data;
  const rows: string[] = [];
  for (let y = 0; y < c.h; y++) {
    const [l, r] = [y * 8, y * 8 + 4].map((i) => `rgb(${px[i]} ${px[i + 1]} ${px[i + 2]})`);
    if (!readsAreNoisy() && (px[y * 8 + 3] !== 255 || px[y * 8 + 7] !== 255 || l !== r)) throw new Error(`ui: the intro backdrop's row ${y} has edges ${l} and ${r}, not one opaque colour`);
    rows.push(l!);
  }
  return rows;
}

/**
 * The rows as a viewport-wide gradient lined up with the screen (its top `y0` px down, `k` px per DS px): each row
 * exactly where the screen shows it, the top row's colour above and the bottom row's below, so the screen's
 * backdrop runs on to every edge with no seam.
 */
function bandGradient(rows: string[], y0: number, k: number): string {
  const stops = [`${rows[0]} 0 ${y0}px`];
  for (let y = 0, start = 0; y < rows.length; y++) {
    if (y + 1 < rows.length && rows[y + 1] === rows[y]) continue;
    stops.push(`${rows[y]} ${y0 + start * k}px ${y0 + (y + 1) * k}px`);
    start = y + 1;
  }
  stops.push(`${rows.at(-1)} ${y0 + rows.length * k}px 100%`);
  return `linear-gradient(${stops.join(', ')})`;
}

class IntroScene {
  readonly root = el('section', 'ds-scene intro-scene');
  private readonly stage = el('div', 'ds-scene-stage');
  private readonly canvas = document.createElement('canvas');
  private readonly boxes = el('div', 'ds-scene-boxes');
  private readonly shade = el('div', 'intro-shade');
  private readonly g: CanvasRenderingContext2D;
  private readonly images = new Map<string, HTMLImageElement | null>();
  private readonly scratch = document.createElement('canvas');
  private readonly flash = el('div', 'intro-flash');
  /** Rowan's party page: looked at only, so nothing on it takes the keyboard or a touch. */
  private readonly page = el('div', 'intro-page');
  private pageKey = '';
  private readonly bands = new Map<string, string[]>();
  private boxesKey = '';
  /** The choice window drawn: it stays while the box beside it prints, so the focus on it does too. */
  private menu: { key: string; el: HTMLElement } | null = null;
  private last: { d: DrawContext; v: IntroView } | null = null;

  constructor(private readonly art: Art) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.canvas.className = 'ds-scene-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.g = this.canvas.getContext('2d')!;
    this.scratch.width = PICTURE;
    this.scratch.height = PICTURE;
    this.shade.setAttribute('aria-hidden', 'true');
    this.flash.setAttribute('aria-hidden', 'true');
    this.stage.append(this.canvas, this.boxes);
    // Behind the stage: the backdrop's bands and their flash fill the viewport; the shade fades everything.
    this.page.inert = true;
    this.page.hidden = true;
    this.root.append(this.flash, this.page, this.stage, this.shade);
  }

  private image(ref: string): HTMLImageElement | null {
    if (this.images.has(ref)) return this.images.get(ref)!;
    this.images.set(ref, null);
    void this.art.image(ref as Id).then((img) => {
      this.images.set(ref, img);
      if (this.last && this.root.isConnected) this.draw(this.last.d, this.last.v);
    });
    return null;
  }

  /** A named cell of a sheet: its image and atlas rect, or null (no sheet, or not loaded yet). */
  private cell(path: string, name: string): { img: HTMLImageElement; c: Ui2dSheet['cells'][number] } | null | undefined {
    const sheet = this.art.sheet(path);
    if (!sheet) return undefined;
    const i = sheet.names?.indexOf(name) ?? -1;
    if (i < 0) throw new Error(`ui: ${path} has no cell ${name}`);
    const img = this.image(sheet.atlas);
    return img ? { img, c: sheet.cells[i]! } : null;
  }

  private drawCell(path: string, name: string, x: number, y: number): boolean {
    const got = this.cell(path, name);
    if (got) this.g.drawImage(got.img, got.c.x, got.c.y, got.c.w, got.c.h, x - got.c.ox, y - got.c.oy, got.c.w, got.c.h);
    return got !== undefined;
  }

  /** The viewport-wide gradient of a backdrop cell at the stage's place, once its art has loaded (null: the pack has none). */
  private gradient(path: string, name: string, k: number): string | null {
    const got = this.cell(path, name);
    if (!got) return null;
    if (!this.bands.has(name)) this.bands.set(name, bandRows(got.img, got.c));
    return bandGradient(this.bands.get(name)!, this.stage.offsetTop, k);
  }

  /** The room the scene has: the viewport inside the safe area. */
  private room(ctx: DrawContext): { width: number; height: number } {
    if (this.root.isConnected && this.root.clientWidth > 0) {
      const cs = getComputedStyle(this.root);
      const pad = (side: string) => parseFloat(cs.getPropertyValue(`padding-${side}`)) || 0;
      return { width: this.root.clientWidth - pad('left') - pad('right'), height: this.root.clientHeight - pad('top') - pad('bottom') };
    }
    return ctx.size ?? { width: innerWidth, height: innerHeight };
  }

  draw(ctx: DrawContext, v: IntroView): void {
    this.last = { d: ctx, v };
    const size = this.room(ctx);
    const show = v.app === 'rowan-intro' ? v.stage : undefined;
    // Over a place or a page the boxes are no larger than the game has them there (layout.ts `uiScales`).
    const fits = introScale(size.width, size.height, devicePixelRatio || 1);
    const k = show ? Math.min(ctx.unit, fits) : fits;
    this.stage.style.setProperty('--k', `${k}px`);
    this.stage.style.setProperty('--dot', `${k}px`);
    this.stage.style.width = `${W * k}px`;
    this.stage.style.height = `${H * k}px`;
    const d = sceneContext(ctx, k);
    const g = this.g;
    g.imageSmoothingEnabled = false;
    g.globalAlpha = 1;
    g.clearRect(0, 0, W, H);
    // The Poké Ball's screen (the DS's touch screen) runs on as the backdrops do. Packs without the art get a plain
    // stand-in colour, also viewport-wide.
    const touch = v.app === 'rowan-intro' && v.screen === 'touch';
    if (show) this.root.dataset.stage = show.kind;
    else delete this.root.dataset.stage;
    // The choice goes beside the message box where there is room, the two centred as one.
    const beside = !!show && size.width / k >= W + MENU.w;
    this.stage.style.marginRight = beside ? `${MENU.w * k}px` : '';
    const menu = show && v.menu ? this.menuPlace(v.menu.rect, beside, k) : null;
    this.drawPage(ctx, show?.kind === 'party' ? show : null, size, beside, k);
    const [path, name] = touch ? ['intro/ball', 'screen'] : ['intro/backdrops', show ? null : v.backdrop];
    const standIn = name && !this.art.sheet(path) ? (name === 'adventure' ? '#9cc8f0' : '#e8e0a8') : null;
    const bands = standIn ?? (name ? this.gradient(path, name, k) : null);
    this.root.style.background = bands ?? '';
    if (touch) {
      if (!this.drawCell('intro/ball', 'screen', 0, 0)) this.standInBall();
      if (v.ball && this.art.sheet('intro/ball')) this.drawCell('intro/ball', v.ball, 0, 0);
    } else {
      if (name && !standIn) this.drawCell('intro/backdrops', name, 0, 0);
      for (const l of v.layers) {
        g.globalAlpha = l.alpha / 16;
        if (!this.drawCell('intro/people', l.cell, l.x, l.y)) {
          g.fillStyle = l.cell.startsWith('girl') ? '#d06070' : l.cell.startsWith('boy') ? '#4070c0' : l.cell === 'rival' ? '#e0a030' : '#606878';
          const shrink = /-shrink-(\d)/.exec(l.cell);
          const s = shrink ? 1 - Number(shrink[1]) / 5 : 1;
          g.fillRect(l.x + STAND_IN.x + (STAND_IN.w * (1 - s)) / 2, l.y + STAND_IN.y + STAND_IN.h * (1 - s), STAND_IN.w * s, STAND_IN.h * s);
        }
      }
      g.globalAlpha = 1;
    }
    // The flash whitens the backdrop (the page-wide bands and the canvas) and the people (the canvas), not the Pokémon.
    this.flash.style.opacity = bands ? String(capFlash(v.flash / 16)) : '0';
    if (v.flash) {
      g.globalAlpha = capFlash(v.flash / 16);
      g.fillStyle = '#fff';
      g.fillRect(0, 0, W, H);
      g.globalAlpha = 1;
    }
    if (v.app === 'rowan-intro' && v.pokemon) this.drawPokemon(d, v.pokemon);
    if (v.app === 'oak-intro' && v.marill) this.drawMarill(v.marill);
    this.shade.style.opacity = String(-v.brightness / 16);
    this.drawBoxes(d, v, menu);
  }

  /**
   * Where the choice stands beside a picture, on nothing worth seeing (DS px on the stage): at the message box's right
   * (`beside`); on a phone held sideways in the top left corner, over the d-pad; else on the box, where the intro has it.
   */
  private menuPlace(rect: Rect, beside: boolean, k: number): Rect {
    if (beside) return { ...rect, x: W, y: H - rect.h };
    if (!this.sideways()) return rect;
    const at = (px: number, stage: number) => (px - stage) / k;
    return { ...rect, x: at(this.notch() + EDGE, this.stage.offsetLeft), y: at(EDGE, this.stage.offsetTop) };
  }

  /** The touch controls stand at the view's sides (game-view.ts `placeTitle`). */
  private sideways(): boolean {
    return this.root.closest<HTMLElement>('[data-controls]')?.dataset.controls === 'side';
  }

  private notch(): number {
    return parseFloat(getComputedStyle(this.root).getPropertyValue('--notch-left')) || 0;
  }

  /**
   * The party page as the game's menus draw it (ui/index.ts), in the menu style shown, in the room the message box and the
   * choice leave: over the town, but on a phone held upright, where a page is the whole screen.
   */
  private drawPage(ctx: DrawContext, stage: Extract<NonNullable<RowanIntroView['stage']>, { kind: 'party' }> | null, room: { width: number; height: number }, beside: boolean, k: number): void {
    this.page.hidden = !stage;
    if (!stage) {
      this.page.replaceChildren();
      this.pageKey = '';
      return;
    }
    // The room is measured inside the touch controls' columns; the corner's choice reaches past the left one.
    const inset = !beside && this.sideways() ? this.notch() + MENU.w * k + 2 * EDGE : 0;
    const box = (MESSAGE.h + (beside || inset ? 0 : MENU.h)) * k;
    const size = { width: inset ? this.root.clientWidth - inset - (this.root.clientWidth - room.width) / 2 : room.width, height: room.height - box };
    const key = JSON.stringify([stage.modern, size, ctx.compact, ctx.scale]);
    if (key === this.pageKey) return;
    this.pageKey = key;
    this.root.style.setProperty('--box', `${box}px`);
    if (inset) this.page.style.setProperty('--room-left', `${inset}px`);
    else this.page.style.removeProperty('--room-left');
    const { unit } = uiScales(size.width, size.height, devicePixelRatio || 1, ctx.compact);
    const { kind, root } = drawApp({ ...ctx, unit, size, modern: stage.modern, tap: () => {} }, stage.party);
    root.classList.add('ui-screen');
    const frame = el('div', `ui-frame ui-${kind}`, root);
    frame.style.setProperty('--dot', `${ctx.scale}px`);
    frame.style.setProperty('--unit', `${unit}px`);
    const scrim = el('div', `ui-scrim${ctx.compact ? ' opaque' : ''}`);
    const { backdrop } = root.dataset;
    if (backdrop && ctx.compact) void this.art.edgeColors(backdrop).then((colors) => scrim.isConnected && (scrim.style.background = runOn(colors, root.offsetTop, root.offsetHeight)));
    this.page.replaceChildren(scrim, frame);
  }

  private drawPokemon(d: DrawContext, p: NonNullable<RowanIntroView['pokemon']>): void {
    const form = d.registries.pokemonSprites.get(p.species)?.forms[0];
    const img = form ? this.image(form.atlas) : null;
    if (!form || !img) return;
    const c = this.scratch.getContext('2d')!;
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.clearRect(0, 0, PICTURE, PICTURE);
    c.drawImage(img, 0, form.front.y, PICTURE, PICTURE, 0, 0, PICTURE, PICTURE);
    if (p.tint.level) {
      c.globalCompositeOperation = 'source-atop';
      c.globalAlpha = p.tint.level / 16;
      c.fillStyle = rgb555(p.tint.color);
      c.fillRect(0, 0, PICTURE, PICTURE);
    }
    this.g.globalAlpha = p.alpha / 16;
    this.g.drawImage(this.scratch, p.x, p.y);
    this.g.globalAlpha = 1;
  }

  /** Marill's sprite: its animation frame's cell at the sprite's place (moved, scaled and turned about its origin), whitened. */
  private drawMarill(m: NonNullable<OakIntroView['marill']>): void {
    const sheet = this.art.sheet('intro/marill');
    const f = sheet?.animations?.[m.anim]?.frames[m.frame];
    if (!sheet || !f) throw new Error(`ui: intro/marill has no animation ${m.anim} frame ${m.frame}`);
    const img = this.image(sheet.atlas);
    if (!img) return;
    const c = sheet.cells[f.cell]!;
    const g = this.g;
    const s = this.scratch;
    if (s.width < c.w || s.height < c.h) [s.width, s.height] = [Math.max(s.width, c.w), Math.max(s.height, c.h)];
    const sc = s.getContext('2d')!;
    sc.globalCompositeOperation = 'source-over';
    sc.globalAlpha = 1;
    sc.clearRect(0, 0, s.width, s.height);
    sc.drawImage(img, c.x, c.y, c.w, c.h, 0, 0, c.w, c.h);
    if (m.white) {
      sc.globalCompositeOperation = 'source-atop';
      sc.globalAlpha = m.white / 16;
      sc.fillStyle = '#fff';
      sc.fillRect(0, 0, c.w, c.h);
    }
    g.save();
    g.globalAlpha = m.alpha / 16;
    g.translate(m.x + (f.dx ?? 0), m.y + (f.dy ?? 0));
    if (f.rotation) g.rotate(f.rotation * 2 * Math.PI);
    g.scale(f.scaleX ?? 1, f.scaleY ?? 1);
    g.drawImage(s, 0, 0, c.w, c.h, -c.ox, -c.oy, c.w, c.h);
    g.restore();
  }

  private standInBall(): void {
    const g = this.g;
    g.fillStyle = '#e8e0a8';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#605850';
    g.beginPath();
    g.arc(128, 100, 84, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#e06060';
    g.beginPath();
    g.arc(128, 100, 78, Math.PI, 0);
    g.fill();
    g.fillStyle = '#f8f8f8';
    g.beginPath();
    g.arc(128, 100, 78, 0, Math.PI);
    g.fill();
    g.fillStyle = '#d8e8f8';
    g.beginPath();
    g.arc(128, 100, 16, 0, Math.PI * 2);
    g.fill();
  }

  /** `at`: where the choice stands over a picture. */
  private drawBoxes(d: DrawContext, v: IntroView, at: Rect | null): void {
    const ball = v.app === 'rowan-intro' && v.screen === 'touch' && v.ball !== null;
    const figures = v.app === 'rowan-intro' && !!v.figures;
    const key = JSON.stringify([v.message, v.menu, at, v.block, ball, v.gender, v.gender || figures ? v.layers.map((l) => [l.cell, l.x]) : null, d.scale, d.frame]);
    if (key === this.boxesKey) return;
    this.boxesKey = key;
    const parts: HTMLElement[] = [];
    if (v.block) {
      const block = el('div', 'intro-block', d.flow(v.block.text, true, 'ink'));
      place(block, { x: 32, y: v.block.y, w: 192, h: H - v.block.y });
      block.style.opacity = String(v.block.alpha / 16);
      if (v.block.waiting) {
        block.setAttribute('role', 'button');
        block.dataset.tap = 'next';
        block.addEventListener('click', () => d.tap('next'));
      }
      parts.push(block);
    }
    if (ball) {
      const button = el('button', 'intro-ball');
      button.type = 'button';
      button.dataset.tap = 'ball';
      button.setAttribute('aria-label', S.aria.ballButton);
      button.addEventListener('click', () => d.tap('ball'));
      place(button, BALL_BUTTON);
      parts.push(button);
    }
    if (v.gender || figures) {
      for (const l of v.layers) {
        const kind = l.cell.startsWith('boy') || l.cell.startsWith('ethan') ? 'boy' : 'girl';
        const cell = this.art.sheet('intro/people');
        const c = cell?.cells[cell.names!.indexOf(l.cell)];
        const rect = c ? { x: l.x - c.ox, y: l.y - c.oy, w: c.w, h: c.h } : { x: l.x + STAND_IN.x, y: l.y + STAND_IN.y, w: STAND_IN.w, h: STAND_IN.h };
        const b = el('button', 'intro-avatar');
        b.type = 'button';
        b.dataset.tap = kind;
        b.setAttribute('aria-label', kind === 'boy' ? S.aria.boy : S.aria.girl);
        if (v.gender) b.setAttribute('aria-pressed', String((v.gender === 'male') === (kind === 'boy')));
        b.addEventListener('click', () => d.tap(kind));
        place(b, rect);
        parts.push(b);
      }
    }
    if (v.message) {
      const box = messageBox(d, v.message);
      // The choice says these words itself.
      if (v.menu && 'about' in v.menu) box.removeAttribute('aria-live');
      box.classList.add('ds-scene-message');
      place(box, MESSAGE);
      parts.push(box);
    }
    const menuKey = JSON.stringify([v.menu, at, d.scale]);
    if (!v.menu) this.menu = null;
    else if (this.menu?.key !== menuKey) {
      const el = framed(d, 'intro-menu', ...v.menu.entries.map((e, i) => stop(d, `menu:${i}`, [d.text(e)], 'choice', v.menu!.cursor === i)));
      place(el, at ?? v.menu.rect);
      if ('about' in v.menu && v.menu.about) el.querySelector('.is-cursor')!.setAttribute('aria-description', v.menu.about.replace(/\s*\n\s*/g, ' '));
      this.menu = { key: menuKey, el };
    }
    const menu = this.menu?.el;
    for (const e of [...this.boxes.children]) if (e !== menu) e.remove();
    this.boxes.prepend(...parts);
    if (menu && menu.parentElement !== this.boxes) {
      this.boxes.append(menu);
      // Keyboard focus follows the cursor, so a screen reader reads the entry the keys are on.
      menu.querySelector<HTMLElement>('.is-cursor')?.focus({ preventScroll: true });
    }
  }
}

const scenes = new WeakMap<Art, IntroScene>();

type IntroView = RowanIntroView | OakIntroView;

/** The scene's root, redrawn in place (Rowan's or Oak's intro). */
export function rowanIntro(d: DrawContext, v: IntroView): HTMLElement {
  let scene = scenes.get(d.art);
  if (!scene || !scene.root.isConnected) scenes.set(d.art, (scene = new IntroScene(d.art)));
  scene.draw(d, v);
  return scene.root;
}
