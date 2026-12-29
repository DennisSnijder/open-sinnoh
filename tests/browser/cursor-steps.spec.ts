/**
 * Cursor steps in place (packages/app/src/ui/steps.ts) on the fixture pack, with stand-ins for the ROM's menu art and without:
 * a list whose cursor has moved shows what the same screen drawn anew shows, pixel for pixel, with the same focus, scroll
 * and touch areas; and no step makes, moves or takes away an element.
 */
import { expect, test, type Page } from '@playwright/test';
import { menuArt } from './menu-art.ts';
import { skipSetup } from './intro.ts';

// One device pixel per CSS pixel: emulated phones round what is drawn on a canvas and what is not to different device pixels.
test.use({ deviceScaleFactor: 1 });

/** The game on its field on the bridge's clock, with money and more items than fit on a screen. */
async function toField(page: Page, art: boolean): Promise<void> {
  await skipSetup(page);
  await page.goto('/?replay&packs=fixture');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  if (art) await menuArt(page);
  await page.evaluate(() => {
    const [g, { game }] = [window.openSinnohGame!, window.openSinnohApp!];
    for (let i = 0; i < 600 && !(game.canSave() && !game.scripts.running()); i++) {
      if (i % 8 === 0) g.press('a');
      g.advance(1);
      g.release('a');
    }
    const items = [...game.registries.items.values()];
    for (const pocket of ['items', 'medicine'] as const) {
      const some = items.filter((i) => i.pocket === pocket);
      game.state.bag[pocket] = Array.from({ length: 40 }, (_, i) => ({ item: some[i % some.length]!.id, count: i + 1 }));
    }
    game.state.money = 99_999;
  });
}

/** Two drawn frames: the first draws the tick, and the second has shown it. */
const frames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))));

/** Presses a button for a tick, and gives what it opens or closes the time to. */
async function press(page: Page, button: string): Promise<void> {
  await page.evaluate((button) => {
    const g = window.openSinnohGame!;
    g.press(button as 'a');
    g.advance(1);
    g.release(button as 'a');
    g.advance(button === 'a' || button === 'b' ? 60 : 2);
  }, button);
  await frames(page);
}

async function openEntry(page: Page, id: string): Promise<void> {
  await press(page, 'x');
  await page.evaluate((id) => {
    const view = window.openSinnohApp!.game.app() as { entries: { id: string }[] };
    window.openSinnohGame!.tap(`entry:${view.entries.findIndex((e) => e.id === id)}`);
    window.openSinnohGame!.advance(60);
  }, id);
  await frames(page);
}

/** What the player sees and can reach, with no animation running. */
async function look(page: Page) {
  const reach = await page.evaluate(() => {
    const taps: string[] = [];
    for (let y = 3; y < innerHeight; y += 9) for (let x = 3; x < innerWidth; x += 9) taps.push(document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-tap]')?.dataset.tap ?? '-');
    const screen = document.querySelector('[data-screen]')!;
    return {
      taps: taps.join(' '),
      focus: (document.activeElement as HTMLElement).dataset.tap,
      ring: getComputedStyle(document.activeElement!).outlineStyle,
      scroll: [...screen.querySelectorAll('[data-scrolls]')].map((e) => e.scrollTop),
      cursors: [...screen.querySelectorAll<HTMLElement>('[aria-current]')].map((e) => `${e.dataset.tap} ${e.className} ${e.tabIndex}`),
      tabStops: [...screen.querySelectorAll<HTMLElement>('[data-tap]')].filter((e) => e.tabIndex >= 0 && !e.closest('[inert]')).map((e) => e.dataset.tap),
      // The words a screen reader has, those drawn on a canvas included.
      words: screen.textContent.replace(/\s+/g, ' '),
    };
  });
  // The world behind it is drawn as its shaders come in.
  return { reach, picture: await page.screenshot({ animations: 'disabled', style: 'canvas:not(.ui-layer *) { visibility: hidden }' }) };
}

