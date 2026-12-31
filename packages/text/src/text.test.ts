import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { styleOf, withoutMarks, type LoadedFont, type NineSliceArt, type OverlayFrames, type ScriptView } from '@opensinnoh/contracts';
import { markedText, opText, spokenText, TextPrinter, toPrintOps, TEXT_SPEED, type PrinterInput } from './printer.ts';
import { layoutMessage, overflow, measureWith } from './layout.ts';
import { readNfgr, importFont } from './nfgr.ts';
import { encodePng } from './png.ts';
import { drawScriptOverlay, drawText, loadFont, textWidth, choiceRects, hitChoice } from './overlay.ts';

const idle = { pressed: false, held: false };
const press = { pressed: true, held: true };

/** A text's letters with the colour each is drawn in, and `*` for one of twice the height. */
const styled = (s: string) => {
  let [style, out] = ['', ''];
  for (const c of s) {
    const mark = styleOf(c);
    if (mark) style = `${mark.color}${mark.tall ? '*' : ''}`;
    else if (c === '\n') [style, out] = ['', `${out}/`];
    else out += c === ' ' ? ' ' : `${c}${style === '0' ? '' : style}`;
  }
  return out;
};

describe('colours and sizes', () => {
  it('a colour holds until the next code, over lines and pages, and every line carries its own', () => {
    const p = new TextPrinter(toPrintOps('a {color 2}{var 0}{color 0}!\nb{clear}{color 1}c\nd{scroll}e{color 0}f', ['X Y']), { speed: TEXT_SPEED.instant });
    const pages = [styled(p.text())];
    while (!p.done) {
      p.subStep(press);
      if (p.waiting || p.done) pages.push(styled(p.text()));
    }
    expect([...new Set(pages)]).toEqual(['a X2 Y2!/b', 'c1/d1', 'd1/e1f']);
  });

  it('no mark stands alone: not on a space, nor at a text\'s end', () => {
    expect(markedText('{color 2} a{color 0} b{color 1}')).toHaveLength(' a b'.length + 2 * 2);
    expect(markedText('{color 1}{color 0}ab')).toBe('ab');
  });

  it('{color 101} keeps a colour for the {color 255} inside a name with its article, which takes none by itself', () => {
    expect(styled(markedText('{color 101}{var 0}!', ['a {color 255}Gem{color 0}']))).toBe('a G1e1m1!');
    expect(styled(markedText('{var 0}!', ['a {color 255}Gem{color 0}']))).toBe('a Gem!');
  });

  it('print in the time any code takes, and the page to come is what is printed in the end', () => {
    const ticks = (markup: string) => {
      const p = new TextPrinter(toPrintOps(markup));
      const page = p.page();
      let n = 0;
      for (; !p.done; n++) {
        p.subStep(idle);
        expect(page.startsWith(p.text())).toBe(true);
      }
      expect(p.text()).toBe(page);
      return n;
    };
    expect(ticks('a{color 1}bc{color 0}d')).toBe(ticks('a{cursor_y 0}bc{cursor_y 0}d'));
    expect(ticks('{size 200}ab{size 100}')).toBe(ticks('{cursor_y 0}ab{cursor_y 0}'));
  });

  it('take no width, and are drawn from the colour\'s atlas; twice the height is the first two rows once and the rest doubled', () => {
    const image = (name: string) => ({ name, width: 16 }) as unknown as CanvasImageSource;
    const font = { ...loadFont({ chars: 'ab', widths: [6, 5], cellWidth: 8, cellHeight: 16 }, image('own')), ink: (n: number) => image(`ink ${n}`) };
    expect(textWidth(font, markedText('{color 1}a{size 200}b'))).toBe(11);
    const calls: unknown[][] = [];
    const ctx = fakeCtx([]);
    ctx.drawImage = ((img: { name: string }, ...rest: number[]) => calls.push([img.name, ...rest])) as never;
    drawText(ctx, font, markedText('a{color 2}b{color 0}{size 200}a'), 10, 20, 2);
    expect(calls).toEqual([
      ['own', 0, 0, 8, 16, 10, 20, 16, 32],
      ['ink 2', 8, 0, 8, 16, 22, 20, 16, 32],
      ['own', 0, 0, 8, 2, 32, 20, 16, 4],
      ['own', 0, 2, 8, 14, 32, 24, 16, 56],
    ]);
  });

  it('are not read out, nor are the pockets\' pictures; PKMN is', () => {
    expect(spokenText(markedText('A {color 2}♈{color 0}ITEMS Pocket\nof ₧₦ Trainer{cursor_x 9}B'))).toBe('A ITEMS Pocket\nof PKMN Trainer B');
    // The Korean ROM's signs.
    expect(spokenText('니드런㊚, 니드런㊛')).toBe('니드런♂, 니드런♀');
    // The French ROM's raised letters.
    expect(spokenText('Au 1¹ étage, la 1² Arène, le 2⁴ Badge')).toBe('Au 1er étage, la 1re Arène, le 2e Badge');
    // The Japanese ROM's male sign and long marks; a dash alone stays one.
    expect(spokenText('ニドラン㊚の　カ－ド　ど－－ん　－－－')).toBe('ニドラン♂の　カード　どーーん　－－－');
  });
});

