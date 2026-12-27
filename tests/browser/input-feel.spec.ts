/**
 * How the game answers keys, fingers and pads in normal play (the wall-clock loop) on the fixture pack: one press is one
 * step on whatever has the focus and at every speed, Escape is B wherever B answers, and the touch controls come back.
 * The rules without a page: packages/app/src/input.test.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import { fileChooser } from './engine.ts';
import { fastOpening, skipSetup } from './intro.ts';
import { hold, installPads, PAD, press, run } from './pad.ts';
import { settle } from './settle.ts';

const message = (page: Page) => page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 60_000 });
const idle = (page: Page) => page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
const menu = (page: Page) => page.locator('[data-screen="start-menu"]');

async function field(page: Page): Promise<void> {
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await message(page);
  await page.keyboard.press('KeyZ');
  await idle(page);
}

/** A key held `ms`, as the system sends it: repeats from 300 ms, each 33. */
async function holdKey(page: Page, code: string, ms: number): Promise<void> {
  await page.keyboard.down(code);
  await run(page, Math.min(ms, 300));
  for (let t = 300; t < ms; t += 33) {
    await page.keyboard.down(code);
    await run(page, 33);
  }
  await page.keyboard.up(code);
  await run(page, 100);
}

test('Space and Enter: one press where the cursor is, and their own on a button the player tabbed to', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'keyboard');
  await field(page);
  // Enter held opens the menu, and does not go on to press what the menu has focused.
  await holdKey(page, 'Enter', 700);
  await expect(menu(page)).toBeVisible();
  // Down on the cursor's row: the game answers before the key is let go, once.
  await expect(menu(page).locator('.is-cursor')).toHaveText('PACK');
  await page.keyboard.down('Space');
  const bag = page.locator('[data-screen="bag"]');
  await expect(bag).toBeVisible();
  await page.keyboard.up('Space');
  await run(page, 200);
  await expect(bag.locator('.context-menu')).toHaveCount(0);
  await page.keyboard.press('KeyX');
  await expect(menu(page)).toBeVisible();
  // Tab goes to a row the cursor is not on: Enter presses that one.
  await expect(menu(page).locator('.is-cursor')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(menu(page).getByRole('button', { name: 'Ari' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-screen="trainer-card"]')).toBeVisible();
});

test('Escape is B in a message and stays the browser’s on the bare field', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'keyboard');
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await message(page);
  await page.evaluate(() => addEventListener('keydown', (e) => e.code === 'Escape' && (document.title = String(e.defaultPrevented))));
  await page.keyboard.press('Escape');
  await expect(page).toHaveTitle('true');
  await idle(page);
  await page.keyboard.press('Escape');
  await expect(page).toHaveTitle('false');
});

test('Escape is B in the title’s OPTIONS: out of a question first, then of the screen', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'keyboard');
  await skipSetup(page);
  await page.goto('/?packs=fixture&title');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await expect(async () => {
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu', undefined, { timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  await run(page, 500);
  await page.locator('[data-option="options"]').click();
  const options = page.locator('[data-screen="options"]');
  await expect(options).toBeVisible();
  await options.getByRole('tab', { name: 'Data', exact: true }).click();
  // A chosen save asks first, in a window over the screen.
  const [chooser] = await Promise.all([fileChooser(page), options.locator('[data-setting="importSave"] .options-value').click()]);
  await chooser.setFiles({ name: 'save.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  const over = options.locator('[role="alertdialog"], .options-sheet');
  await expect(over).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(over).toHaveCount(0);
  await expect(options).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(options).toHaveCount(0);
  expect(await page.evaluate(() => window.openSinnohTitle?.phase)).toBe('menu');
});

test('Escape is B in the title’s setup questions and on its menu', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'keyboard');
  await page.goto('/?packs=fixture&title');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await expect(async () => {
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.openSinnohTitle?.phase === 'setup', undefined, { timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  const question = (q: string) => page.waitForFunction((q) => window.openSinnohTitle?.question === q, q);
  await question('reports');
  await run(page, 500);
  await page.keyboard.press('KeyZ');
  await question('textSpeed');
  await page.keyboard.press('Escape');
  await question('reports');
  await page.keyboard.press('KeyZ');
  for (const q of ['textSpeed', 'visualStyle', 'menuStyle']) {
    await question(q);
    await page.keyboard.press('KeyZ');
  }
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
  await run(page, 500);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
});

test('fast-forward: a press is one step in a menu, a held direction repeats as at normal speed', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'keyboard');
  await page.addInitScript(() => localStorage.setItem('lantern-nds:speed', '8'));
  await field(page);
  await page.keyboard.press('Backquote');
  expect(await page.evaluate(() => window.openSinnohApp!.speed())).toMatchObject({ active: true });
  await page.keyboard.press('KeyC');
  await expect(menu(page).locator('.is-cursor')).toHaveText('PACK');
  // 150 ms at 8x would be 36 ticks: eight steps.
  await page.keyboard.down('ArrowDown');
  await run(page, 150);
  expect(await page.evaluate(() => window.openSinnohApp!.loop.speed)).toBe(1);
  await page.keyboard.up('ArrowDown');
  await expect(menu(page).locator('.is-cursor')).toHaveText('Ari');
  await run(page, 100);
  expect(await page.evaluate(() => window.openSinnohApp!.loop.speed)).toBe(8);
});

test('fast-forward: a press of Y uses the registered item, only Y held opens the item wheel', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'keyboard');
  await page.addInitScript(() => localStorage.setItem('lantern-nds:speed', '8'));
  await field(page);
  await page.evaluate(() => {
    const { game } = window.openSinnohApp!;
    const [item] = game.registries.items.keys();
    Object.assign(game.state, { registeredWheel: [item], registeredItem: item });
  });
  await page.keyboard.press('Backquote');
  await run(page, 200);
  expect(await page.evaluate(() => window.openSinnohApp!.loop.speed)).toBe(8);
  // 130 ms at 8x would be 31 ticks, the wheel's 8 long past; at normal speed 4.
  await page.keyboard.down('KeyV');
  await run(page, 130);
  expect(await page.evaluate(() => [window.openSinnohApp!.loop.speed, window.openSinnohApp!.game.app()?.app])).toEqual([1, undefined]);
  await run(page, 400);
  await expect(page.locator('[data-screen="item-wheel"]')).toBeVisible();
  await page.keyboard.up('KeyV');
});

