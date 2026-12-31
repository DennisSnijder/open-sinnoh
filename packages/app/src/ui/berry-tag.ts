/**
 * A berry's tag (contracts `BerryTagView`; decomp applications/berry_tag.c), one DS screen (`berry_tag/main`): the text at
 * its windows, the berry's picture (the cooking's, the same art) and the graph of its flavours; a phone in portrait gets the
 * same parts under each other (`tall`). A tap closes it, as on the DS; the arrows read the pocket's previous and next berry.
 * The Modern drawing is modern-berry-tag.ts.
 */
import type { BerryTagView } from '@opensinnoh/contracts';
import type { DrawContext } from './apps.ts';
import type { Piece } from './art.ts';
import { at, atTiles, board, boardContext, DS_HEIGHT, DS_WIDTH } from './board.ts';
import { el } from './core.ts';
import type { Palette } from './pixel-font.ts';
import { bgPicture, sprite, tapButton } from './sprites.ts';
import { language, S } from '../strings/index.ts';
import './berry-tag.css';

/** The windows (sBerryTagWindowTemplates), in tiles: the flavours spicy, dry, sweet, bitter, sour. */
const WINDOWS = {
  title: [1, 0, 12, 2],
  name: [1, 3, 14, 2],
  sizeLabel: [2, 13, 6, 2],
  size: [8, 13, 6, 2],
  firmLabel: [2, 15, 6, 2],
  firm: [8, 15, 15, 2],
  description: [2, 17, 28, 6],
} as const;
/**
 * The flavours' windows and plates on the picture, and how far the graph stands from the other games' place: the Japanese
 * game has narrower plates and the graph 8 px on (its own templates and sGraphRectBounds).
 */
const FLAVORS = {
  windows: [[18, 1, 7, 2], [26, 6, 6, 2], [23, 12, 6, 2], [14, 12, 6, 2], [11, 6, 6, 2]],
  plates: [[149, 8, 46], [209, 48, 46], [185, 96, 46], [113, 96, 46], [89, 48, 46]],
  shift: 0,
  sizeEnd: 101,
};
const JAPANESE: typeof FLAVORS = {
  windows: [[20, 1, 5, 2], [27, 6, 5, 2], [24, 12, 5, 2], [16, 12, 5, 2], [12, 6, 6, 2]],
  plates: [[161, 8, 38], [217, 48, 38], [193, 96, 38], [129, 96, 38], [97, 48, 46]],
  shift: 8,
  sizeEnd: 109,
};
const flavorsOf = () => (language() === 'ja' ? JAPANESE : FLAVORS);
/** The picture's window (2, 5), 8 × 8 tiles; the arrows beside its frame are ours (the DS reads its pad), clear of SOUR's plate. */
const PICTURE = { x: 16, y: 40, size: 64 };
const ARROW = { x: 78, y: 50, step: 32 };
/** Each flavour's corner of the graph at 0 and its step per point (sGraphRectBounds), in the screen's 4096ths about its centre. */
const CORNERS = [
  { x: 1428, y: 1607, dx: 0, dy: 28 },
  { x: 1549, y: 1465, dx: 20, dy: 8 },
  { x: 1518, y: 1255, dx: 12.5, dy: -22 },
  { x: 1338, y: 1255, dx: -13, dy: -22 },
  { x: 1307, y: 1465, dx: -20, dy: 8 },
];

/** A flavour's highest value: the graph's field, drawn by the Modern tag (the ROM's screen has its own). */
const FLAVOR_MAX = 40;
/** The field on the DS screen, with its line. */
const FIELD = { x: 143, y: 31, w: 59, h: 57 };

/** The graph of the flavours on their field: the whole DS screen's, or `cropped` to the field. */
export function flavorGraph(v: BerryTagView, field: boolean, cropped: boolean): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', cropped ? `${FIELD.x} ${FIELD.y} ${FIELD.w} ${FIELD.h}` : `0 0 ${DS_WIDTH} ${DS_HEIGHT}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', v.flavors.map((f) => `${f.label} ${f.value}`).join(', '));
  svg.classList.add('berry-graph');
  const pentagon = (value: (i: number) => number, className: string) => {
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    shape.setAttribute('points', CORNERS.map((c, i) => `${(1 + (c.x + c.dx * value(i)) / 4096) * 128},${(1 - (c.y + c.dy * value(i)) / 4096) * 96}`).join(' '));
    shape.classList.add(className);
    svg.append(shape);
  };
  if (field) pentagon(() => FLAVOR_MAX, 'field');
  pentagon((i) => v.flavors[i]!.value, 'flavors');
  return svg;
}

