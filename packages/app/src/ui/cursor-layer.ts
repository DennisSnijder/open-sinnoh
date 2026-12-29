/**
 * The cursor of a list drawn on canvases of the list's own, so that a step draws two rectangles instead of styling, laying
 * out and painting rows (steps.ts). The rows are as high as each other. A long list's canvases cover `BLOCK` rows and move on
 * when the cursor leaves them.
 */
import { moveMark } from './long-list.ts';
import { markStop, type Change, type Places } from './steps.ts';

/** Rows a canvas covers. */
const BLOCK = 16;

/** Where the rows are in their list's padding box, in CSS px: the first one, and how far it is to the next. */
export interface Rows {
  left: number;
  top: number;
  width: number;
  height: number;
  pitch: number;
  count: number;
}

/** A part of the cursor's picture on a canvas of its own: `height` CSS px from `top` px under the row's top edge, at `z` among what the rows show (0). */
export interface CursorPart {
  z: number;
  top: number;
  height: number;
  className?: string;
}

export interface CursorArt {
  parts: readonly CursorPart[];
  /** Draws the whole cursor for a row `w` × `h` device px at (0, y). `off`: the part of a device px the row's place was rounded by. */
  draw(g: CanvasRenderingContext2D, y: number, w: number, h: number, off: { x: number; y: number }): void;
}

const layers = new WeakMap<HTMLElement, CursorLayer>();

export class CursorLayer {
  private readonly canvases: HTMLCanvasElement[];
  private readonly k = devicePixelRatio || 1;
  private readonly block: number;
  /** Where the list's padding box starts on the page, scrolled to its top, in device px: a list may start in the middle of one, and what is drawn on the canvases stands on whole ones. */
  private readonly origin: { x: number; y: number };
  private row: number | null = null;
  private first = -1;

  constructor(
    private readonly list: HTMLElement,
    private readonly rows: Rows,
    private readonly art: CursorArt,
  ) {
    layers.get(list)?.remove();
    this.block = Math.min(BLOCK, rows.count);
    const box = list.getBoundingClientRect();
    this.origin = { x: (box.left + list.clientLeft) * this.k, y: (box.top + list.clientTop + list.scrollTop) * this.k };
    const left = Math.round(this.origin.x + rows.left * this.k);
    this.canvases = art.parts.map(({ z, height, className = '' }) => {
      const c = document.createElement('canvas');
      c.width = Math.round(this.origin.x + (rows.left + rows.width) * this.k) - left;
      c.height = Math.round(((this.block - 1) * rows.pitch + height) * this.k);
      c.style.cssText = `width: ${c.width / this.k}px; height: ${c.height / this.k}px; left: ${(left - this.origin.x) / this.k}px; z-index: ${z}`;
      const box = document.createElement('span');
      box.className = `cursor-layer ${className}`.trim();
      box.setAttribute('aria-hidden', 'true');
      box.append(c);
      return c;
    });
    list.append(...this.canvases.map((c) => c.parentElement!));
    list.classList.add('cursor-drawn');
    layers.set(list, this);
  }

  /** The device px `y` CSS px under row `i`'s top edge is in, down the page. */
  private edge(i: number, y: number): number {
    return Math.round(this.origin.y + (this.rows.top + i * this.rows.pitch + y) * this.k);
  }

  /** Puts the cursor on row `i`, out of the rows' count: on none. */
  move(i: number): void {
    if (this.row !== null) this.each(this.row, (g, y, h) => g.clearRect(0, y, g.canvas.width, h));
    this.row = i < this.rows.count ? i : null;
    if (this.row === null) return;
    const first = Math.min(Math.floor(i / this.block) * this.block, this.rows.count - this.block);
    if (first !== this.first) {
      this.first = first;
      this.canvases.forEach((c, n) => (c.style.top = `${(this.edge(first, this.art.parts[n]!.top) - this.origin.y) / this.k}px`));
    }
    this.redraw();
  }

  /** Draws the cursor where it is: its picture has come. */
  redraw(): void {
    const { row } = this;
    if (row === null) return;
    this.each(row, (g, y, h, top) => {
      g.save();
      g.beginPath();
      g.rect(0, y, g.canvas.width, h);
      g.clip();
      const [start, end] = [this.edge(row, 0), this.edge(row, this.rows.height)];
      const x = this.origin.x + this.rows.left * this.k;
      this.art.draw(g, start - top, g.canvas.width, end - start, { x: x - Math.round(x), y: this.origin.y + (this.rows.top + row * this.rows.pitch) * this.k - start });
      g.restore();
    });
  }

  /** Each canvas, with the pixels row `i`'s part has on it and how far down the list the canvas starts. */
  private each(i: number, paint: (g: CanvasRenderingContext2D, y: number, height: number, top: number) => void): void {
    this.art.parts.forEach((part, n) => {
      const top = this.edge(this.first, part.top);
      const y = this.edge(i, part.top) - top;
      paint(this.canvases[n]!.getContext('2d')!, y, this.edge(i, part.top + part.height) - top - y, top);
    });
  }

  /** The style sheet draws the cursor again. */
  remove(): void {
    for (const c of this.canvases) c.parentElement!.remove();
    this.list.classList.remove('cursor-drawn');
    layers.delete(this.list);
  }
}

/** `list` has been drawn again: its cursor is the style sheet's until the next step. */
export const dropCursor = (list: HTMLElement): void => layers.get(list)?.remove();

/** The number in a computed length. */
const px = (s: string) => parseFloat(s) || 0;

