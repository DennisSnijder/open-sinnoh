/**
 * Photo mode (app photo/photo-screen.ts, render photo.ts) on the fixture pack: it opens from the corner button and from
 * Options, holds the world still, moves the camera with a drag, the wheel, keys and a pinch, takes a PNG with nothing in
 * it but the picture, and leaves the game as it was.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { inWebKit } from './engine.ts';
import { fastOpening } from './intro.ts';
import { hold, installPads, PAD, press, run } from './pad.ts';

const photo = (page: Page) => page.getByRole('dialog', { name: 'Photo mode' });
const button = (page: Page, name: string) => photo(page).getByRole('button', { name, exact: true });
const view = (page: Page) => page.evaluate(() => window.openSinnohApp!.photo()!.view!);
const state = (page: Page) => page.evaluate(() => ({ ticks: window.openSinnohApp!.ticks, state: JSON.stringify(window.openSinnohApp!.game.state) }));
const enhanced = (page: Page) => page.evaluate(() => (globalThis as unknown as { openSinnohRenderStats: { enhanced: { dof: boolean } | null } }).openSinnohRenderStats.enhanced);

async function toField(page: Page): Promise<void> {
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 60_000 });
  // Not over a message.
  await page.getByRole('button', { name: 'Photo mode', exact: true }).click();
  await expect(page.getByText('Photo mode opens when you can walk')).toBeVisible();
  await expect(photo(page)).toHaveCount(0);
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
}

async function open(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Photo mode', exact: true }).click();
  await expect(photo(page)).toBeVisible();
  await page.waitForFunction(() => window.openSinnohApp!.photo()?.view);
}

/** The chunk names of a PNG, and its size. */
function png(bytes: Buffer): { chunks: string[]; width: number; height: number } {
  expect(bytes.subarray(0, 8).toString('latin1')).toBe('\x89PNG\r\n\x1a\n');
  const chunks = new Set<string>();
  for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) chunks.add(bytes.toString('latin1', at + 4, at + 8));
  return { chunks: [...chunks], width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test('opens, moves, takes a photo and closes; the game is as it was', async ({ page }, info) => {
  test.skip(inWebKit(page) && info.project.name === 'phone', 'the mouse wheel');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/__opensinnoh/packs.json');
  await toField(page);
  await open(page);
  const before = await state(page);
  const size = page.viewportSize()!;
  // The interface is gone, and the field fills the page.
  await expect(page.locator('.ui-hud')).toBeHidden();
  await expect(page.locator('.controls').first()).toBeHidden();
  expect(await page.locator('#main-canvas').boundingBox()).toEqual({ x: 0, y: 0, width: size.width, height: size.height });
  await expect(button(page, 'Save photo')).toBeFocused();
  // A click beside a button (in Safari one on a button too) leaves the focus in the screen.
  await photo(page).locator('.photo-label').click();
  await expect(photo(page)).toBeFocused();

  const start = await view(page);
  const [x, y] = [size.width / 2, size.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y - 20, { steps: 4 });
  await expect(photo(page)).toHaveClass(/is-aiming/);
  await page.mouse.up();
  await expect.poll(() => view(page).then((v) => v.turn)).toBeGreaterThan(start.turn);
  await page.mouse.wheel(0, -300);
  await expect.poll(() => view(page).then((v) => v.zoom)).toBeGreaterThan(start.zoom);
  // As far as it goes in a room, and no farther.
  await page.keyboard.down('ArrowRight');
  await expect.poll(() => view(page).then((v) => v.turn)).toBe(30);
  await page.keyboard.up('ArrowRight');
  const at = await view(page);
  await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(() => view(page).then((v) => v.right)).toBeLessThan(at.right);

  // The look is the picture's alone.
  expect(await enhanced(page)).toBeNull();
  await photo(page).getByRole('button', { name: 'Previous Look' }).click();
  await expect(photo(page).getByRole('button', { name: 'Look: Cinematic' })).toBeVisible();
  await expect.poll(() => enhanced(page)).toMatchObject({ dof: true });

  const download = page.waitForEvent('download');
  await button(page, 'Save photo').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^opensinnoh-\d{4}(-\d\d){5}\.png$/);
  const picture = png(readFileSync(await file.path()));
  expect(Math.max(picture.width, picture.height)).toBeGreaterThanOrEqual(info.project.name === 'phone' ? 2500 : 2560);
  expect(picture.width / picture.height).toBeCloseTo(size.width / size.height, 1);
  // Nothing but the picture: no text, no time, no EXIF (WebKit writes the picture's size as one).
  expect(picture.chunks.filter((c) => !['IHDR', 'sRGB', 'gAMA', 'cHRM', 'iCCP', 'pHYs', 'sBIT', 'IDAT', 'IEND', ...(inWebKit(page) ? ['eXIf'] : [])].includes(c))).toEqual([]);
  await expect(photo(page).getByRole('status')).toHaveText('Photo saved');

  // Not a tick ran.
  expect(await state(page)).toEqual(before);
  await button(page, 'Reset the camera').click();
  await expect.poll(() => view(page)).toEqual(start);
  // No way back to the page before the game (WebKit's own use of the key).
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(500);
  await expect(photo(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(photo(page)).toHaveCount(0);
  // Safari gives a clicked button no focus to come back to.
  if (!inWebKit(page)) await expect(page.getByRole('button', { name: 'Photo mode', exact: true })).toBeFocused();
  await expect.poll(() => enhanced(page)).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('lantern-nds:visual-style'))).toBeNull();
  // The world goes on from there, and no key pressed in photo mode reached it.
  await page.waitForFunction((ticks) => window.openSinnohApp!.ticks > ticks + 10, before.ticks);
  const [was, is] = [JSON.parse(before.state), JSON.parse((await state(page)).state)];
  expect(is.player).toEqual(was.player);
  expect(await page.evaluate(() => window.openSinnohApp!.game.app())).toBeNull();
  expect(errors).toEqual([]);
});

