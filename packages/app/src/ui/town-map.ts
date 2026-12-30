/**
 * The Town Map (contracts `TownMapView`; packages/menus town-map.ts owns the cursor and the timing): the DS's top screen,
 * 256×192, on a canvas at a whole number of device pixels per DS pixel, and what the DS's bottom screen says of the place
 * under the cursor as a panel of the same board, beside the map or below it (`mapLayout`): its signpost (the ROM's board
 * and picture) with its name, and its descriptions. A map on a wall has no panel and is laid out as the other DS screen
 * scenes (evolution.ts `layoutScene`). The map, back to front: the top screen (`town_map/screen`), the found hidden places'
 * patches, the fly location blocks, the dot of the recent route, the player icon, the cursor (its NANR at twice the speed, as
 * Sprite_SetAnimSpeed(…, 2)), the circle wipe; then the name window's text in the game font at its DS places
 * ("Fly to where?" at (24, 174), the hovered name at (146, 174); outside the fly mode the name alone, centred). Each unlocked block is a tap target (`town:<i>`),
 * 16 DS px square around it.
 */
import { newGameRecord, type TownMap, type TownMapView, type Ui2dSheet } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import type { DrawContext } from './apps.ts';
import type { Art } from './art.ts';
import { el } from './core.ts';
import { layoutScene, place, sceneContext } from './evolution.ts';
import { panelScale } from '../battle/scene.ts';
import './evolution.css';
import { hgssPlayerIcon } from '../player-picture.ts';
import { S } from '../strings/index.ts';

const W = 256;
const H = 192;
/** The name window's text (graphics.c PrintLocationName: window at tile (3, 21), y 6; the name at x 15 tiles + 2). */
const PROMPT = { x: 24, y: 174, w: 120, h: 16 };
const NAME = { x: 146, y: 174, w: 110, h: 16 };
/** Outside the fly mode the name is centred in the window (26 tiles from tile 3). */
const CENTRED = { x: 24, w: 208 };
/** The panel, DS px: the DS's description window (28×16 tiles, eight lines) under a signpost, and their margins. */
const PANEL = { w: 238, h: 196 };
/**
 * Where that panel's text would come out small (a phone held sideways), its lines are wrapped anew for a taller or a wider
 * panel, whichever leaves the map and the text larger: the longest descriptions of the game, and a line to spare.
 */
const SMALL_PANELS: readonly PanelSize[] = [{ w: 172, h: 228 }, { w: 326, h: 148 }];
/** Text under this scale (CSS px per DS px) is small. */
const SMALL = 1.25;
/** The panel's text is at least this much of the map's scale, so it stays legible next to it. */
const PANEL_SHARE = 0.6;
/** The window's room around it, and its smallest map scale (CSS px per DS px); below that the board fills the view. */
const WINDOW = { margin: 16, scale: 3 };

interface PanelSize {
  w: number;
  h: number;
}

export interface MapLayout {
  /** CSS px per DS px of the map and of the panel. */
  k: number;
  c: number;
  /** The panel is beside the map, not below it. */
  beside: boolean;
  /** The panel's DS px (at least: it is as high as a map beside it, as wide as one above it). */
  panel: PanelSize;
}

/** The largest map (at most `max`) with its panel in width × height, both at whole device pixels: beside or below, whichever leaves the map larger. */
export function mapLayout(width: number, height: number, dpr: number, max = Infinity): MapLayout {
  const whole = (scale: number) => Math.floor(scale * dpr + 1e-6);
  const most = whole(Math.min(max, width / W, height / H));
  /** The larger text of beside and below, with the map at `n` device px per DS px. */
  const at = (n: number, panel: PanelSize): MapLayout | undefined => {
    const k = n / dpr;
    const fits = [
      { beside: true, c: whole(Math.min(k, (width - W * k) / panel.w, height / panel.h)) },
      { beside: false, c: whole(Math.min(k, width / panel.w, (height - H * k) / panel.h)) },
    ].filter((f) => f.c >= n * PANEL_SHARE);
    const best = fits.sort((a, b) => b.c - a.c)[0];
    return best && { k, c: best.c / dpr, beside: best.beside, panel };
  };
  const maps = Array.from({ length: Math.max(0, most) }, (_, i) => most - i);
  const own = maps.flatMap((n) => at(n, PANEL) ?? [])[0];
  if (own && own.c >= SMALL) return own;
  const small = maps.flatMap((n) => SMALL_PANELS.flatMap((p) => at(n, p) ?? []));
  const best = [...(own ? [own] : []), ...small].sort((a, b) => b.c - a.c || b.k - a.k)[0];
  // Smaller than any supported view: one device pixel each.
  return best ?? { k: 1 / dpr, c: 1 / dpr, beside: width > height, panel: PANEL };
}

/** A block's tap area: 16 DS px square around its position. */
const HIT = 16;

type Img = HTMLImageElement;

