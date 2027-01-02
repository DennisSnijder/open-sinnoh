/**
 * A font's glyphs are painted in a colour when a text first uses them (app tint.ts). On a made-up font as large as the Korean
 * game's: texts look as if drawn from a whole recoloured picture of it, and what is kept is the glyphs they used.
 */
import { expect, test } from '@playwright/test';

test('a text paints the glyphs it uses, once for each pair of colours', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'the same on both');
  await page.goto('/?packs=fixture&replay');
  const result = await page.evaluate(async () => {
    const { drawText } = (await new Function('return import("/__test/text.js")')()) as typeof import('../../packages/text/src/index.ts');
    const { readFont, tint } = (await new Function('return import("/__test/tint.js")')()) as typeof import('../../packages/app/src/tint.ts');
    const { styleMark } = (await new Function('return import("/__test/contracts.js")')()) as typeof import('../../packages/contracts/src/index.ts');
    const GLYPHS = 3440;
    const canvasOf = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height });
    const [LETTER, SHADOW] = [[72, 72, 72, 255], [208, 208, 200, 255]];
    const picture = canvasOf(256, (GLYPHS / 16) * 16);
    const g = picture.getContext('2d')!;
    const image = g.createImageData(picture.width, picture.height);
    for (let i = 0, seed = 1; i < image.data.length; i += 4) {
      seed = (seed * 48271) % 2147483647;
      if (seed % 3) image.data.set(seed % 3 === 1 ? LETTER : SHADOW, i);
    }
    g.putImageData(image, 0, 0);
    /** The whole picture in two colours. */
    const recoloured = (letters: number[], shadow: number[]) => {
      const c = canvasOf(picture.width, picture.height);
      const out = new ImageData(new Uint8ClampedArray(image.data), image.width);
      for (let i = 0; i < out.data.length; i += 4) if (out.data[i + 3]) out.data.set(out.data[i] === 72 ? letters : shadow, i);
      c.getContext('2d')!.putImageData(out, 0, 0);
      return c;
    };
    const chars = String.fromCharCode(...Array.from({ length: GLYPHS }, (_, i) => 0xac00 + i));
    const record = { id: 'test:FONT', atlas: 'test:font.png', cellWidth: 16, cellHeight: 16, chars, widths: Array.from({ length: GLYPHS }, () => 11) } as never;

    const made: HTMLCanvasElement[] = [];
    const make = document.createElement;
    document.createElement = function (this: Document, ...args: never[]) {
      const e = make.apply(this, args as never);
      if (e instanceof HTMLCanvasElement) made.push(e);
      return e;
    } as never;
    const font = readFont(record, await createImageBitmap(picture), ['#102030', '#c0d0e0']);
    const window = tint(font, ['#ffffff', '#606060', '#102030', '#c0d0e0']);
    const kept = () => made.reduce((n, c) => n + c.width * c.height * 4, 0);
    const before = kept();
    const text = Array.from({ length: 40 }, (_, i) => chars[(i * 83) % GLYPHS]).join('');
    const draw = (f: typeof font, s: string, scale: number) => {
      const c = make.call(document, 'canvas') as HTMLCanvasElement;
      Object.assign(c, { width: 500 * scale, height: 32 * scale });
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      drawText(ctx, f, s, 3 * scale, 0, scale);
      return ctx.getImageData(0, 0, c.width, c.height).data;
    };
    const mark = (color: number, tall: boolean) => styleMark({ color, tall });
    const styled = `${text.slice(0, 10)}${mark(1, false)}${text.slice(10, 20)}${mark(0, true)}${text.slice(20)}`;
    const ours = [draw(font, text, 1), draw(window, styled, 3)];
    const after = kept();
    draw(tint(font, ['#102030', '#c0d0e0', '#ffffff', '#606060']), styled, 2);
    const again = kept();
    document.createElement = make;

    const plain = recoloured([0x10, 0x20, 0x30, 255], [0xc0, 0xd0, 0xe0, 255]);
    const white = recoloured([255, 255, 255, 255], [0x60, 0x60, 0x60, 255]);
    const whole = (own: HTMLCanvasElement, other: HTMLCanvasElement) => ({ ...font, ink: (n: number) => (i: number) => ({ image: n ? other : own, x: (i % 16) * 16, y: Math.floor(i / 16) * 16 }) });
    const wanted = [draw(whole(plain, white), text, 1), draw(whole(white, plain), styled, 3)];
    return { same: ours.map((o, i) => o.every((v, k) => v === wanted[i]![k])), drawn: ours.map((o) => o.some((v) => v > 0)), before, after, again };
  });
  expect(result.drawn).toEqual([true, true]);
  expect(result.same).toEqual([true, true]);
  // Nothing before a text; then a sheet of 64 glyphs for each of the two pairs of colours, where a whole picture takes 3.5 MB.
  expect(result.before).toBe(0);
  expect(result.after).toBe(2 * 64 * 16 * 16 * 4);
  // The same colours in another window: the same glyphs, and the ten and thirty the two had not painted fit their sheets.
  expect(result.again).toBe(result.after);
});