test('asked for on the way, it waits for the step to end; Options opens it too, and has the focus back after it', async ({ page }) => {
  await toField(page);
  await page.keyboard.down('ArrowDown');
  await page.waitForFunction(() => window.openSinnohApp!.game.world.steps() > 0 && !window.openSinnohApp!.game.canSave());
  await open(page);
  expect(await page.evaluate(() => window.openSinnohApp!.game.canSave())).toBe(true);
  await page.keyboard.up('ArrowDown');
  await button(page, 'Back').click();
  await expect(photo(page)).toHaveCount(0);

  await page.getByRole('button', { name: 'Start menu', exact: true }).click();
  await page.locator('[data-screen="start-menu"] [data-entry="options"]').click();
  const options = page.locator('[data-screen="options"]');
  await expect(async () => {
    await options.locator('[role="tab"][data-section="device"]').click();
    await expect(options.locator('[role="tab"][data-section="device"]')).toHaveAttribute('aria-selected', 'true', { timeout: 1500 });
  }).toPass();
  const row = options.locator('[data-setting="photo"]');
  await row.scrollIntoViewIfNeeded();
  await row.getByRole('button').click();
  await expect(photo(page)).toBeVisible();
  await expect(options).toBeHidden();
  // Nor the arrow at its row, which shows itself.
  expect(await row.locator('.cur').evaluate((e) => getComputedStyle(e).visibility)).toBe('hidden');
  await button(page, 'Back').click();
  await expect(options).toBeVisible();
  await expect(options.locator('[data-setting="photo"]')).toHaveClass(/is-cursor/);
});