class TownMapScene {
  readonly root = el('section', 'ds-scene town-map-scene');
  private readonly stage = el('div', 'ds-scene-stage');
  private readonly canvas = document.createElement('canvas');
  private readonly boxes = el('div', 'ds-scene-boxes');
  private readonly board = el('div', 'town-map-board');
  private readonly panel = el('div', 'town-map-panel');
  private readonly g: CanvasRenderingContext2D;
  private readonly images = new Map<string, Img | null>();
  private boxesKey = '';
  private panelKey = '';
  /** The panel is not as wide as the DS's description window, so its lines are not the DS's. */
  private rewrap = false;
  private last: { d: DrawContext; v: TownMapView } | null = null;

  constructor(private readonly art: Art) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.canvas.className = 'ds-scene-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.g = this.canvas.getContext('2d')!;
    this.stage.append(this.canvas, this.boxes);
    this.board.append(this.stage, this.panel);
    this.root.append(this.board);
    this.root.setAttribute('aria-label', S.aria.townMap);
  }

  /** Sizes the board; returns the map's and the panel's CSS px per DS px. */
  private layout(ctx: DrawContext, v: TownMapView): { k: number; c: number } {
    this.panel.hidden = v.mode === 'wall';
    if (v.mode === 'wall') {
      const k = layoutScene(ctx, this.root, this.stage);
      this.board.style.setProperty('--k', `${k}px`);
      return { k, c: k };
    }
    const size = ctx.size ?? { width: innerWidth, height: innerHeight };
    const dpr = devicePixelRatio || 1;
    const max = panelScale(size.width, size.height, ctx.compact);
    const framed = max ? mapLayout(size.width - 2 * WINDOW.margin, size.height - 2 * WINDOW.margin, dpr, max) : null;
    const isWindow = framed !== null && framed.k >= WINDOW.scale;
    const { k, c, beside, panel } = isWindow ? framed : mapLayout(size.width, size.height, dpr);
    this.root.classList.toggle('is-window', isWindow);
    this.board.classList.toggle('is-beside', beside);
    this.stage.style.width = `${W * k}px`;
    this.stage.style.height = `${H * k}px`;
    this.board.style.setProperty('--k', `${k}px`);
    this.stage.style.setProperty('--dot', `${k}px`);
    this.panel.style.setProperty('--dot', `${c}px`);
    this.panel.style.width = `${beside ? panel.w * c : Math.max(W * k, panel.w * c)}px`;
    this.panel.style.height = `${beside ? Math.max(H * k, panel.h * c) : panel.h * c}px`;
    this.rewrap = panel !== PANEL;
    return { k, c };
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

  /** Draws cell `cell` of a sheet with its origin at (x, y) (nothing while its atlas loads). */
  private cell(sheet: Pick<Ui2dSheet, 'atlas' | 'cells'> | undefined, cell: number, x: number, y: number): void {
    const c = sheet?.cells[cell];
    const img = sheet && c ? this.image(sheet.atlas) : null;
    if (!img || !c) return;
    this.g.drawImage(img, c.x, c.y, c.w, c.h, Math.trunc(x) - c.ox, Math.trunc(y) - c.oy, c.w, c.h);
  }

  draw(ctx: DrawContext, v: TownMapView): void {
    this.last = { d: ctx, v };
    const { k, c } = this.layout(ctx, v);
    const d = sceneContext(ctx, k);
    const g = this.g;
    g.imageSmoothingEnabled = false;
    g.globalAlpha = 1;
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    const map = newGameRecord(d.registries).townMap;
    const path = (id: Id) => id.slice(id.indexOf(':') + 'ui2d/'.length + 1);
    if (!map) throw new Error('ui: the Town Map without NewGame.townMap');
    this.cell(this.art.sheet(path(map.screen)), 0, 0, 0);
    if (v.mode !== 'fly') this.cell(this.art.sheet(path(map.noArrow.patch)), 0, map.noArrow.x, map.noArrow.y);
    for (const i of v.hidden) {
      const h = map.hidden[i]!;
      this.cell(this.art.sheet(path(h.patch)), 0, h.x, h.y);
    }
    for (const b of v.blocks) this.cell(this.art.sheet(path(map.blocks[b.palette - 5]!)), b.shape, b.x, b.y);
    if (v.dot) this.cell(this.art.sheet(path(map.dot)), 0, v.dot.x, v.dot.y);
    if (v.player?.hgssLook) {
      const { atlas, cell } = hgssPlayerIcon(d.registries, v.player.gender, 'head');
      this.cell({ atlas, cells: [cell] }, 0, v.player.x, v.player.y);
    } else if (v.player) {
      // Both heads from Dawn's sheet: it has each in its own colours (TownMap CreateSprites' palettes 1 and 0), where the
      // importer's `player_male` counts Lucas's palette twice.
      this.cell(this.art.sheet(path(map.player.female)), v.player.gender === 'male' ? 0 : 1, v.player.x, v.player.y);
    }
    const cursor = this.art.sheet(path(map.cursor));
    this.cell(cursor, cursorCell(cursor, v.tick), v.cursor.x, v.cursor.y);
    if (v.fade) wipe(g, v.fade);
    // What stands on the map goes with it under the circle.
    this.boxes.style.clipPath = v.fade ? `circle(calc(var(--k) * ${circle(v.fade)}) at 50% 50%)` : '';
    this.drawBoxes(d, v);
    this.panel.style.opacity = String(1 - v.fade / 16);
    if (v.mode !== 'wall') this.drawPanel(sceneContext(ctx, c), v.details, map.signs);
  }

  private drawPanel(d: DrawContext, details: TownMapView['details'], signs: TownMap['signs']): void {
    const key = JSON.stringify([details, d.scale, this.rewrap]);
    if (key === this.panelKey) return;
    this.panelKey = key;
    if (!details) return this.panel.replaceChildren();
    const path = (id: Id) => id.slice(id.indexOf(':') + 'ui2d/'.length + 1);
    const { sign } = details;
    const board = path(signs[sign.kind]);
    const { fg, shadow } = this.art.sheet(board)!.textColors![0]!;
    const post = el('div', 'town-map-sign');
    this.art.frame(post, board);
    if (sign.kind !== 'landmark') post.append(this.art.cells(path(signs.pictures[sign.kind]), [sign.picture], d.scale)!);
    post.append(d.text(details.name, [fg, shadow]));
    this.panel.replaceChildren(post, ...[details.area, details.landmark].flatMap((t) => (t === null ? [] : [el('div', 'town-map-about', d.flow(t, !this.rewrap, [fg, shadow]))])));
  }

  private drawBoxes(d: DrawContext, v: TownMapView): void {
    const key = JSON.stringify([v.mode, v.name, v.blocks.filter((b) => b.unlocked).map((b) => [b.location, b.x, b.y]), d.scale]);
    if (key === this.boxesKey) return;
    this.boxesKey = key;
    const parts: HTMLElement[] = [];
    const label = (text: string, r: typeof PROMPT, className: string) => {
      const e = el('div', `town-map-text ${className}`, d.text(text, 'ink'));
      place(e, r);
      parts.push(e);
    };
    if (v.mode === 'fly') label(v.prompt, PROMPT, 'town-map-prompt');
    if (v.name) label(v.name, v.mode === 'fly' ? NAME : { ...NAME, x: CENTRED.x + Math.trunc((CENTRED.w - d.measure(v.name)) / 2) }, 'town-map-name');
    for (const b of v.blocks) {
      if (!b.unlocked) continue;
      const button = el('button', 'town-map-town');
      button.type = 'button';
      // Keys move the map's own cursor (A flies): the blocks are for pointers and touch, not browser focus.
      button.tabIndex = -1;
      button.dataset.tap = `town:${b.location}`;
      button.setAttribute('aria-label', S.aria.flyTo(d.registries.zones.get(newGameRecord(d.registries).townMap!.locations[b.location]!.zone)?.name ?? null));
      button.addEventListener('click', () => d.tap(`town:${b.location}`));
      place(button, { x: b.x - HIT / 2, y: b.y - HIT / 2, w: HIT, h: HIT });
      parts.push(button);
    }
    this.boxes.replaceChildren(...parts);
  }
}