/** The berry's cell of the cooking's sheet (the same art as the tag's), or null without it. */
export function berryCell(d: DrawContext, v: BerryTagView): number | null {
  const i = d.art.sheet('poffin_cooking/berries')?.names?.indexOf(String(v.berry)) ?? -1;
  return i < 0 ? null : i;
}

/** The labels' and values' colours (TEXT_COLOR(15, 2, 0) on the text palette). */
const WHITE: Palette = ['#ffffff', '#adbdbd'];

const label = (d: DrawContext, s: string, className = '', palette: Palette = WHITE) => el('span', `berry-text ${className}`.trim(), d.text(s, palette));

/** The number's sign at the window's edge, the number at x 16, the name at 40. */
const nameRow = (d: DrawContext, v: BerryTagView) => el('div', 'berry-name', sprite(d, 'berry_tag/number', 0, 0, 5) ?? at(label(d, 'No.'), 0, 0, 16, 16), at(label(d, v.number), 16, 0, 20, 16), at(label(d, v.name), 40, 0, 72, 16));

/** The title on its band, in the screen's own colours. */
function title(d: DrawContext, v: BerryTagView): HTMLElement {
  const colors = d.art.sheet('berry_tag/main')?.textColors?.[0];
  return atTiles(label(d, v.title, 'center', colors ? [colors.fg, colors.shadow] : 'ink'), ...WINDOWS.title);
}

/** The picture with its window's corner at (x, y): its cell's origin is the window's centre. */
function picture(d: DrawContext, v: BerryTagView, x: number, y: number): HTMLElement {
  const half = PICTURE.size / 2;
  const cell = berryCell(d, v);
  if (cell === null) return at(el('span', 'berry-icon', d.art.itemIcon(v.item, true)), x + half - 16, y + half - 16, 32, 32);
  const c = d.art.sheet('poffin_cooking/berries')!.cells[cell]!;
  const node = el('span', 'ds-sprite', d.art.cells('poffin_cooking/berries', [cell], d.unit)!);
  node.setAttribute('aria-hidden', 'true');
  return at(node, x + half - c.ox, y + half - c.oy, c.w, c.h);
}

function arrows(d: DrawContext, v: BerryTagView, x: number, y: number): HTMLElement[] {
  const arrow = (id: 'up' | 'down', top: number) => {
    const b = at(tapButton(d, id, `berry-arrow ${id}`, [], S.aria.scroll(id === 'up')), x, top, 16, 16);
    b.addEventListener('click', (e) => e.stopPropagation());
    return b;
  };
  return [...(v.previous ? [arrow('up', y)] : []), ...(v.next ? [arrow('down', y + ARROW.step)] : [])];
}

export function berryTag(wide: DrawContext, v: BerryTagView): HTMLElement {
  const root = wide.compact ? tall(wide, v) : screen(boardContext(wide), v);
  root.dataset.tap = 'back';
  root.addEventListener('click', () => wide.tap('back'));
  return root;
}

/** The flavours' names on their plates and the graph, from the DS screen's place moved by (dx, dy). */
function graph(d: DrawContext, v: BerryTagView, dx: number, dy: number): HTMLElement[] {
  const { windows, shift } = flavorsOf();
  const names = v.flavors.map((f, i) => {
    const [x, y, w, h] = windows[i]!;
    return at(label(d, f.label, 'center'), x! * 8 + dx, y! * 8 + dy, w! * 8, h! * 8);
  });
  return [at(el('span', 'berry-graph-field', flavorGraph(v, false, true)), FIELD.x + shift + dx, FIELD.y + dy, FIELD.w, FIELD.h), ...names];
}

function facts(d: DrawContext, v: BerryTagView, dy: number): HTMLElement[] {
  const window = (s: string, [x, y, w, h]: readonly [number, number, number, number]) => at(label(d, s), x * 8, y * 8 + dy, w * 8, h * 8);
  return [
    ...(v.size ? [window(v.size.label, WINDOWS.sizeLabel), window(v.size.value, WINDOWS.size)] : []),
    ...(v.firmness ? [window(v.firmness.label, WINDOWS.firmLabel), window(v.firmness.value, WINDOWS.firm)] : []),
  ];
}

function screen(d: DrawContext, v: BerryTagView): HTMLElement {
  const root = board('ds-screen berry-tag');
  const bg = bgPicture(d, 'berry_tag/main', 0, 0);
  if (bg) {
    root.dataset.backdrop = 'berry_tag/main';
    root.append(bg);
  }
  root.append(title(d, v), atTiles(nameRow(d, v), ...WINDOWS.name), picture(d, v, PICTURE.x, PICTURE.y), ...arrows(d, v, ARROW.x, ARROW.y));
  root.append(...graph(d, v, 0, 0), ...facts(d, v, 0), atTiles(el('div', 'berry-description', d.flow(v.description, true)), ...WINDOWS.description));
  return root;
}

