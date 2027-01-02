/**
 * Two-ink art (dark letters, light shadow) in a window's colours, the one way every text gets them. A window's inks are a
 * flat list like the DS's palette behind it (render_text.c): colour N's letters at 2N, its shadow at 2N + 1. Colour 0 is
 * the window's own ink, the others are what `{color N}` picks; those a window does not name are the message window's.
 */
import type { Font, GlyphPictures, LoadedFont } from '@opensinnoh/contracts';
import { loadFont } from '@opensinnoh/text';

export type Inks = readonly string[];

export const RED = ['#ef2110', '#ffadbd'] as const;
export const BLUE = ['#0073ff', '#7bbdef'] as const;
/** The message window's palette (screen_indicators.NCLR, FieldMessage_AddWindow); then two blacks and two whites. */
const MESSAGE = ['', '', ...RED, ...BLUE, '#000000', '#000000', '#000000', '#000000', '#ffffff', '#ffbdc5', '#dedede', '#94d6ff'];

const bgr = (c: string) => parseInt(c.slice(5, 7) + c.slice(3, 5) + c.slice(1, 3), 16);

/** Of the two inks of a picture's pixel, the letters' (the dark one). */
const isLetter = (pixel: number) => (pixel & 0xff) < 140;

/** Recolours a canvas in place. */
export function recolour(canvas: HTMLCanvasElement, letters: string, shadow: string): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const [fg, bg] = [bgr(letters), bgr(shadow)];
  // A whole pixel at a time: alpha, blue, green, red.
  const px = new Uint32Array(img.data.buffer);
  for (let i = 0; i < px.length; i++) {
    const p = px[i]!;
    if (p >>> 24) px[i] = (p & 0xff000000) | (isLetter(p) ? fg : bg);
  }
  ctx.putImageData(img, 0, 0);
}

/** Glyphs on one canvas, 16 to a row as in the font's own picture. */
const COLUMNS = 16;
const SHEET = 64;

/** A font's glyphs in two colours, each painted when a text first uses it. `pixels`: a byte each, 1 a letter's, 2 its shadow's, glyph after glyph. */
function painted({ cellWidth: w, cellHeight: h }: Pick<Font, 'cellWidth' | 'cellHeight'>, pixels: Uint8Array, letters: string, shadow: string): GlyphPictures {
  const colours = [0, 0xff000000 | bgr(letters), 0xff000000 | bgr(shadow)];
  const made = new Map<number, ReturnType<GlyphPictures>>();
  let ctx: CanvasRenderingContext2D;
  return (index) => {
    let glyph = made.get(index);
    if (!glyph) {
      const at = made.size % SHEET;
      if (at === 0) {
        const canvas = document.createElement('canvas');
        canvas.width = COLUMNS * w;
        canvas.height = (SHEET / COLUMNS) * h;
        ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      }
      glyph = { image: ctx.canvas, x: (at % COLUMNS) * w, y: Math.floor(at / COLUMNS) * h };
      const cell = new ImageData(w, h);
      const px = new Uint32Array(cell.data.buffer);
      for (let i = 0; i < px.length; i++) px[i] = colours[pixels[index * w * h + i]!]!;
      ctx.putImageData(cell, glyph.x, glyph.y);
      made.set(index, glyph);
    }
    return glyph;
  };
}

/** Each font's glyphs by their colours, which all its windows share; a font is known by its `glyph` map, the same in every copy of it. */
const painters = new WeakMap<LoadedFont['glyph'], (letters: string, shadow: string) => GlyphPictures>();

/** The font of a record in a window's inks. Its picture is read once and let go. */
export function readFont(record: Font, picture: ImageBitmap, inks: Inks): LoadedFont {
  const { cellWidth: w, cellHeight: h } = record;
  const canvas = document.createElement('canvas');
  canvas.width = picture.width;
  canvas.height = picture.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(picture, 0, 0);
  const px = new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
  const columns = Math.floor(canvas.width / w);
  const pixels = new Uint8Array(record.widths.length * w * h);
  for (let glyph = 0, i = 0; glyph < record.widths.length; glyph++) {
    const corner = Math.floor(glyph / columns) * h * canvas.width + (glyph % columns) * w;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) {
        const p = px[corner + y * canvas.width + x]!;
        if (p >>> 24) pixels[i] = isLetter(p) ? 1 : 2;
      }
  }
  picture.close();
  canvas.width = 0;
  const made = new Map<string, GlyphPictures>();
  const paint = (letters: string, shadow: string) => {
    const key = letters + shadow;
    let glyphs = made.get(key);
    if (!glyphs) made.set(key, (glyphs = painted(record, pixels, letters, shadow)));
    return glyphs;
  };
  const font = loadFont(record, (n) => paint(...inkOf(inks, n)));
  painters.set(font.glyph, paint);
  return font;
}

const inkOf = (inks: Inks, n: number): [letters: string, shadow: string] => [inks[2 * n] ?? MESSAGE[2 * n]!, inks[2 * n + 1] ?? MESSAGE[2 * n + 1]!];

/** The font, and its menus' font, in a window's inks. */
export function tint(font: LoadedFont, inks: Inks): LoadedFont {
  const paint = painters.get(font.glyph)!;
  return { ...font, ink: (n) => paint(...inkOf(inks, n)), ...(font.menu ? { menu: tint(font.menu, inks) } : {}) };
}
