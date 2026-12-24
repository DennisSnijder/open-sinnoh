/**
 * A berry's tag (contracts `BerryTagView`; decomp applications/berry_tag.c), one DS screen: the text at its windows, the
 * berry's picture (the cooking's, the same art) and the graph of its flavours; a phone in portrait gets the same parts under
 * each other (`tall`). A tap closes it, as on the DS; the arrows read the pocket's previous and next berry. The tag itself
 * (`berry_tag/main`) is ours until a base imports it. The Modern drawing is modern-berry-tag.ts.
 */
import type { BerryTagView } from '@opensinnoh/contracts';
import type { DrawContext } from './apps.ts';
import { at, atTiles, board, boardContext, DS_HEIGHT, DS_WIDTH } from './board.ts';
import { el } from './core.ts';
import { bgPicture, tapButton } from './sprites.ts';
import { S } from '../strings/index.ts';
import './berry-tag.css';

/** The windows (sBerryTagWindowTemplates), in tiles: the flavours spicy, dry, sweet, bitter, sour. */
const WINDOWS = {
  title: [1, 0, 12, 2],
  name: [1, 3, 14, 2],
  flavors: [[18, 1, 7, 2], [26, 6, 6, 2], [23, 12, 6, 2], [14, 12, 6, 2], [11, 6, 6, 2]],
  sizeLabel: [2, 13, 6, 2],
  size: [8, 13, 6, 2],
  firmLabel: [2, 15, 6, 2],
  firm: [8, 15, 15, 2],
  description: [2, 17, 28, 6],
} as const;
/** The picture's window (2, 5), 8 × 8 tiles; the arrows beside it are ours (the DS reads its pad), clear of SOUR's window. */
const PICTURE = { x: 16, y: 40, size: 64 };
const ARROW = { x: 73, up: 44, down: 84 };
/** Each flavour's corner of the graph at 0 and its step per point (sGraphRectBounds), in the screen's 4096ths about its centre. */
const CORNERS = [
  { x: 1428, y: 1607, dx: 0, dy: 28 },
  { x: 1549, y: 1465, dx: 20, dy: 8 },
  { x: 1518, y: 1255, dx: 12.5, dy: -22 },
  { x: 1338, y: 1255, dx: -13, dy: -22 },
  { x: 1307, y: 1465, dx: -20, dy: 8 },
];

/** A flavour's highest value: the graph's field, drawn in the stand-in (the ROM's screen has its own). */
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

const label = (d: DrawContext, s: string, className = '') => el('span', `berry-text ${className}`.trim(), d.text(s));

/** The number's sign at the window's edge, the number at x 16, the name at 40. */
const nameRow = (d: DrawContext, v: BerryTagView) => el('div', 'berry-name', at(label(d, 'No.'), 0, 0, 16, 16), at(label(d, v.number), 18, 0, 20, 16), at(label(d, v.name), 40, 0, 72, 16));

/** The picture at `scale` with its window's corner at (x, y): its cell's origin is the window's centre. */
function picture(d: DrawContext, v: BerryTagView, x: number, y: number, scale: number): HTMLElement {
  const half = (PICTURE.size / 2) * scale;
  const cell = berryCell(d, v);
  if (cell === null) return at(el('span', 'berry-icon', d.art.itemIcon(v.item, true)), x + half - 16, y + half - 16, 32, 32);
  const c = d.art.sheet('poffin_cooking/berries')!.cells[cell]!;
  const node = el('span', 'ds-sprite', d.art.cells('poffin_cooking/berries', [cell], d.unit * scale)!);
  node.setAttribute('aria-hidden', 'true');
  return at(node, x + half - c.ox * scale, y + half - c.oy * scale, c.w * scale, c.h * scale);
}

function arrows(d: DrawContext, v: BerryTagView, x: number, up: number, down: number, size: number): HTMLElement[] {
  const arrow = (id: 'up' | 'down', y: number) => {
    const b = at(tapButton(d, id, `berry-arrow ${id}`, [], S.aria.scroll(id === 'up')), x, y, size, size);
    b.addEventListener('click', (e) => e.stopPropagation());
    return b;
  };
  return [...(v.previous ? [arrow('up', up)] : []), ...(v.next ? [arrow('down', down)] : [])];
}

export function berryTag(wide: DrawContext, v: BerryTagView): HTMLElement {
  const d = boardContext(wide);
  const root = wide.compact ? tall(d, v) : screen(d, v);
  root.dataset.tap = 'back';
  root.addEventListener('click', () => d.tap('back'));
  return root;
}