/**
 * Takes the cursor the style sheet draws on one of `stops` (ui.css: the band, its edge and the arrow, or what a screen makes
 * of them) over to a layer: this reads it, while the page is laid out, and what it answers makes the layer. Null when the
 * stops do not stand evenly under each other, or show their cursor another way: then the style sheet
 * goes on drawing it.
 */
function takeCursor(list: HTMLElement, stops: readonly HTMLElement[]): (() => CursorLayer) | null {
  const at = stops.findIndex((s) => s.classList.contains('is-cursor'));
  if (at < 0) return null;
  const box = list.getBoundingClientRect();
  const [a, b, z] = [stops[0]!, stops[1] ?? stops[0]!, stops.at(-1)!].map((s) => s.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
  const pitch = b.top - a.top;
  const near = (x: number, y: number) => Math.abs(x - y) < 0.05;
  if (!a.width || !near(z.top - a.top, pitch * (stops.length - 1)) || !near(z.left, a.left) || !near(z.width, a.width) || !near(z.height, a.height)) return null;
  const dpr = devicePixelRatio || 1;
  const rows: Rows = { left: a.left - box.left - list.clientLeft, top: a.top - box.top - list.clientTop + list.scrollTop, width: a.width, height: a.height, pitch, count: stops.length };
  const row = getComputedStyle(stops[at]!);
  const arrow = getComputedStyle(stops[at]!, '::before');
  const edge = /^(\S*\(.*?\)) 0px 0px 0px ([\d.]+)px inset$/.exec(row.boxShadow);
  if (!edge || arrow.content === 'none' || arrow.display === 'none') return null;
  const [band, edgeColor, edgeWidth, arrowColor] = [row.backgroundColor, edge[1]!, Math.round(px(edge[2]!) * dpr), arrow.backgroundColor];
  const [left, top, width, height] = [px(arrow.left), px(arrow.top) + px(arrow.marginTop), px(arrow.width), px(arrow.height)].map((v) => v * dpr) as [number, number, number, number];
  return () => {
    const layer = new CursorLayer(list, rows, {
      parts: [{ z: -1, top: 0, height: rows.height }],
      draw(g, y, w, h, off) {
        g.fillStyle = edgeColor;
        g.fillRect(0, y, w, h);
        g.clearRect(edgeWidth, y + edgeWidth, w - 2 * edgeWidth, h - 2 * edgeWidth);
        g.fillStyle = band;
        g.fillRect(edgeWidth, y + edgeWidth, w - 2 * edgeWidth, h - 2 * edgeWidth);
        // The arrow as the browser draws it: a box on whole pixels, cut (`clip-path`) by slopes that need not start on one.
        const [x0, y0] = [off.x + left, y + off.y + top];
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x0 + width, y0 + height / 2);
        g.lineTo(x0, y0 + height);
        g.clip();
        g.fillStyle = arrowColor;
        const [l, t] = [Math.round(x0), Math.round(y0)];
        g.fillRect(l, t, Math.round(x0 + width) - l, Math.round(y0 + height) - t);
      },
    });
    layer.move(at);
    return layer;
  };
}

/** Nothing in `list`'s screen, itself included, has more in it than it shows: no stop needs scrolling to. The page's sizes are the same until a new drawing. */
function seenWhole(list: HTMLElement): boolean {
  for (let e: HTMLElement | null = list; e && !e.matches('.ui-frame'); e = e.parentElement) if (e.scrollHeight > e.clientHeight && getComputedStyle(e).overflowY !== 'visible') return false;
  return true;
}

/**
 * The place of a list's cursor (steps.ts), for a view that gives it as the stop's index. A list that scrolls stands
 * where a new drawing of it would (focus.ts `scrollToCursor` from its top). `drawn`: the rows draw their cursor themselves.
 */
export function cursorPlace(list: HTMLElement, stops = [...list.querySelectorAll<HTMLElement>('[data-nav]')], drawn = false) {
  const scrolls = list.dataset.scrolls !== undefined;
  let pad: number | null = null;
  let whole: boolean | null = null;
  return (to: number, from: number): Change | null => {
    const [row, old] = [stops[to], stops[from]];
    if (!row || !old || row.closest('[inert]')) return null;
    const take = drawn || layers.has(list) ? null : takeCursor(list, stops);
    return {
      stop: row,
      reveal() {
        if (!scrolls) {
          whole ??= seenWhole(list);
          if (!whole) row.scrollIntoView({ block: 'nearest' });
        } else {
          pad ??= px(getComputedStyle(list).scrollPaddingTop);
          const now = list.scrollTop;
          const top = Math.max(0, now + row.getBoundingClientRect().bottom - (list.getBoundingClientRect().bottom - pad));
          if (Math.abs(top - now) > 0.01) list.scrollTop = top;
        }
        // Both rows are the cursor's while the focus goes from one to the other: a stop off the cursor has a ring.
        markStop(row, true);
      },
      apply() {
        markStop(old, false);
        moveMark(list, from, to);
        (layers.get(list) ?? take?.())?.move(to);
      },
    };
  };
}

/** The cursor at `place` of the view, in the list `selector` finds on the page; no place without the list (a menu that is still to come). */
export function cursorIn(page: HTMLElement, place: string, selector: string): Places {
  const list = page.querySelector<HTMLElement>(selector);
  return list ? { [place]: cursorPlace(list) } : {};
}

/** The places of the DS windows a screen asks with: an item's or a Pokémon's actions (`AppMenu`) and YES/NO (`AppYesNo`). */
export const windowPlaces = (page: HTMLElement): Places => ({ ...cursorIn(page, 'menu.cursor', '.app-menu-list, .party-menu-list, .ug-item-menu'), ...cursorIn(page, 'yesNo.cursor', '.yes-no') });