test('a gamepad: the right stick looks around, the d-pad walks the buttons, B goes back, and the game hears none of it', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'pad input does not depend on the viewport');
  await installPads(page);
  await toField(page);
  await open(page);
  const player = await page.evaluate(() => JSON.stringify(window.openSinnohApp!.game.state.player));
  const start = await view(page);
  await page.evaluate(() => void ((window as unknown as { __pads: { axes: number[] }[] }).__pads[0]!.axes = [0, 0, -1, -1]));
  // A press makes the pad known.
  await press(page, PAD.left);
  await run(page, 300);
  await page.evaluate(() => void ((window as unknown as { __pads: { axes: number[] }[] }).__pads[0]!.axes = [0, 0, 0, 0]));
  const turned = await view(page);
  expect(turned.turn).toBeLessThan(start.turn);
  expect(turned.tilt).toBeGreaterThan(start.tilt);
  await hold(page, PAD.fast, true);
  await expect.poll(() => view(page).then((v) => v.zoom)).toBeGreaterThan(turned.zoom);
  await hold(page, PAD.fast, false);
  // One to the left of Save photo is Back.
  await expect(button(page, 'Back')).toBeFocused();
  await press(page, PAD.right);
  await expect(button(page, 'Save photo')).toBeFocused();
  const download = page.waitForEvent('download');
  await press(page, PAD.a);
  await download;
  await press(page, PAD.b);
  await expect(photo(page)).toHaveCount(0);
  await run(page, 300);
  expect(await page.evaluate(() => JSON.stringify(window.openSinnohApp!.game.state.player))).toBe(player);
});

test('the controls fit the page, at touch size on a phone, and a pinch zooms', async ({ page }, info) => {
  // The phone's row at its longest: with the share sheet.
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true }));
  await toField(page);
  await open(page);
  const phone = info.project.name === 'phone';
  // A finger again, after the key that went through the message.
  if (phone) await page.touchscreen.tap(195, 300);
  const win = photo(page).locator('.photo-win');
  for (const [width, height] of phone ? [[320, 568], [390, 844], [844, 390], [740, 360], [667, 375]] as const : [[1280, 720], [1024, 768]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.locator('#main-canvas').boundingBox()).toEqual({ x: 0, y: 0, width, height });
    const inside = (await win.boundingBox())!;
    for (const b of await photo(page).getByRole('button').all()) {
      const r = (await b.boundingBox())!;
      expect(r.x + r.width).toBeLessThanOrEqual(inside.x + inside.width);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(width);
      expect(r.y + r.height).toBeLessThanOrEqual(height);
      if (phone) expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(44);
      expect(await b.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    }
  }
  // Two fingers: Playwright gives them to Chromium only.
  if (!phone || inWebKit(page)) return;
  await page.setViewportSize({ width: 390, height: 844 });
  const start = await view(page);
  const touch = await page.context().newCDPSession(page);
  const fingers = (gap: number) => [{ x: 195 - gap, y: 300, id: 0 }, { x: 195 + gap, y: 300, id: 1 }];
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(40) });
  for (const gap of [50, 60, 80]) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(gap) });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => view(page).then((v) => v.zoom)).toBeCloseTo(start.zoom * 2, 1);
  expect((await view(page)).turn).toBe(start.turn);
});

test('on a phone the share sheet takes the photo as a file; closing it without a choice is no error', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'the share sheet is the phone\'s');
  await page.addInitScript(() => {
    const w = window as unknown as { shared: string[] };
    w.shared = [];
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d: ShareData) => !!d.files?.length });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: ShareData) => {
      w.shared.push(`${d.files![0]!.type} ${Object.keys(d).join()}`);
      if (w.shared.length === 2) throw new DOMException('closed', 'AbortError');
      if (w.shared.length === 3) throw new Error('no app takes it');
    } });
  });
  await toField(page);
  await open(page);
  for (let n = 1; n <= 3; n++) {
    await button(page, 'Share').click();
    await page.waitForFunction((n) => (window as unknown as { shared: string[] }).shared.length === n, n);
    await expect(photo(page).getByRole('alert')).toHaveCount(n === 3 ? 1 : 0);
  }
  expect(await page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(Array(3).fill('image/png files'));
  await expect(photo(page).getByRole('alert')).toContainText('no app takes it');
});