test('a turned screen lays out before the next frame is drawn, not after it', async ({ page }, info) => {
  await field(page);
  // As an iPhone turns: the event comes while the page still has its old size, the new one is there by the next frame.
  const drawn = await page.evaluate(
    () =>
      new Promise<{ wide: boolean; lit: number }>((done) => {
        const canvas = document.querySelector<HTMLCanvasElement>('#main-canvas')!;
        const [width, height] = [innerHeight, innerWidth];
        requestAnimationFrame(() => {
          screen.orientation.dispatchEvent(new Event('change'));
          Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
          Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
          // The game's own callback of the next frame comes first, then any the event asked for, then this one: what the frame shows.
          requestAnimationFrame(() => {
            const copy = Object.assign(document.createElement('canvas'), { width: 8, height: 8 });
            const ctx = copy.getContext('2d')!;
            ctx.drawImage(canvas, 0, 0, 8, 8);
            // A cleared canvas reads as black: it has no alpha.
            done({ wide: canvas.clientWidth > canvas.clientHeight, lit: ctx.getImageData(0, 0, 8, 8).data.filter((v, i) => i % 4 === 1 && v > 0).length });
          });
        });
      }),
  );
  expect(drawn.wide).toBe(info.project.name === 'phone');
  expect(drawn.lit).toBeGreaterThan(0);
});

test('the touch controls leave for a pad or a key and come back when the pad goes and at the next touch', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'touch controls');
  await installPads(page);
  await field(page);
  const dpad = page.locator('#dpad');
  // `field` pressed a key.
  await expect(dpad).toBeHidden();
  await page.touchscreen.tap(200, 300);
  await expect(dpad).toBeVisible();
  await press(page, PAD.l);
  await expect(dpad).toBeHidden();
  await page.evaluate(() => {
    const w = window as unknown as { __pads: unknown[] };
    const gone = w.__pads[0];
    w.__pads[0] = null;
    window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: gone }));
  });
  await expect(dpad).toBeVisible();
});

test('a pad’s press between two ticks is one press', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'as on desktop');
  await installPads(page);
  await field(page);
  await press(page, PAD.x);
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).locator('.is-cursor')).toHaveText('PACK');
  await hold(page, PAD.down, true);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await hold(page, PAD.down, false);
  await run(page, 200);
  await expect(menu(page).locator('.is-cursor')).toHaveText('Ari');
});

for (const style of ['original', 'modern'] as const) {
  test(`the ${style} bag: a finger swipes from pocket to pocket and scrolls the list`, async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'touch');
    await page.addInitScript((style) => localStorage.setItem('lantern-nds:menu-style', style), style);
    await field(page);
    await page.keyboard.press('KeyC');
    await menu(page).getByRole('button', { name: 'PACK' }).tap();
    const bag = page.locator('[data-screen="bag"]');
    const chosen = bag.locator('[role="tab"][aria-selected="true"]');
    await expect(chosen).toHaveAttribute('data-tap', 'pocket:0');
    // The tap brings the touch controls back (`field` pressed a key), and the bag moves over for them.
    await expect(page.locator('#dpad')).toBeVisible();
    await settle(page);
    const list = (await bag.locator('.item-list, .mm-list').boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const swipe = async (dx: number, dy: number) => {
      const at = (k: number) => [{ x: list.x + list.width / 2 + (dx * k) / 8, y: list.y + list.height / 2 + (dy * k) / 8 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
      for (let k = 1; k <= 8; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(k) });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await run(page, 200);
    };
    await swipe(-120, 10);
    await expect(chosen).toHaveAttribute('data-tap', 'pocket:1');
    await swipe(120, 10);
    await expect(chosen).toHaveAttribute('data-tap', 'pocket:0');
    // Round the end, as the d-pad.
    await swipe(120, -10);
    await expect(chosen).toHaveAttribute('data-tap', 'pocket:7');
    await swipe(-120, 0);
    // Up and down is the list's; a swipe opens nothing.
    await swipe(30, -120);
    await expect(chosen).toHaveAttribute('data-tap', 'pocket:0');
    expect(await page.evaluate(() => (window.openSinnohApp!.game.app() as { menu?: unknown }).menu ?? null)).toBeNull();
    // A finger's reach: 44 px a tab each way.
    const reach = await bag.locator('[role="tab"]').evaluateAll((tabs) => tabs.map((t) => {
      const r = t.getBoundingClientRect();
      const y = r.y + r.height / 2;
      return [-21, 21].every((d) => document.elementFromPoint(r.x + r.width / 2, y + d)?.closest('[role="tab"]') === t);
    }));
    expect(reach).toEqual(Array(8).fill(true));
  });
}