/** Steps with `buttons`; after each, the screen looks as it does drawn anew. */
async function stepsMatch(page: Page, buttons: string[]): Promise<void> {
  for (const [i, button] of buttons.entries()) {
    await press(page, button);
    const stepped = await look(page);
    // The app draws its screen anew after a resize.
    await page.evaluate(() => dispatchEvent(new Event('resize')));
    await frames(page);
    const anew = await look(page);
    expect(stepped.reach, `step ${i + 1}, ${button}`).toEqual(anew.reach);
    const far = await page.evaluate(async (pngs) => {
      const [a, b] = (await Promise.all(
        pngs.map(async (png) => {
          const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
          const g = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
          g.drawImage(image, 0, 0);
          return g.getImageData(0, 0, image.width, image.height).data;
        }),
      )) as [Uint8ClampedArray, Uint8ClampedArray];
      return a.reduce((most, v, k) => Math.max(most, Math.abs(v - b[k]!)), 0);
    }, [stepped.picture.toString('base64'), anew.picture.toString('base64')]);
    // The slopes of the shop's arrow are smoothed by another hand on a canvas: a few levels in 255 on a dozen pixels.
    expect(far, `step ${i + 1}, ${button}: the furthest a pixel is from the screen drawn anew`).toBeLessThan(16);
  }
}

/** What `buttons` add to the screen or take from it, but for the cursor's canvases, which the first step makes. */
const changed = async (page: Page, buttons: string[]) => {
  await press(page, buttons[0]!);
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { changed: seen });
    new MutationObserver((all) => all.forEach((m) => [...m.addedNodes, ...m.removedNodes].forEach((n) => n instanceof Element && seen.push(n.outerHTML.slice(0, 100))))).observe(document.querySelector('.ui-host')!, { childList: true, subtree: true });
  });
  for (const button of buttons.slice(1)) await press(page, button);
  return page.evaluate(() => (window as unknown as { changed: string[] }).changed);
};

const [down, up] = ['down', 'up'];

for (const art of [true, false]) {
  test.describe(art ? 'with menu art' : 'without menu art', () => {
    test.beforeEach(async ({ page }) => {
      test.setTimeout(120_000);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await toField(page, art);
      expect(errors).toEqual([]);
    });

    test('the start menu', async ({ page }) => {
      await press(page, 'x');
      expect(await changed(page, [down, down, down, up])).toEqual([]);
      await stepsMatch(page, [down, down, up, up, up, up, up, down]);
    });

    test('the bag: its list, an item\'s actions, and the way to CANCEL', async ({ page }) => {
      await openEntry(page, 'bag');
      expect(await changed(page, [down, down, down, up])).toEqual([]);
      await stepsMatch(page, [down, down, down, down, down, down, up]);
      await press(page, 'a');
      await stepsMatch(page, [down, up, up, down]);
      await press(page, 'b');
      await page.evaluate(() => {
        const [g, { game }] = [window.openSinnohGame!, window.openSinnohApp!];
        for (let i = 0; i < 100 && (game.app() as { cursor: number }).cursor < 38; i++) {
          g.press('down');
          g.advance(1);
          g.release('down');
          g.advance(1);
        }
      });
      await stepsMatch(page, [down, down, up, up]);
    });

    test('the shop: its menu, its list, the list again, and YES/NO', async ({ page }) => {
      await page.evaluate(async () => {
        const [g, { game }] = [window.openSinnohGame!, window.openSinnohApp!];
        const state = structuredClone(g.snapshot().state);
        Object.assign(state.player, { zone: 'fixture:SHOP', x: 16, z: 14, y: 0, facing: 'up' });
        Object.assign(state, { objects: [], follower: null });
        await g.load(JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '1970-01-01T00:00:00.000Z', state }), 'arrival');
        g.advance(120);
        for (let i = 0; i < 40 && game.app()?.app !== 'mart'; i++) {
          g.press('a');
          g.advance(1);
          g.release('a');
          g.advance(10);
        }
        g.advance(200);
      });
      await expect(page.locator('[data-screen="mart"]')).toBeVisible();
      await stepsMatch(page, [down, up, 'a', down, down, up, 'b', down, up, 'a', down]);
      for (let i = 0; i < 4 && !(await page.locator('.yes-no').count()); i++) await press(page, 'a');
      await expect(page.locator('.yes-no')).toBeVisible();
      await stepsMatch(page, [down, up]);
    });
  });
}