function screen(d: DrawContext, v: BerryTagView): HTMLElement {
  const root = board('ds-screen berry-tag');
  const bg = bgPicture(d, 'berry_tag/main', 0, 0);
  if (bg) root.dataset.backdrop = 'berry_tag/main';
  root.append(bg ?? at(el('span', 'berry-paper'), 0, 0, DS_WIDTH, DS_HEIGHT));
  const window = (s: string, rect: readonly [number, number, number, number]) => atTiles(label(d, s), ...rect);
  if (!bg) root.append(at(el('span', 'berry-band'), 0, 0, 104, 17), at(el('span', 'berry-panel'), 8, 134, 240, 52));
  root.append(at(el('span', 'berry-graph-field', flavorGraph(v, !bg, false)), 0, 0, DS_WIDTH, DS_HEIGHT));
  root.append(window(v.title, WINDOWS.title), atTiles(nameRow(d, v), ...WINDOWS.name));
  v.flavors.forEach((f, i) => root.append(window(f.label, WINDOWS.flavors[i]!)));
  if (v.size) root.append(window(v.size.label, WINDOWS.sizeLabel), window(v.size.value, WINDOWS.size));
  if (v.firmness) root.append(window(v.firmness.label, WINDOWS.firmLabel), window(v.firmness.value, WINDOWS.firm));
  root.append(atTiles(el('div', 'berry-description', d.flow(v.description, true)), ...WINDOWS.description));
  root.append(picture(d, v, PICTURE.x, PICTURE.y, 1), ...arrows(d, v, ARROW.x, ARROW.up, ARROW.down, 16));
  return root;
}

/**
 * A phone in portrait: the tag as tall as the room, one paper to the glass. The title's band runs under the HUD; the
 * picture, the graph with its flavours around it and the description stand under each other, as large as they fit.
 */
function tall(d: DrawContext, v: BerryTagView): HTMLElement {
  const size = d.size ?? { width: innerWidth, height: innerHeight };
  const width = Math.max(DS_WIDTH, Math.floor(size.width / d.unit + 1e-6));
  const height = Math.floor(size.height / d.unit + 1e-6);
  const root = board('ds-screen berry-tag tall', width, height);
  const facts = [v.size, v.firmness].filter((f) => f !== null);
  // What stands around the picture and the graph: the band and the name, the facts, the graph's labels over and under it, the description.
  const rest = 24 + 16 + facts.length * 16 + 40 + 60;
  const room = height - rest;
  const pic = room >= PICTURE.size * 2 + FIELD.h * 2 ? 2 : 1;
  // The graph's labels beside it are 48 px wide, over the margins.
  const graph = Math.max(1, Math.min(3, Math.floor((room - PICTURE.size * pic) / FIELD.h), Math.floor((width - 112) / FIELD.w)));
  const gap = Math.max(0, Math.floor((room - PICTURE.size * pic - FIELD.h * graph) / 4));
  root.append(at(el('span', 'berry-paper'), 0, 0, width, height), at(el('span', 'berry-band'), 0, 0, width, 24), at(label(d, v.title), 16, 4, width - 32, 16));
  let y = 24 + gap;
  root.append(at(nameRow(d, v), 16, y, 112, 16));
  y += 16;
  root.append(picture(d, v, Math.floor((width - PICTURE.size * pic) / 2), y, pic), ...arrows(d, v, width - 48, y + (PICTURE.size * pic) / 2 - 40, y + (PICTURE.size * pic) / 2 + 8, 32));
  y += PICTURE.size * pic + gap;
  for (const f of facts) {
    root.append(at(label(d, f.label), 16, y, 48, 16), at(label(d, f.value), 64, y, 120, 16));
    y += 16;
  }
  if (facts.length) y += Math.min(gap, 8);
  const [w, h] = [FIELD.w * graph, FIELD.h * graph];
  const x = Math.floor((width - w) / 2);
  root.append(at(el('span', 'berry-graph-field', flavorGraph(v, true, true)), x, y + 18, w, h));
  // Around it as on the DS: spicy over it, dry and sour at its sides, sweet and bitter under it.
  const side = y + 18 + Math.floor(h * 0.33);
  const middle = Math.floor(width / 2);
  // Under their corners, a sixth in from the graph's sides, but never into each other.
  const inset = Math.max(28, Math.floor(w / 3));
  const places: [x: number, y: number][] = [[middle - 28, y], [x + w + 2, side], [middle + inset - 24, y + 20 + h], [middle - inset - 24, y + 20 + h], [x - 50, side]];
  v.flavors.forEach((f, i) => root.append(at(label(d, f.label, ['center', '', 'center', 'center', 'end'][i]), ...places[i]!, i === 0 ? 56 : 48, 16)));
  root.append(at(el('span', 'berry-panel'), 8, height - 60, width - 16, 52), at(el('div', 'berry-description', d.flow(v.description, true)), 16, height - 58, width - 32, 48));
  return root;
}
