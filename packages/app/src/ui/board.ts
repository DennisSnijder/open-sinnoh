/**
 * DS boards: a screen laid out in DS pixels (decomp window and sprite positions) at the UI unit (`DrawContext.unit`,
 * whole device pixels per DS pixel; layout.ts `uiScales`). Inside a board `--dot` is the unit, so ROM frames,
 * text and art all draw one DS pixel per unit, and every child sits at its DS rect.
 */
import type { DrawContext } from './apps.ts';
import { el } from './core.ts';
import type { Palette } from './pixel-font.ts';

/** The DS screen. */
export const DS_WIDTH = 256;
export const DS_HEIGHT = 192;

/** The draw context for a board: text and art at the unit. */
export function boardContext(d: DrawContext): DrawContext {
  const u = d.unit;
  return { ...d, scale: u, text: (s, p, c, k = u) => d.text(s, p, c, k), flow: (s, l, p, k = u) => d.flow(s, l, p, k), say: (s, p, k = u) => d.say(s, p, k), panel: (s, p, w, h, k = u) => d.panel(s, p, w, h, k) };
}

/** A board element of `width` × `height` DS px (`board` plus `className`); children go at DS rects with `at`. */
export function board(className: string, width = DS_WIDTH, height = DS_HEIGHT, ...children: Node[]): HTMLElement {
  const b = el('div', `board ${className}`, ...children);
  b.style.setProperty('--board-w', String(width));
  b.style.setProperty('--board-h', String(height));
  return b;
}

/** Places `node` at a DS px rect of its board (no size: its own). */
export function at<T extends HTMLElement>(node: T, x: number, y: number, width?: number, height?: number): T {
  node.classList.add('board-at');
  node.style.setProperty('--at-x', String(x));
  node.style.setProperty('--at-y', String(y));
  if (width !== undefined) node.style.setProperty('--at-w', String(width));
  if (height !== undefined) node.style.setProperty('--at-h', String(height));
  return node;
}

/**
 * A text in the DS's small characters (FontSpecialChars_Draw*: `bag/numbers`, 8 px each way): digits and `/`, after
 * `mark`, the level mark or "No." (16 px wide). Null for packs without them (the caller prints it in the message font).
 */
export function smallText(d: DrawContext, text: string, ink: Palette = 'ink', mark = ''): HTMLElement | null {
  const canvas = d.art.cells('bag/numbers', [...(mark ? [mark === 'No.' ? 'no' : 'lv'] : []), ...[...text].map((c) => (c === '/' ? 'slash' : c))], d.scale, ink);
  return canvas && el('span', 'ds-small', canvas, el('span', 'sr-only', mark + text));
}

/** Places `node` at a DS tile rect (8 px tiles, as decomp WindowTemplates give them). */
export function atTiles<T extends HTMLElement>(node: T, x: number, y: number, width: number, height: number): T {
  return at(node, x * 8, y * 8, width * 8, height * 8);
}

/** The unit that fits two DS screens in the room side by side, and stacked. */
function pairFits(d: DrawContext): { side: number; stacked: number } {
  const s = d.size ?? { width: innerWidth, height: innerHeight };
  return { side: Math.min(s.width / (2 * DS_WIDTH), s.height / DS_HEIGHT), stacked: Math.min(s.width / DS_WIDTH, s.height / (2 * DS_HEIGHT)) };
}

/** Under this unit (CSS px per DS px) the small text of a pair (the trainer card's) cannot be read well. */
const PAIR_MIN = 1.5;

/** A phone held sideways has no room for two DS screens at a legible size. */
export function pairTooSmall(d: DrawContext): boolean {
  const { side, stacked } = pairFits(d);
  return !d.compact && Math.max(side, stacked) < PAIR_MIN;
}

/**
 * Two DS screens of one app shown together (the PC's compare mode, the trainer card and its badge case): side by
 * side or stacked, whichever gives the larger unit in the room; the first is the DS's top screen.
 */
export function dsPair(d: DrawContext, className: string, top: HTMLElement, touch: HTMLElement): HTMLElement {
  const fits = pairFits(d);
  const side = fits.side >= fits.stacked;
  // Stacked, a phone's backdrop changes colour where the touch screen starts.
  if (!side) touch.dataset.backdropSplit = '';
  return el('div', `ds-screen ds-pair ${className} ${side ? 'side' : 'stacked'}`, top, touch);
}