describe('TextPrinter', () => {
  it('prints one char per 4 render calls at normal speed (first char at once)', () => {
    const p = new TextPrinter(toPrintOps('abc'));
    const seen: string[] = [];
    for (let i = 0; i < 16 && !p.done; i++) {
      p.subStep(idle);
      seen.push(p.text());
    }
    expect(seen.slice(0, 9)).toEqual(['a', 'a', 'a', 'a', 'ab', 'ab', 'ab', 'ab', 'abc']);
    expect(p.done).toBe(true);
  });

  it('{clear} waits for A/B, then starts a new page; {scroll} keeps the last line', () => {
    const p = new TextPrinter(toPrintOps('a\nb{scroll}c{clear}d'), { speed: TEXT_SPEED.fast });
    const run = (n: number) => {
      for (let i = 0; i < n; i++) p.subStep(idle);
    };
    run(10);
    expect([p.text(), p.waiting]).toEqual(['a\nb', true]);
    p.subStep(press);
    run(10);
    expect(p.text()).toBe('b\nc');
    expect(p.waiting).toBe(true);
    p.subStep(press);
    run(10);
    expect([p.text(), p.done]).toEqual(['d', true]);
  });

  it('auto-scroll (battle): {clear} goes on after 100 render calls, or at a fresh press with skip', () => {
    const calls = (opts: ConstructorParameters<typeof TextPrinter>[1], input: PrinterInput = idle) => {
      const p = new TextPrinter(toPrintOps('a{clear}b'), { speed: TEXT_SPEED.fast, ...opts });
      let n = 0;
      while (!p.done) {
        p.subStep(n === 2 ? input : idle);
        n++;
      }
      return n;
    };
    // a, {clear}, 100 waiting calls, the 101st goes on, b, the end.
    expect(calls({ autoScroll: { skip: false } })).toBe(105);
    expect(calls({ autoScroll: { skip: false } }, press)).toBe(105);
    expect(calls({ autoScroll: { skip: true } }, press)).toBe(5);
    expect(calls({ autoScroll: { skip: true }, speedUpOnTouch: true }, { pressed: false, held: false, touchPressed: true, touchHeld: true })).toBe(5);
    expect(calls({ autoScroll: { skip: true } }, { pressed: false, held: false, touchPressed: true, touchHeld: true })).toBe(105);
  });

  it('reports a press that ends a {clear}/{scroll} wait (SE_CONFIRM), not a speed-up or a run-out auto-scroll', () => {
    const presses = (opts: ConstructorParameters<typeof TextPrinter>[1], pressAt: (n: number, p: TextPrinter) => boolean) => {
      const p = new TextPrinter(toPrintOps('abc{scroll}d{clear}e'), { speed: TEXT_SPEED.normal, canSpeedUp: true, ...opts });
      const continued: number[] = [];
      for (let n = 0; !p.done && n < 1000; n++) if (p.subStep(pressAt(n, p) ? press : idle)) continued.push(n);
      expect(p.done).toBe(true);
      return continued.length;
    };
    // A press at each wait: one per page break.
    expect(presses({}, (_n, p) => p.waiting)).toBe(2);
    // Pressing to speed up the printing (never at a wait) reports nothing; the waits still need their presses.
    expect(presses({}, (n, p) => p.waiting || n % 2 === 0 && !p.waiting && n < 6)).toBe(2);
    // Battle auto-scroll left to run out: silent; ended early by a press: reported.
    expect(presses({ autoScroll: { skip: true } }, () => false)).toBe(0);
    expect(presses({ autoScroll: { skip: false } }, (_n, p) => p.waiting)).toBe(0);
    expect(presses({ autoScroll: { skip: true } }, (_n, p) => p.waiting)).toBe(2);
  });

  it('touch (battle flag): a held touch prints a char per call without a fresh press', () => {
    const run = (opts: ConstructorParameters<typeof TextPrinter>[1]) => {
      const p = new TextPrinter(toPrintOps('abcd'), opts);
      let n = 0;
      while (!p.done) {
        p.subStep({ pressed: false, held: false, touchPressed: n === 0, touchHeld: true });
        n++;
      }
      return n;
    };
    // Without the flag a char every 4 calls (a on call 1, d on 13, the end on 17).
    expect(run({ canSpeedUp: true })).toBe(17);
    expect(run({ canSpeedUp: true, speedUpOnTouch: true })).toBe(5);
  });

  it('a {clear} empties the window only when the next char prints (a message ending in one keeps its text)', () => {
    const p = new TextPrinter(toPrintOps('ab{clear}'), { speed: TEXT_SPEED.fast });
    while (!p.waiting) p.subStep(idle);
    p.subStep(press);
    while (!p.done) p.subStep(idle);
    expect(p.text()).toBe('ab');
  });

  it('expands template slots and fails on a missing one', () => {
    expect(new TextPrinter(toPrintOps('Hi {var 0}!', ['Ari']), { speed: 0 }).text()).toBe('Hi Ari!');
    expect(() => toPrintOps('Hi {var 1}', ['Ari'])).toThrow(/slot 1/);
  });
});

