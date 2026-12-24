/**
 * A berry's tag (contracts `BerryTagView`; decomp applications/berry_tag.c), one DS screen: the text at its windows, the
 * berry's picture (the cooking's, the same art) and the graph of its flavours. A tap closes it, as on the DS; the arrows
 * read the pocket's previous and next berry. The tag itself (`berry_tag/main`) is ours until a base imports it.
 */
import type { BerryTagView } from '@opensinnoh/contracts';
import type { DrawContext } from './apps.ts';
import { at, atTiles, board, boardContext, DS_HEIGHT, DS_WIDTH } from './board.ts';
import { el } from './core.ts';
import { bgPicture, sprite, tapButton } from './sprites.ts';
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
/** The picture's window (2, 5), 8 × 8 tiles; the arrows beside it. */
const PICTURE = { x: 16, y: 40 };
const ARROW = { x: 76, up: 44, down: 84 };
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

function graph(v: BerryTagView, field: boolean): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${DS_WIDTH} ${DS_HEIGHT}`);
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

export function berryTag(wide: DrawContext, v: BerryTagView): HTMLElement {
  const d = boardContext(wide);
  const root = board('ds-screen berry-tag');
  const bg = bgPicture(d, 'berry_tag/main', 0, 0);
  root.append(bg ?? at(el('span', 'berry-css-screen'), 0, 0, DS_WIDTH, DS_HEIGHT));
  const label = (s: string, rect: readonly [number, number, number, number], className = '') => atTiles(el('span', `berry-text ${className}`, d.text(s)), ...rect);
  root.append(at(el('span', 'berry-graph-field', graph(v, !bg)), 0, 0, DS_WIDTH, DS_HEIGHT));
  root.append(label(v.title, WINDOWS.title));
  // The number's sign at the window's edge, the number at x 16, the name at 40.
  const name = atTiles(el('div', 'berry-name'), ...WINDOWS.name);
  name.append(at(el('span', 'berry-text', d.text('No.')), 0, 0, 16, 16), at(el('span', 'berry-text', d.text(v.number)), 18, 0, 20, 16), at(el('span', 'berry-text', d.text(v.name)), 40, 0, 72, 16));
  root.append(name);
  v.flavors.forEach((f, i) => root.append(label(f.label, WINDOWS.flavors[i]!)));
  if (v.size) root.append(label(v.size.label, WINDOWS.sizeLabel), label(v.size.value, WINDOWS.size));
  if (v.firmness) root.append(label(v.firmness.label, WINDOWS.firmLabel), label(v.firmness.value, WINDOWS.firm));
  root.append(atTiles(el('div', 'berry-description', d.flow(v.description, true)), ...WINDOWS.description));
  const sheet = d.art.sheet('poffin_cooking/berries');
  const cell = sheet?.names?.indexOf(String(v.berry)) ?? -1;
  // The cell's origin is the picture's centre.
  const picture = cell < 0 ? null : sprite(d, 'poffin_cooking/berries', cell, PICTURE.x + 32, PICTURE.y + 32, 'berry-picture');
  root.append(picture ?? at(el('span', 'berry-icon', d.art.itemIcon(v.item, true)), PICTURE.x + 16, PICTURE.y + 16, 32, 32));
  const arrow = (id: 'up' | 'down') => {
    const b = at(tapButton(d, id, `berry-arrow ${id}`, [], S.aria.scroll(id === 'up')), ARROW.x, ARROW[id], 16, 16);
    b.addEventListener('click', (e) => e.stopPropagation());
    return b;
  };
  if (v.previous) root.append(arrow('up'));
  if (v.next) root.append(arrow('down'));
  root.dataset.tap = 'back';
  root.addEventListener('click', () => d.tap('back'));
  if (bg) root.dataset.backdrop = 'berry_tag/main';
  return root;
}
