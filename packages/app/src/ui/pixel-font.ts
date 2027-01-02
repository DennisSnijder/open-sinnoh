/**
 * The game's own fonts in DOM UI (messages in the message font, everything else in the menus' font, which is another one in
 * the Japanese and Korean games): labels are small canvases drawn with the imported bitmap font at an integer device-pixel scale (crisp at any devicePixelRatio), recoloured per palette.
 * Each label also carries its text in a visually hidden span, so it has an accessible name.
 */
import { styleOf, type LoadedFont } from '@opensinnoh/contracts';
import { drawText, LINE_HEIGHT, spokenText, textWidth } from '@opensinnoh/text';
import { BLUE, RED, tint, type Inks } from '../tint.ts';

const INK = ['#484848', '#d0d0c8'] as const;

/** Letter and shadow colours (the font's picture has two inks: dark letters, light shadow), then those of `{color 1}` on (tint.ts `Inks`). */
export const PALETTES = {
  /** Dark text on the paper windows (the DS look). */
  ink: INK,
  /** The same in a menu's window, whose palette (font.NCLR) has green before blue. */
  menu: [...INK, ...RED, '#29d619', '#9cef8c', ...BLUE],
  /** Where blue is the first colour and red the second: the sign of a gender. */
  gender: [...INK, ...BLUE, ...RED],
  /** A contest's windows (contest_bg.narc). */
  contest: [...INK, '#ff0000', '#ef8484', '#104aff', '#8cadff'],
  /** The credits (ending.narc text.NCLR). */
  credits: ['#e6e6e6', '#424242', '#ffdede', '#b56363', '#dedeff', '#636bb5'],
  /** Light text on the slate title bars. */
  light: ['#f8f8f8', '#5a6070'],
  /** The selected row. */
  focus: ['#283048', '#b8c8e8'],
  /** Pokétch LCD. */
  lcd: ['#203820', '#88b088'],
  /** The options' chosen value (the system font's colours 3 and 4: options_menu.c TEXT_COLOR(3, 4, 15)). */
  chosen: ['#d03830', '#f0c0b8'],
  /** Muted (disabled, hints). */
  muted: ['#8a8a90', '#e4e4de'],
  /** The main menu's player info, by gender (decomp RenderContinueOption TEXT_COLOR(7, 8, 15) / (3, 4, 15)). */
  male: ['#3058c8', '#b8c8f0'],
  female: ['#d03830', '#f0c0b8'],
} as const;
/** The Underground windows' colours after their own ink (ug_trap text_window.NCLR): the spheres' names. */
export const UNDERGROUND_INKS = ['#ff8c8c', '#ad6384', '#73bdff', '#637bbd', '#84ff7b', '#6ba57b', '#ffcef7', '#ad8cbd'] as const;
/** A named palette, or a sheet's own inks (`Ui2dSheet.textColors`, e.g. the trainer card). */
export type Palette = keyof typeof PALETTES | Inks;
export const inksOf = (p: Palette): Inks => (typeof p === 'string' ? PALETTES[p] : p);

/** What writes on a `panel`. */
const writers = new WeakMap<HTMLCanvasElement, (text: string) => void>();
/** Puts another text on a `PixelFont.panel`. */
export const rewrite = (panel: HTMLCanvasElement, text: string): void => writers.get(panel)!(text);

/**
 * What a line is broken into, with where each starts: at its spaces, and after the full-width ones that Japanese text has
 * between its words, which stay with the word before them.
 */
export const wordsOf = (line: string): { word: string; start: number }[] => [...line.matchAll(/[^ \u3000]*\u3000+|[^ \u3000]+/g)].map((m) => ({ word: m[0], start: m.index }));

export class PixelFont {
  private readonly font: LoadedFont;
  /** The message font, for messages in their box; this one is the menus'. */
  readonly messages: PixelFont;

  constructor({ menu, ...font }: LoadedFont) {
    this.font = menu ?? font;
    this.messages = menu ? new PixelFont(font) : this;
  }

  /** Width of a line in font pixels (unknown characters take a cell, as `drawText` does). */
  measure(s: string): number {
    return textWidth(this.font, s);
  }

  /** A canvas showing `text` (lines split on \n) at `scale` CSS px per font pixel, snapped to whole device pixels. */
  canvas(text: string, palette: Palette, scale: number): HTMLCanvasElement {
    const lines = text.split('\n');
    const width = Math.max(1, ...lines.map((l) => this.measure(l)));
    // Letters of twice the height stand over two lines.
    const height = (lines.length + Number(Array.from(lines.at(-1)!).some((c) => styleOf(c)?.tall))) * LINE_HEIGHT;
    const dpr = devicePixelRatio || 1;
    const k = Math.max(1, Math.round(scale * dpr));
    const canvas = document.createElement('canvas');
    canvas.width = width * k;
    canvas.height = height * k;
    canvas.style.width = `${(width * k) / dpr}px`;
    canvas.style.height = `${(height * k) / dpr}px`;
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const font = tint(this.font, inksOf(palette));
    lines.forEach((line, i) => drawText(ctx, font, line, 0, i * LINE_HEIGHT * k, k));
    return canvas;
  }

