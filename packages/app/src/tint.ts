/**
 * Two-ink art (dark letters, light shadow) in a window's colours, the one way every text gets them. A window's inks are a
 * flat list like the DS's palette behind it (render_text.c): colour N's letters at 2N, its shadow at 2N + 1. Colour 0 is
 * the window's own ink, the others are what `{color N}` picks; those a window does not name are the message window's.
 */
import type { LoadedFont } from '@opensinnoh/contracts';

export type Inks = readonly string[];

export const RED = ['#ef2110', '#ffadbd'] as const;
export const BLUE = ['#0073ff', '#7bbdef'] as const;
/** The message window's palette (screen_indicators.NCLR, FieldMessage_AddWindow); then two blacks and two whites. */
const MESSAGE = ['', '', ...RED, ...BLUE, '#000000', '#000000', '#000000', '#000000', '#ffffff', '#ffbdc5', '#dedede', '#94d6ff'];

const bgr = (c: string) => parseInt(c.slice(5, 7) + c.slice(3, 5) + c.slice(1, 3), 16);

/** Recolours a canvas in place. */
export function recolour(canvas: HTMLCanvasElement, letters: string, shadow: string): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const [fg, bg] = [bgr(letters), bgr(shadow)];
  // A whole pixel at a time (alpha, blue, green, red): the Korean font's picture has 737,000 of them.
  const px = new Uint32Array(img.data.buffer);
  for (let i = 0; i < px.length; i++) {
    const p = px[i]!;
    if (p >>> 24) px[i] = (p & 0xff000000) | ((p & 0xff) < 140 ? fg : bg);
  }
  ctx.putImageData(img, 0, 0);
}

function atlas({ image }: LoadedFont, letters: string, shadow: string): HTMLCanvasElement {
  const src = image as ImageBitmap | HTMLImageElement | HTMLCanvasElement;
  const canvas = document.createElement('canvas');
  canvas.width = src.width;
  canvas.height = src.height;
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(src, 0, 0);
  recolour(canvas, letters, shadow);
  return canvas;
}

const made = new WeakMap<LoadedFont, Map<string, LoadedFont>>();

/** The font in a window's inks: made once for each window, a colour's atlas when a text first uses it. */
export function tint(font: LoadedFont, inks: Inks): LoadedFont {
  let fonts = made.get(font);
  if (!fonts) made.set(font, (fonts = new Map()));
  const key = inks.join();
  let f = fonts.get(key);
  if (!f) {
    const colors = new Map<number, HTMLCanvasElement>();
    const ink = (n: number) => {
      let canvas = colors.get(n);
      if (!canvas) colors.set(n, (canvas = atlas(font, inks[2 * n] ?? MESSAGE[2 * n]!, inks[2 * n + 1] ?? MESSAGE[2 * n + 1]!)));
      return canvas;
    };
    fonts.set(key, (f = { ...font, image: ink(0), ink, ...(font.menu ? { menu: tint(font.menu, inks) } : {}) }));
  }
  return f;
}