describe('layout', () => {
  const measure = (s: string) => s.length * 6;
  it('splits pages on {clear} and {scroll}', () => {
    const pages = layoutMessage('one\ntwo{scroll}three{clear}four {var 0}', ['Bo'], measure);
    expect(pages.map((p) => [p.lines.map((l) => l.text), p.end])).toEqual([
      [['one', 'two'], 'scroll'],
      [['two', 'three'], 'clear'],
      [['four Bo'], 'end'],
    ]);
    expect(pages[0]!.lines[0]!.width).toBe(18);
  });
  it('reports overflow', () => {
    expect(overflow(layoutMessage('a\nb\nc', [], measure))).toHaveLength(1);
    expect(overflow(layoutMessage('x'.repeat(40), [], measure))).toHaveLength(1);
    expect(overflow(layoutMessage('fits', [], measure))).toEqual([]);
  });
  it('measures with font widths', () => {
    const m = measureWith({ cellWidth: 8, glyph: new Map([['a', { index: 0, width: 5 }]]) });
    expect(m('aa?')).toBe(18);
  });
});

/** Synthetic NFGR (our own writer): 2 glyphs of 2×2 tiles. */
function makeNfgr(): Uint8Array {
  const glyphs = 2;
  const header = 16;
  const widthOffset = header + glyphs * 64;
  const b = new Uint8Array(widthOffset + glyphs);
  const v = new DataView(b.buffer);
  v.setUint32(0, header, true);
  v.setUint32(4, widthOffset, true);
  v.setUint32(8, glyphs, true);
  b.set([16, 16, 2, 2], 12);
  // glyph 0, tile 0, row 0: pixels 0..3 = 1,2,3,0 (second byte), pixels 4..7 = 1,0,0,0 (first byte)
  b[header + 1] = 0b01_10_11_00;
  b[header] = 0b01_00_00_00;
  // glyph 1, tile 3 (bottom right), row 7: pixel 7 = 2
  b[header + 64 + 3 * 16 + 7 * 2] = 0b00_00_00_10;
  b[widthOffset] = 6;
  b[widthOffset + 1] = 9;
  return b;
}