  /** Draws one line onto a canvas at an integer scale (e.g. the Pokétch LCD at 1:1). */
  draw(ctx: CanvasRenderingContext2D, text: string, palette: Palette, x: number, y: number, scale = 1): void {
    ctx.imageSmoothingEnabled = false;
    drawText(ctx, tint(this.font, inksOf(palette)), text, x, y, scale);
  }

  /**
   * Text that wraps to its box, as the DS's fixed-width windows break it: one canvas per word in a wrapping
   * row, a space's width apart. `lines` keeps the text's own line breaks (each line wraps only when it does
   * not fit: messages); otherwise the lines are joined and reflowed (descriptions).
   */
  flow(text: string, palette: Palette, scale: number, lines: boolean, className = 'px-flow'): HTMLSpanElement {
    const span = document.createElement('span');
    span.className = className;
    const dpr = devicePixelRatio || 1;
    const k = Math.max(1, Math.round(scale * dpr));
    span.style.setProperty('--space', `${(this.measure(' ') * k) / dpr}px`);
    // A word is drawn by itself: in the style of the words before it.
    let mark = '';
    const word = (w: string) => {
      const canvas = this.canvas(mark + w, palette, scale);
      mark = Array.from(w).filter(styleOf).at(-1) ?? mark;
      return canvas;
    };
    const row = (words: readonly { word: string }[]) => {
      const r = document.createElement('span');
      r.className = 'px-flow-line';
      r.style.minHeight = `${(LINE_HEIGHT * k) / dpr}px`;
      for (const w of words) {
        const canvas = word(w.word);
        // The full-width space it ends with is the whole gap.
        if (w.word.endsWith('\u3000')) canvas.style.marginRight = 'calc(-1 * var(--space))';
        r.append(canvas);
      }
      // A Japanese message's line may be a pixel or two wider than its window: the empty edge of its last letter, which the game cuts off.
      const last = r.lastElementChild as HTMLElement | null;
      if (lines && last && words.at(-1)!.word.at(-1)! > '\u3000') last.style.marginRight = `${(-2 * k) / dpr}px`;
      return r;
    };
    const paragraphs = lines ? text.split('\n') : [text.replace(/\n/g, ' ')];
    for (const p of paragraphs) span.append(row(wordsOf(p)));
    const hidden = document.createElement('span');
    hidden.className = 'sr-only';
    hidden.textContent = spokenText(text).replace(/\n/g, ' ');
    span.append(hidden);
    return span;
  }

  /**
   * `flow` for a text that changes while the page stays (the description of the item under the cursor): it breaks the
   * lines as `flow` does in a box `width` CSS px wide, and draws all of them on one canvas, so another text (`rewrite`)
   * changes no element's size. The words are the canvas's content, which a screen reader reads.
   */
  panel(text: string, palette: Palette, scale: number, width: number, height: number): HTMLCanvasElement {
    const dpr = devicePixelRatio || 1;
    const k = Math.max(1, Math.round(scale * dpr));
    const canvas = document.createElement('canvas');
    canvas.className = 'px-panel';
    canvas.setAttribute('role', 'none');
    const words = document.createTextNode('');
    canvas.append(words);
    const font = tint(this.font, inksOf(palette));
    const space = this.measure(' ');
    // As wide as the box to a 64th of a px, the browser's smallest length.
    const room = ((width + 1 / 64) * dpr) / k;
    const size = (h: number) => {
      canvas.width = Math.floor(width * dpr);
      canvas.height = h * k;
      canvas.style.width = `${canvas.width / dpr}px`;
      canvas.style.height = `${canvas.height / dpr}px`;
    };
    size(height);
    writers.set(canvas, (s) => {
      words.data = spokenText(s).replace(/\n/g, ' ');
      // A word is drawn by itself, as `flow` does.
      let mark = '';
      const lines: [word: string, x: number][][] = [];
      for (const paragraph of s.split('\n')) {
        let line: [string, number][] = [];
        let x = 0;
        lines.push(line);
        for (const { word } of wordsOf(paragraph)) {
          const w = this.measure(word);
          if (line.length && x + this.measure(word.replace(/\u3000+$/, '')) > room) {
            lines.push((line = []));
            x = 0;
          }
          line.push([mark + word, x]);
          mark = Array.from(word).filter(styleOf).at(-1) ?? mark;
          x += w + (word.endsWith('\u3000') ? 0 : space);
        }
      }
      const ctx = canvas.getContext('2d')!;
      // A text longer than its box runs on under it.
      const needed = Math.max(height, lines.length * LINE_HEIGHT);
      if (canvas.height !== needed * k) size(needed);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      lines.forEach((line, i) => line.forEach(([word, x]) => drawText(ctx, font, word, x * k, i * LINE_HEIGHT * k, k)));
    });
    rewrite(canvas, text);
    return canvas;
  }

  /** A label element: the pixel canvas plus the same text for assistive technology. */
  label(text: string, palette: Palette, scale: number, className = 'px'): HTMLSpanElement {
    const span = document.createElement('span');
    span.className = className;
    const hidden = document.createElement('span');
    hidden.className = 'sr-only';
    hidden.textContent = spokenText(text).replace(/\n/g, ' ');
    span.append(this.canvas(text, palette, scale), hidden);
    return span;
  }
}
