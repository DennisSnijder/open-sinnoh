/**
 * The screen's fade (decomp StartScreenFade, src/screen_fade_funcs.c), drawn last on the overlay canvas: the DS fades its
 * whole screen, so the field under the overlay, the message box, the menus and the map's name all go with it. What OpenSinnoh
 * adds of its own (the touch controls, the Options button, the notices) lies above the overlay and stays lit.
 *
 * A shaped fade draws its black along an edge instead of darkening. The view is wider or taller than the DS's 256 × 192, so a
 * shape opens the same share of it as on the DS, in whole DS px from the view's middle (the DS screen's own).
 */
import type { FadeShape, FadeView } from '@opensinnoh/contracts';
import { FlashLimiter, reduceFlashing } from '@opensinnoh/render/flash';

/** The circle starts 256 px wide around a screen whose corners are 160 px from its middle. */
const CIRCLE = 256 / Math.hypot(128, 96);

/** How far a shape has opened the row `y` (its middle, DS px from the view's middle, down): [from, to] in DS px from the middle. */
export function openRow(shape: FadeShape, open: number, width: number, height: number, y: number): [number, number] {
  const [right, bottom] = [width / 2, height / 2];
  const whole = (shows: boolean): [number, number] => (shows ? [-right, right] : [0, 0]);
  /** The columns whose middles are less than `r` from the view's middle. */
  const within = (r: number): [number, number] => {
    const n = Math.min(right, Math.max(0, Math.ceil(r - 0.5)));
    return [-n, n];
  };
  switch (shape) {
    case 'top':
      return whole(bottom + y < Math.floor(open * height));
    case 'bottom':
      return whole(bottom - y < Math.floor(open * height));
    case 'middle':
      return whole(Math.abs(y) < Math.floor(open * bottom));
    case 'left':
      return [-right, -right + Math.floor(open * width)];
    case 'right':
      return [right - Math.floor(open * width), right];
    case 'circle':
      return within(Math.sqrt(Math.max(0, Math.floor(open * Math.hypot(right, bottom) * CIRCLE) ** 2 - y * y)));
    case 'wedge':
      return within(Math.tan((open * Math.PI) / 2) * (bottom + y));
  }
}

export interface FadeArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function createScreenFade() {
  const flash = new FlashLimiter();
  /** Draws `fade` (null: none) over `area` of the canvas, both in device px; `dsPixel` is device px per DS px there. */
  return (ctx: CanvasRenderingContext2D, fade: FadeView | null, area: FadeArea, dsPixel: number): void => {
    if (!fade || (fade.shape && fade.alpha < 1)) flash.apply(0);
    if (!fade) return;
    const { x, y, width, height } = area;
    if (!fade.shape || fade.alpha >= 1) {
      const color = fade.mapChange && reduceFlashing() ? 'black' : fade.color;
      ctx.save();
      ctx.globalAlpha = flash.fade(color, fade.alpha);
      ctx.fillStyle = color === 'black' ? '#000' : '#fff';
      ctx.fillRect(x, y, width, height);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.fillStyle = '#000';
    const [w, h] = [width / dsPixel, height / dsPixel];
    const atX = (dx: number) => Math.round(x + (w / 2 + dx) * dsPixel);
    const atY = (dy: number) => Math.min(y + height, Math.max(y, Math.round(y + (h / 2 + dy) * dsPixel)));
    const rows = Math.ceil(h / 2);
    for (let row = -rows; row < rows; row++) {
      const [from, to] = openRow(fade.shape, 1 - fade.alpha, w, h, row + 0.5);
      const [top, bottom] = [atY(row), atY(row + 1)];
      ctx.fillRect(x, top, atX(from) - x, bottom - top);
      ctx.fillRect(atX(to), top, x + width - atX(to), bottom - top);
    }
    ctx.restore();
  };
}