/** The cursor's animation 0 at twice its speed, from the view's tick (frames are 30 Hz ticks). */
function cursorCell(sheet: Ui2dSheet | undefined, tick: number): number {
  const frames = sheet?.animations?.[0]?.frames;
  if (!frames?.length) return 0;
  const total = frames.reduce((n, f) => n + f.ticks, 0);
  let t = (tick * 2) % total;
  for (const f of frames) {
    if (t < f.ticks) return f.cell;
    t -= f.ticks;
  }
  return frames[0]!.cell;
}

/** Its radius, in DS px. */
const circle = (fade: number): number => Math.hypot(W / 2, H / 2) * (1 - fade / 16);

/** The circle wipe (FADE_TYPE_CIRCLE_IN / _OUT): black outside a circle about the centre that shrinks with `fade`. */
function wipe(g: CanvasRenderingContext2D, fade: number): void {
  g.save();
  g.fillStyle = '#000';
  g.beginPath();
  g.rect(0, 0, W, H);
  g.arc(W / 2, H / 2, circle(fade), 0, Math.PI * 2, true);
  g.fill('evenodd');
  g.restore();
}

const scenes = new WeakMap<Art, TownMapScene>();

/** The scene's root, redrawn in place. */
export function townMap(d: DrawContext, v: TownMapView): HTMLElement {
  let scene = scenes.get(d.art);
  if (!scene || !scene.root.isConnected) scenes.set(d.art, (scene = new TownMapScene(d.art)));
  scene.draw(d, v);
  return scene.root;
}
