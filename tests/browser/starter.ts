/** The starter-choice scene in browser tests: its pixels and touch on its balls. */
import { expect, type Page } from '@playwright/test';

const untilGame = async (page: Page, kind: 'choice' | 'yesno'): Promise<void> => {
  expect(await page.evaluate((k) => window.openSinnohGame!.until({ kind: k }, 300), kind), `the briefcase reaches its ${kind}`).not.toBeNull();
  await drawn(page);
};

/** Waits until the scene's art is in and two more frames are drawn (replay mode: the tick stands still). */
export async function drawn(page: Page): Promise<void> {
  await expect(page.locator('.starter')).toBeVisible();
  await page.waitForFunction(() => window.openSinnohStarter?.step, undefined, { timeout: 90_000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
}

/** Runs on to the choice: the hand over a ball, the game waiting for it. */
export const starterReady = (page: Page): Promise<void> => untilGame(page, 'choice');

/**
 * The Pokémon on the disc: opaque pixels inside the disc box that are not the disc's own colour (share
 * of the box), their distinct colours, and a hash of them (it changes with the species).
 */
export function starterSprite(page: Page): Promise<{ share: number; colours: number; hash: number }> {
  return page.evaluate(() => {
    const box = window.openSinnohStarter!.previewBox();
    const c = document.querySelector('.starter-2d') as HTMLCanvasElement;
    const px = c.getContext('2d')!.getImageData(box.x, box.y, box.width, box.height).data;
    // The disc's colour: a point inside its left rim.
    const at = ((box.height >> 1) * box.width + Math.round(box.width * 0.08)) * 4;
    const disc = [px[at], px[at + 1], px[at + 2]];
    let n = 0;
    let hash = 0;
    const colours = new Set<number>();
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] !== 255) continue;
      if (px[i] === disc[0] && px[i + 1] === disc[1] && px[i + 2] === disc[2]) continue;
      n++;
      const rgb = (px[i]! << 16) | (px[i + 1]! << 8) | px[i + 2]!;
      colours.add(rgb);
      hash = (Math.imul(hash, 31) + rgb + i) | 0;
    }
    return { share: n / (box.width * box.height), colours: colours.size, hash };
  });
}

async function tapAt(page: Page, p: { x: number; y: number }, phone: boolean): Promise<void> {
  if (phone) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  // A touch can reach the page after the tap is done: not in the middle of a test that runs many ticks at once.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
}

/** Taps (phone) or clicks (desktop) ball `i`: its Pokémon comes out, and the scene asks. */
export async function pickBall(page: Page, i: number, phone: boolean): Promise<void> {
  await tapAt(page, await page.evaluate((k) => window.openSinnohStarter!.ballPoint(k), i), phone);
  await untilGame(page, 'yesno');
  expect(await page.evaluate(() => window.openSinnohStarter!.cursor)).toBe(i);
}

/** Taps YES or NO; NO runs on until the hand is back. */
export async function answerStarter(page: Page, answer: 'yes' | 'no', phone: boolean): Promise<void> {
  await tapAt(page, await page.evaluate((a) => window.openSinnohStarter!.answerPoint(a), answer), phone);
  if (answer === 'no') await starterReady(page);
}
