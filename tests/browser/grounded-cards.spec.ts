import { expect, test } from '@playwright/test';
import type { Geometry, Vec3 } from '../../packages/render/src/bake/geometry.ts';

test('an original padded texture card rests its art on the ground along the view direction', async ({ page }) => {
  await page.goto('/?packs=fixture&replay');
  const result = await page.evaluate(async () => {
    const { cardFoot, cardOf, restCards } = await new Function('return import("/__test/cards.js")')() as typeof import('../../packages/render/src/cards.ts');
    const { footV, pixelsOf } = await new Function('return import("/__test/texels.js")')() as typeof import('../../packages/render/src/bake/texels.ts');
    // An 8×8 image, opaque in rows 1–5: the art's base is 6/8 down, with transparent padding below it.
    const pixels = new Uint8ClampedArray(8 * 8 * 4);
    for (let y = 1; y <= 5; y++) for (let x = 2; x <= 6; x++) pixels[(y * 8 + x) * 4 + 3] = 255;
    const image = await createImageBitmap(new ImageData(pixels, 8, 8));
    const base = footV(pixelsOf(image))!;
    image.close();
    const quad = ([a, b, c, d]: number[][]): Geometry => ({
      position: { array: new Float32Array([...a!, ...b!, ...c!, ...a!, ...c!, ...d!]), itemSize: 3, normalized: false },
      uv: { array: new Float32Array([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0]), itemSize: 2, normalized: false },
    });
    // A card leaning back toward the camera, its bottom edge 4 above the ground.
    const leaning = () => quad([[-8, 4, 2], [8, 4, 2], [8, 20, -10], [-8, 20, -10]]);
    const card = leaning();
    const ground = quad([[-128, 0, 128], [128, 0, 128], [128, 0, -128], [-128, 0, -128]]);
    const direction: Vec3 = [0, -0.8, -0.6];
    const before = cardFoot(cardOf(card)!, base);
    const { rested, unrested } = restCards([{ positions: card.position!.array, foot: before }], [ground.position!.array], direction);
    const after = cardFoot(cardOf(card)!, base);
    // Not cards: an upright plane, a floor decal, a quad without texture coordinates, two quads.
    const upright = cardOf(quad([[-8, 0, 0], [8, 0, 0], [8, 16, 0], [-8, 16, 0]]));
    const decal = cardOf(quad([[-8, 1, 8], [8, 1, 8], [8, 1, -8], [-8, 1, -8]]));
    const plain = cardOf({ position: leaning().position! });
    const both = [leaning(), ground].map((g) => [...g.position!.array]).flat();
    const two = cardOf({ position: { ...ground.position!, array: new Float32Array(both) }, uv: { ...ground.uv!, array: new Float32Array(24) } });
    // Nothing beyond the card: it keeps its placement.
    const lone = leaning();
    const away = restCards([{ positions: lone.position!.array, foot: cardFoot(cardOf(lone)!, base) }], [], direction);
    return { before, after, rested, unrested: unrested.length, upright, decal, plain, two, away: away.unrested.length, loneY: lone.position!.array[1] };
  });
  // The middle of the lowest opaque row: three quarters of the way down the card.
  expect(result.before[0]).toBeCloseTo(0, 6);
  expect(result.before[1]).toBeCloseTo(8, 6);
  expect(result.before[2]).toBeCloseTo(-1, 6);
  // Moved 10 along the view direction (8 down, 6 back): from that direction the art has not moved.
  for (const foot of [result.after, result.rested[0]!]) {
    expect(foot[0]).toBeCloseTo(0, 5);
    expect(foot[1]).toBeCloseTo(0, 5);
    expect(foot[2]).toBeCloseTo(-7, 5);
  }
  expect(result.unrested).toBe(0);
  expect([result.upright, result.decal, result.plain, result.two]).toEqual([null, null, null, null]);
  expect(result.away).toBe(1);
  expect(result.loneY).toBe(4);
});