/** The parts of `berry_tag/main` a phone's page is put together from. */
const PAGE = {
  /** The title's band with the lines under it; its own colour (one pixel) fills the page. */
  head: 20,
  band: 128,
  plain: [122, 21],
  /** The name's plate, its left part, the stretched column and its right end. */
  name: { x: 9, y: 24, h: 15, cut: 90, end: 110, w: 10 },
  /** The light band behind the berry (its column 0), and the berry's frame. */
  light: { y: 50, h: 44 },
  frame: { x: 19, y: 43, size: 58 },
  /** The size's row and the firmness's, with their right ends. */
  facts: { y: 104, size: 16, firm: 15, firmEnd: 181 },
  /** The graph's disc (moved by `FLAVORS.shift`), and the height of the flavours' plates. */
  disc: [128, 16, 92, 96],
  plate: 15,
  /** From the first plate's column to the screen's edge. */
  graph: { x: 89, y: 8, w: 167, h: 104 },
  /** The description's panel, at the DS unit: the rows from the lines over it to the end, and how many are over it. */
  foot: 124,
  panel: 12,
  /** The head's and the foot's stripes, from a column clear of plates, and how often they repeat. */
  stripesFrom: 200,
  stripes: 8,
} as const;
/** The least room between a page's parts. */
const GAP = 3;
/** How far a page's picture runs on past the page, under the HUD and to the glass. */
const BLEED = { x: 2, y: 160 };

/**
 * A phone in portrait: one page of the screen's own parts, as large as the graph with its flavours fits across: the
 * title's band to the glass, the name, the berry, its size and firmness, the graph, and the description (as wide as the
 * DS screen) at the foot.
 */
function tall(wide: DrawContext, v: BerryTagView): HTMLElement {
  const base = boardContext(wide);
  const size = wide.size ?? { width: innerWidth, height: innerHeight };
  const dpr = devicePixelRatio || 1;
  const factRows = PAGE.facts.size + PAGE.facts.firm;
  const parts = PAGE.head + PAGE.name.h + PAGE.frame.size + factRows + PAGE.graph.h;
  let k = Math.floor((size.width * dpr) / PAGE.graph.w + 1e-6);
  const footOf = (unit: number) => Math.ceil(((DS_HEIGHT - PAGE.foot) * base.unit) / unit);
  while (k > 1 && (size.height * dpr) / k < parts + footOf(k / dpr) + 5 * GAP) k--;
  const d = boardContext({ ...wide, unit: k / dpr });
  const width = Math.floor(size.width / d.unit + 1e-6);
  const height = Math.floor(size.height / d.unit + 1e-6);
  const foot = footOf(d.unit);
  const gap = Math.max(0, Math.floor((height - parts - foot) / 5));
  const root = board('ds-screen berry-tag tall', width, height);
  root.style.setProperty('--unit', `${d.unit}px`);

  const name = PAGE.head + gap;
  const frame = name + PAGE.name.h + gap;
  const fact = frame + PAGE.frame.size + gap;
  const flavors = fact + factRows + gap;
  const right = width - PAGE.name.x;
  const frameX = Math.floor((width - PAGE.frame.size) / 2);
  const graphX = Math.floor((width - PAGE.graph.w) / 2);
  const bg = pagePicture(d, width, height, { name, frame, fact, flavors, right, frameX, graphX });
  if (bg) root.append(bg);
  root.append(title(d, v), at(nameRow(d, v), 16, name, 112, 16));
  root.append(picture(d, v, frameX - 3, frame - 3), ...arrows(d, v, frameX + PAGE.frame.size + 12, frame + 5));
  root.append(...facts(d, v, fact - PAGE.facts.y), ...graph(d, v, graphX - PAGE.graph.x, flavors - PAGE.graph.y));

  // The description at the DS unit, its panel in the middle.
  const across = Math.floor((width * d.unit) / base.unit + 1e-6);
  const panel = board('berry-foot', across, DS_HEIGHT - PAGE.foot);
  panel.style.setProperty('--unit', `${base.unit}px`);
  const footArt = footPicture(base, across);
  if (footArt) panel.append(footArt);
  const [x, y, w, h] = WINDOWS.description;
  panel.append(at(el('div', 'berry-description', base.flow(v.description, true)), Math.floor((across - DS_WIDTH) / 2) + x * 8, y * 8 - PAGE.foot, w * 8, h * 8));
  root.append(panel);
  return root;
}