describe('NFGR', () => {
  it('reads 2bpp glyphs', () => {
    const f = readNfgr(makeNfgr());
    expect([f.numGlyphs, f.cellWidth, f.cellHeight, f.widths]).toEqual([2, 16, 16, [6, 9]]);
    expect([...f.pixels.subarray(0, 8)]).toEqual([1, 2, 3, 0, 1, 0, 0, 0]);
    expect(f.pixels[256 + 15 * 16 + 15]).toBe(2);
  });
  it('reads widths given by ranges of glyphs, as the Korean fonts have them', () => {
    const plain = makeNfgr().subarray(0, 16 + 2 * 64);
    const ranged = (last: number, ...bytes: number[]) => {
      const table = new Uint8Array(4 + 4 + 8 * 2 + bytes.length);
      const v = new DataView(table.buffer);
      v.setUint32(0, table.length - 4, true);
      v.setUint32(4, 2, true);
      // Glyph 0 from the bytes at 20, the rest 12 wide.
      [1, 0xffff, 20, 0, last, 12].forEach((n, i) => v.setUint16(8 + i * 2, n, true));
      table.set(bytes, 24);
      return new Uint8Array([...plain, ...table]);
    };
    expect(readNfgr(ranged(2, 7)).widths).toEqual([7, 12]);
    expect(() => readNfgr(ranged(1, 7))).toThrow(/1 widths for 2 glyphs/);
    expect(() => readNfgr(ranged(2))).toThrow(/width range 0/);
  });
  it('imports a font record and a valid PNG atlas', () => {
    const { record, png, skipped } = importFont(makeNfgr(), new Map([[1, 'A'], [2, 'B']]));
    expect(record).toMatchObject({ cellWidth: 16, cellHeight: 16, chars: 'AB', widths: [6, 9] });
    expect(skipped).toBe(0);
    const { width, height, rgba } = decodePng(png);
    expect([width, height]).toEqual([256, 16]);
    expect([...rgba.subarray(0, 4)]).toEqual([72, 72, 72, 255]);
    expect(rgba[3 * 4 + 3]).toBe(0);
  });
});

/** Test-only PNG reader for our own encoder's output (filter 0). */
function decodePng(png: Uint8Array) {
  const v = new DataView(png.buffer, png.byteOffset);
  const width = v.getUint32(16);
  const height = v.getUint32(20);
  let o = 8;
  let idat: Uint8Array = new Uint8Array();
  while (o < png.length) {
    const len = v.getUint32(o);
    const type = String.fromCharCode(...png.subarray(o + 4, o + 8));
    if (type === 'IDAT') idat = png.subarray(o + 8, o + 8 + len);
    o += 12 + len;
  }
  const raw = inflateSync(idat);
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) rgba.set(raw.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)), y * width * 4);
  return { width, height, rgba };
}

describe('png', () => {
  it('round-trips through zlib', () => {
    const rgba = new Uint8Array(70000 * 4).map((_, i) => i & 0xff);
    const back = decodePng(encodePng(70000, 1, rgba));
    // Compare all 280,000 bytes natively; generic deep equality walks every typed-array property.
    expect(Buffer.from(back.rgba).equals(Buffer.from(rgba))).toBe(true);
  }, 30_000);
});