/** The page's picture (without the foot), from the pieces of `PAGE`. */
function pagePicture(d: DrawContext, width: number, height: number, p: { name: number; frame: number; fact: number; flavors: number; right: number; frameX: number; graphX: number }): HTMLElement | null {
  const { name, light, frame, facts: f, graph: g } = PAGE;
  const { plates, shift, sizeEnd } = flavorsOf();
  const [w, h] = [width + 2 * BLEED.x, height + 2 * BLEED.y];
  // Over the whole page first, then each part in the page's own px.
  const out: Piece[] = [{ from: [...PAGE.plain, 1, 1], to: [0, 0, w, h] }];
  const put = (sx: number, sy: number, sw: number, sh: number, x: number, y: number, tw = sw, th = sh) => out.push({ from: [sx, sy, sw, sh], to: [x + BLEED.x, y + BLEED.y, tw, th] });
  /** A plate from the page's left margin to `end`: its left part, its plain column and its right end. */
  const plate = (sy: number, sh: number, y: number, end: number, endX: number) => {
    put(name.x, sy, name.cut, sh, name.x, y);
    put(name.x + name.cut - 1, sy, 1, sh, name.x + name.cut, y, end - name.w - name.x - name.cut);
    put(endX, sy, name.w, sh, end - name.w, y);
  };
  put(0, 0, 1, 1, -BLEED.x, -BLEED.y, BLEED.x, BLEED.y);
  put(0, 0, 1, PAGE.head, -BLEED.x, 0, BLEED.x);
  // The title's band, then its lines and stripes from beside SPICY's plate.
  const strip = (from: number, x: number, w: number) => {
    put(from, 0, w, 1, x, -BLEED.y, w, BLEED.y);
    put(from, 0, w, PAGE.head, x, 0);
  };
  strip(0, 0, PAGE.band);
  for (let x: number = PAGE.band; x < width + BLEED.x; x += PAGE.stripes) strip(PAGE.stripesFrom, x, PAGE.stripes);
  plate(name.y, name.h, p.name, p.right, name.end);
  put(0, light.y, 1, light.h, -BLEED.x, p.frame + light.y - frame.y, w);
  put(frame.x, frame.y, frame.size, frame.size, p.frameX, p.frame);
  plate(f.y, f.size, p.fact, p.right, sizeEnd);
  plate(f.y + f.size, f.firm, p.fact + f.size, p.right, f.firmEnd);
  // The firmness's right end is rounded above, where the size's now meets it.
  put(sizeEnd, f.y + 4, name.w, 8, p.right - name.w, p.fact + f.size);
  const [dx, dy] = [p.graphX - g.x, p.flavors - g.y];
  const [x, y, dw, dh] = PAGE.disc;
  put(x + shift, y, dw, dh, x + shift + dx, y + dy);
  for (const [px, py, w] of plates) put(px!, py!, w!, PAGE.plate, px! + dx, py! + dy);
  const canvas = d.art.pieces('berry_tag/main', w, h, out, d.unit);
  return canvas && at(el('span', 'ds-picture', canvas), -BLEED.x, -BLEED.y, w, h);
}

/** The rows from `PAGE.foot` on, `across` DS px wide and on past the glass: the panel in the middle, the stripes repeated. */
function footPicture(d: DrawContext, across: number): HTMLElement | null {
  const rows = DS_HEIGHT - PAGE.foot;
  const x = Math.floor((across - DS_WIDTH) / 2) + BLEED.x;
  const [w, h] = [across + 2 * BLEED.x, rows + BLEED.y];
  const out: Piece[] = [{ from: [0, PAGE.foot, 1, rows], to: [0, 0, w, rows] }, { from: [0, PAGE.foot, DS_WIDTH, rows], to: [x, 0, DS_WIDTH, rows] }];
  // The firmness's plate reaches into the first rows.
  out.push({ from: [PAGE.stripesFrom, PAGE.foot, 1, PAGE.panel], to: [0, 0, w, PAGE.panel] });
  // The last rows' stripes, down to the glass.
  for (let at = x % PAGE.stripes - PAGE.stripes; at < w; at += PAGE.stripes) out.push({ from: [0, DS_HEIGHT - 3, PAGE.stripes, 3], to: [at, rows - 3, PAGE.stripes, 3] }, { from: [0, DS_HEIGHT - 1, PAGE.stripes, 1], to: [at, rows, PAGE.stripes, BLEED.y] });
  const canvas = d.art.pieces('berry_tag/main', w, h, out, d.unit);
  return canvas && at(el('span', 'ds-picture', canvas), -BLEED.x, 0, w, h);
}