describe('drawScriptOverlay', () => {
  it('an ASCII apostrophe draws as the font\'s typographic one ("DON\'T" had a cell-wide gap)', () => {
    const font = loadFont({ chars: 'DNT\u2019', widths: [6, 6, 6, 2], cellWidth: 8, cellHeight: 16 }, { width: 64 } as unknown as CanvasImageSource);
    expect(font.glyph.get("'")).toEqual(font.glyph.get('\u2019'));
  });

  it('draws message glyphs and the yes/no box at integer scale, bottom-centred', () => {
    const calls: unknown[][] = [];
    const ctx = {
      canvas: { width: 512, height: 384 },
      save() {},
      restore() {},
      beginPath() {},
      rect() {},
      clip() {},
      imageSmoothingEnabled: true,
      fillStyle: '',
      fillRect: (...a: unknown[]) => calls.push(['fillRect', ...a]),
      drawImage: (...a: unknown[]) => calls.push(['drawImage', ...a.slice(1)]),
    } as unknown as CanvasRenderingContext2D;
    const font: LoadedFont = loadFont({ chars: 'HiYESNO', widths: [6, 3, 6, 6, 6, 6, 6], cellWidth: 8, cellHeight: 16 }, { width: 64 } as unknown as CanvasImageSource);
    const view: ScriptView = { message: { text: 'Hi', waitingForInput: true }, yesNo: { yes: 'YES', no: 'NO', cursor: 1 }, menu: null, panel: { kind: 'idle', title: '' }, app: null };
    drawScriptOverlay(ctx, view, font, 2);
    const glyphs = calls.filter((c) => c[0] === 'drawImage');
    // 'H' at message box (16,152) → canvas (32,304), 'i' after 6 px → x 44.
    expect(glyphs[0]).toEqual(['drawImage', 0, 0, 8, 16, 32, 304, 16, 32]);
    expect(glyphs[1]).toEqual(['drawImage', 8, 0, 8, 16, 44, 304, 16, 32]);
    expect(glyphs).toHaveLength(2 + 3 + 2);
    expect(() => drawScriptOverlay(ctx, view, font, 1.5)).toThrow();
  });

  it('draws a scripted menu: entries 12 px in, the cursor on its row, and list scroll marks', () => {
    const calls: unknown[][] = [];
    const ctx = fakeCtx(calls);
    const font: LoadedFont = loadFont({ chars: 'YESNO', widths: [6, 6, 6, 6, 6], cellWidth: 8, cellHeight: 16 }, { width: 64 } as unknown as CanvasImageSource);
    const view: ScriptView = { message: null, yesNo: null, menu: { entries: ['YES', 'NO', 'NO'], cursor: 1, columns: 1, rows: 2, top: 1, x: 200, y: 8, width: 40 }, panel: { kind: 'idle', title: '' }, app: null };
    drawScriptOverlay(ctx, view, font, 2);
    const glyphs = calls.filter((c) => c[0] === 'drawImage');
    // Entries 1 and 2 are visible (top = 1): 'N' of entry 1 at (212, 8) → canvas (424, 16).
    expect(glyphs).toHaveLength(4);
    expect(glyphs[0]).toEqual(['drawImage', 24, 0, 8, 16, 424, 16, 16, 32]);
    // The up scroll mark is drawn above the window (a 7 px row at y 8 - 5 + 3 = 6 → canvas 12).
    expect(calls).toContainEqual(['fillRect', 2 * (200 + 40 - 8), 12, 14, 2]);
    // On the Underground's dark frames the marks take the text's colour.
    const inks = (frames?: OverlayFrames) => {
      const used = new Set<unknown>();
      const c = fakeCtx([]);
      const fillRect = c.fillRect.bind(c);
      c.fillRect = (...r) => (used.add(c.fillStyle), fillRect(...r));
      drawScriptOverlay(c, view, font, 2, frames);
      return used;
    };
    const art: NineSliceArt = { image: {} as CanvasImageSource, width: 24, height: 24, slice: [8, 8, 8, 8] };
    expect(inks().has('#ffffff')).toBe(false);
    expect([...inks({ message: art, window: art, ink: '#ffffff' })]).toEqual(['#ffffff']);
  });

  it('draws the current-floor window: framed, each line at its offset in the interior', () => {
    const calls: unknown[][] = [];
    const ctx = fakeCtx(calls);
    const font: LoadedFont = loadFont({ chars: 'C2F', widths: [6, 6, 6], cellWidth: 8, cellHeight: 16 }, { width: 64 } as unknown as CanvasImageSource);
    const floorWindow = { x: 160, y: 8, width: 88, height: 32, lines: [{ text: 'C', x: 0, y: 0 }, { text: '2F', x: 32, y: 16 }] };
    drawScriptOverlay(ctx, { message: null, yesNo: null, menu: null, floorWindow, panel: { kind: 'idle', title: '' }, app: null }, font, 2);
    const glyphs = calls.filter((c) => c[0] === 'drawImage');
    // 'C' at (160, 8) → canvas (320, 16); '2' at (192, 24) → canvas (384, 48).
    expect(glyphs).toEqual([
      ['drawImage', 0, 0, 8, 16, 320, 16, 16, 32],
      ['drawImage', 8, 0, 8, 16, 384, 48, 16, 32],
      ['drawImage', 16, 0, 8, 16, 396, 48, 16, 32],
    ]);
    // The frame's border, 6 px around the interior.
    expect(calls).toContainEqual(['fillRect', 2 * (160 - 6), 2 * (8 - 6), 2 * (88 + 12), 2 * (32 + 12)]);
  });

  it('draws the money window: framed, the label at the top left and the amount right-aligned on line 2', () => {
    const calls: unknown[][] = [];
    const ctx = fakeCtx(calls);
    const font: LoadedFont = loadFont({ chars: 'M$12 ', widths: [7, 5, 6, 6, 4], cellWidth: 8, cellHeight: 16 }, { width: 64 } as unknown as CanvasImageSource);
    const moneyWindow = { x: 8, y: 8, width: 80, height: 32, label: 'M', amount: '$  12' };
    drawScriptOverlay(ctx, { message: null, yesNo: null, menu: null, moneyWindow, panel: { kind: 'idle', title: '' }, app: null }, font, 2);
    const glyphs = calls.filter((c) => c[0] === 'drawImage');
    // 'M' at (8, 8) → canvas (16, 16). The amount is 5 + 4 + 4 + 6 + 6 = 25 px wide: it starts at 8 + 80 - 25 = 63, y 24.
    expect(glyphs[0]).toEqual(['drawImage', 0, 0, 8, 16, 16, 16, 16, 32]);
    expect(glyphs[1]).toEqual(['drawImage', 8, 0, 8, 16, 126, 48, 16, 32]);
    expect(glyphs.at(-1)).toEqual(['drawImage', 24, 0, 8, 16, 2 * (88 - 6), 48, 16, 32]);
    expect(calls).toContainEqual(['fillRect', 2 * (8 - 6), 2 * (8 - 6), 2 * (80 + 12), 2 * (32 + 12)]);
  });

  it('draws signposts distinctly: a map sign has its picture board and slides with its offset', () => {
    const calls: unknown[][] = [];
    const ctx = fakeCtx(calls);
    const fills: string[] = [];
    Object.defineProperty(ctx, 'fillStyle', { set: (v: string) => fills.push(v), get: () => '' });
    const font: LoadedFont = loadFont({ chars: 'Hi', widths: [6, 3], cellWidth: 8, cellHeight: 16 }, { width: 64 } as unknown as CanvasImageSource);
    const sign = (kind: 'map' | 'landmark', offset: number): ScriptView => ({ message: { text: 'Hi', waitingForInput: false, signpost: { kind, offset } }, yesNo: null, menu: null, panel: { kind: 'idle', title: '' }, app: null });
    drawScriptOverlay(ctx, sign('map', 16), font, 2);
    // Map sign text window at (72, 152), 16 px low → canvas (144, 336).
    expect(calls.filter((c) => c[0] === 'drawImage')[0]).toEqual(['drawImage', 0, 0, 8, 16, 144, 336, 16, 32]);
    expect(fills).toContain('#704828');
    expect(fills).toContain('#c05030'); // the map picture
    fills.length = 0;
    calls.length = 0;
    drawScriptOverlay(ctx, sign('landmark', 0), font, 2);
    expect(calls.filter((c) => c[0] === 'drawImage')[0]).toEqual(['drawImage', 0, 0, 8, 16, 32, 304, 16, 32]);
    expect(fills).toContain('#38485c');
    expect(fills).not.toContain('#704828');
  });

  it("draws a sign on the ROM's board: its picture at the left, its text in the board's font, all as low as it slides", () => {
    const calls: unknown[][] = [];
    const ctx = fakeCtx(calls);
    const image = (name: string) => ({ name, width: 64 }) as unknown as CanvasImageSource;
    const font = (name: string) => loadFont({ chars: 'Hi', widths: [6, 3], cellWidth: 8, cellHeight: 16 }, image(name));
    const art = (name: string) => ({ image: image(name), width: 24, height: 24, slice: [8, 8, 8, 8] as [number, number, number, number] });
    const cells = [{ x: 0, y: 0, w: 48, h: 32 }, { x: 48, y: 0, w: 48, h: 32 }];
    const frames = { message: art('message'), window: art('window'), signs: { arrow: { board: art('board'), font: font('sign'), pictures: { image: image('pictures'), cells } } } };
    const sign = (picture?: number): ScriptView => ({ message: { text: 'Hi', waitingForInput: false, signpost: { kind: 'arrow', offset: 16, ...(picture === undefined ? {} : { picture }) } }, yesNo: null, menu: null, panel: { kind: 'idle', title: '' }, app: null });
    const named: unknown[][] = [];
    ctx.drawImage = ((img: { name: string }, ...rest: number[]) => named.push([img.name, ...rest])) as never;
    drawScriptOverlay(ctx, sign(1), font('plain'), 2, frames);
    expect(named.filter((c) => c[0] === 'pictures')).toEqual([['pictures', 48, 0, 48, 32, 32, 336, 96, 64]]);
    expect(named.find((c) => c[0] === 'sign')).toEqual(['sign', 0, 0, 8, 16, 144, 336, 16, 32]);
    expect(new Set(named.map((c) => c[0]))).toEqual(new Set(['board', 'pictures', 'sign']));
    named.length = 0;
    drawScriptOverlay(ctx, sign(), font('plain'), 2, frames);
    expect(new Set(named.map((c) => c[0]))).toEqual(new Set(['board', 'sign']));
    expect(() => drawScriptOverlay(ctx, sign(2), font('plain'), 2, frames)).toThrow('no picture 2');
  });

  it("draws the waiting arrow on the frame's right while the text waits, in the frame's art, and the font's menu cursor", () => {
    const image = (name: string) => ({ name, width: 64 }) as unknown as CanvasImageSource;
    const font = loadFont({ chars: 'Hi‣', widths: [6, 3, 6], cellWidth: 8, cellHeight: 16 }, image('font'));
    const art: NineSliceArt = { image: image('frame'), width: 24, height: 24, slice: [8, 8, 8, 8] };
    const arrow = (name: string) => ({ image: image(name), cells: [0, 1, 2].map((i) => ({ x: i * 16, y: 0, w: 16, h: 16, ox: 3, oy: 0 })) });
    const frames: OverlayFrames = { message: art, window: art, arrow: arrow('arrow'), dial: { image: image('dial'), cells: Array.from({ length: 8 }, (_, i) => ({ x: i * 16, y: 0, w: 16, h: 16, ox: 0, oy: 0 })) }, signs: { scrolling: { board: art, font, arrow: arrow('blue') } } };
    const draw = (view: Partial<ScriptView>) => {
      const named: unknown[][] = [];
      const ctx = fakeCtx([]);
      ctx.drawImage = ((img: { name: string }, ...rest: number[]) => named.push([img.name, ...rest])) as never;
      drawScriptOverlay(ctx, { message: null, yesNo: null, menu: null, panel: { kind: 'idle', title: '' }, app: null, ...view }, font, 2, frames);
      return named.filter((c) => c[0] !== 'frame');
    };
    // The box's interior ends at x 232: 8 on, less the cell's origin, and 16 down.
    expect(draw({ message: { text: '', waitingForInput: true, arrow: 1 } })).toEqual([['arrow', 16, 0, 16, 16, 2 * 237, 2 * 168, 32, 32]]);
    expect(draw({ message: { text: '', waitingForInput: true, arrow: 2, signpost: { kind: 'scrolling', offset: 0 } } })[0]!.slice(0, 2)).toEqual(['blue', 32]);
    // While the game saves, the dial's picture in the arrow's place.
    expect(draw({ message: { text: '', waitingForInput: false }, savingIcon: 5 })).toEqual([['dial', 80, 0, 16, 16, 2 * 240, 2 * 168, 32, 32]]);
    // A script's own wait for a button shows none (its printer is done).
    expect(draw({ message: { text: '', waitingForInput: true } })).toEqual([]);
    expect(draw({ yesNo: { yes: 'H', no: 'i', cursor: 1 } }).at(-1)).toEqual(['font', 16, 0, 8, 16, 400, 240, 16, 32]);
  });

  it('{cursor_x} starts the next glyph at that column of the window, in messages and menus, and prints as any other code does', () => {
    const wide = loadFont({ chars: 'ab$1', widths: [6, 6, 6, 6], cellWidth: 8, cellHeight: 16 }, { width: 32 } as never);
    const page = toPrintOps('ab{cursor_x 40}$1').map(opText).join('');
    expect(measureWith(wide)(page)).toBe(52);
    expect(withoutMarks(page)).toBe('ab $1');
    const printer = new TextPrinter(toPrintOps('ab{cursor_x 40}$1'), { speed: TEXT_SPEED.instant });
    expect(printer.text()).toBe(page);
    const steps = (markup: string) => {
      const p = new TextPrinter(toPrintOps(markup));
      let n = 0;
      for (; !p.done; n++) p.subStep(idle);
      return n;
    };
    expect(steps('ab{cursor_x 40}$1')).toBe(steps('ab{color 1}$1'));
    const xs = (view: Partial<ScriptView>) => {
      const at: number[] = [];
      const ctx = fakeCtx([]);
      ctx.drawImage = ((_: unknown, sx: number, _sy: number, _w: number, _h: number, dx: number) => sx < 32 && at.push(dx / 2)) as never;
      drawScriptOverlay(ctx, { message: null, yesNo: null, menu: null, panel: { kind: 'idle', title: '' }, app: null, ...view }, wide, 2);
      return at;
    };
    expect(xs({ message: { text: page, waitingForInput: false } })).toEqual([16, 22, 56, 62]);
    // A menu's text starts 12 px in, for its cursor; its columns count from the window's edge.
    expect(xs({ menu: { x: 100, y: 8, width: 64, rows: 1, columns: 1, entries: [page], cursor: 0, top: 0 } })).toEqual([112, 118, 140, 146]);
  });

  it('panel choice hit-testing', () => {
    const rects = choiceRects(3);
    expect(rects).toHaveLength(3);
    expect(hitChoice(3, { x: rects[1]!.x + 2, y: rects[1]!.y + 2 })).toBe(1);
    expect(hitChoice(3, { x: 0, y: 0 })).toBe(-1);
  });
});

function fakeCtx(calls: unknown[][]): CanvasRenderingContext2D {
  return {
    canvas: { width: 512, height: 384 },
    save() {},
    restore() {},
    beginPath() {},
    rect() {},
    clip() {},
    imageSmoothingEnabled: true,
    fillStyle: '',
    fillRect: (...a: unknown[]) => calls.push(['fillRect', ...a]),
    drawImage: (...a: unknown[]) => calls.push(['drawImage', ...a.slice(1)]),
  } as unknown as CanvasRenderingContext2D;
}
