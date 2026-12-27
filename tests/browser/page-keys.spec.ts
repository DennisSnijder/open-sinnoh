/**
 * The page around the game on the fixture pack: a tap on the field's YES/NO box answers it, a page that hides lets go of all
 * that is held, Tab and the browser's zoom keep their own meaning where the game does not need them, and the start menu of a
 * short phone stays between the HUD and the touch controls.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Id } from '@opensinnoh/core';
import { YES_NO_BOX, setupPokemon, type GameState } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { readPack } from '../../packages/game/test/packs.ts';
import { inWebKit } from './engine.ts';
import { fastOpening, skipSetup } from './intro.ts';
import { run } from './pad.ts';
import { settle } from './settle.ts';

const registries = loadGamePacks([readPack('fixture')]).registries;
const message = (page: Page) => page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 60_000 });

async function field(page: Page): Promise<void> {
  await skipSetup(page);
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await message(page);
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
}

/** Where a DS point of the field's boxes is on the page (CSS px). */
const onPage = (page: Page, x: number, y: number) =>
  page.evaluate(([x, y]) => {
    const canvas = document.getElementById('overlay-canvas') as HTMLCanvasElement;
    const f = window.openSinnohApp!.overlayFrame();
    const r = canvas.getBoundingClientRect();
    return { x: r.left + ((f.x + x! * f.scale) * r.width) / canvas.width, y: r.top + ((f.y + y! * f.scale) * r.height) / canvas.height };
  }, [x, y]);

test('a tap on YES or NO answers the question', async ({ page }, info) => {
  await field(page);
  const words = () => page.evaluate(() => window.openSinnohApp!.game.scripts.view().message?.text ?? null);
  for (const [row, answer] of [[1, 'Come back any time.'], [0, 'All rested. Safe travels!']] as const) {
    await page.evaluate(() => {
      const g = window.openSinnohApp!.game;
      g.scripts.start({ label: 'fixture:Shop_Healer' as never, zone: g.state.player.zone, source: 'test' });
    });
    await page.waitForFunction(() => window.openSinnohApp!.game.scripts.view().yesNo);
    // Beside the box: nothing.
    const beside = await onPage(page, YES_NO_BOX.x - 40, YES_NO_BOX.y + 8);
    const at = await onPage(page, YES_NO_BOX.x + 24, YES_NO_BOX.y + 8 + 16 * row);
    const press = (p: { x: number; y: number }) => (info.project.name === 'phone' ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y, { delay: 80 }));
    await press(beside);
    await run(page, 200);
    expect(await page.evaluate(() => !!window.openSinnohApp!.game.scripts.view().yesNo)).toBe(true);
    await press(at);
    await expect.poll(words, { timeout: 20_000 }).toBe(answer);
    await message(page);
    await page.keyboard.press('KeyZ');
    await page.waitForFunction(() => !window.openSinnohApp!.game.scripts.running());
  }
});

test('a page that hides lets go of the keys and fingers that are down', async ({ page }) => {
  await field(page);
  const held = () => page.evaluate(() => window.openSinnohApp!.lastInput?.held ?? []);
  await page.keyboard.down('ArrowLeft');
  await expect.poll(held).toEqual(['left']);
  // The release goes to whatever the player went to.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(held).toEqual([]);
});

test('Tab goes through the page once it is on a button of the field, and Shift+Tab gets there; Tab alone stays fast-forward', async ({ page }, info) => {
  test.skip(info.project.name === 'phone' || inWebKit(page), 'keyboard; Safari tabs to buttons with Option');
  await field(page);
  const focused = () => page.evaluate(() => (document.activeElement === document.body ? null : document.activeElement!.className));
  const speeding = () => page.evaluate(() => window.openSinnohApp!.speed().active);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.down('Tab');
  await expect.poll(speeding).toBe(true);
  expect(await focused()).toBeNull();
  await page.keyboard.up('Tab');
  await expect.poll(speeding).toBe(false);
  await page.keyboard.press('Shift+Tab');
  const last = await focused();
  expect(last).not.toBeNull();
  await page.keyboard.press('Shift+Tab');
  expect(await focused()).not.toBe(last);
  await page.keyboard.press('Tab');
  expect(await focused()).toBe(last);
  expect(await speeding()).toBe(false);
  // The button takes Enter itself; a direction is the player's again, with the focus gone.
  await page.locator('.hud-menu').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(page.locator('.hud-menu')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-screen="start-menu"]')).toBeVisible();
  await page.keyboard.press('KeyX');
  await expect(page.locator('[data-screen="start-menu"]')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  expect(await focused()).toBeNull();
});

test("Ctrl and + is the field's zoom, and the browser's over an open menu", async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'keyboard');
  await field(page);
  const taken = () =>
    page.evaluate(() => {
      const e = new KeyboardEvent('keydown', { code: 'Equal', key: '+', ctrlKey: true, bubbles: true, cancelable: true });
      document.body.dispatchEvent(e);
      return e.defaultPrevented;
    });
  expect(await taken()).toBe(true);
  await page.keyboard.press('KeyC');
  await expect(page.locator('[data-screen="start-menu"]')).toBeVisible();
  expect(await taken()).toBe(false);
});

test('the start menu of a short phone, with seven rows and the objective, is whole between the HUD and the touch controls', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'phone');
  await field(page);
  const state = await page.evaluate(() => window.openSinnohApp!.game.state);
  const mon = setupPokemon(state as GameState, registries, 0, 'fixture:SPECIES_EMBERKIT' as Id, 7);
  await page.evaluate((mon) => {
    const s = window.openSinnohApp!.game.state;
    s.party.splice(0, s.party.length, mon);
    s.pokedex.obtained = true;
  }, mon);
  for (const [width, height] of [[375, 553], [390, 664], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await page.locator('.hud-menu').tap();
    const menu = page.locator('[data-screen="start-menu"]');
    await expect(menu).toBeVisible();
    await settle(page);
    await page.screenshot({ path: `test-artifacts/page-keys/start-menu-${width}x${height}.png` });
    const m = await page.evaluate(() => {
      const box = (e: Element) => e.getBoundingClientRect();
      const root = document.querySelector('[data-screen="start-menu"]')!;
      const objective = root.querySelector('.start-objective');
      const rows = [...root.querySelectorAll('[data-entry]')].map((e) => {
        const r = box(e);
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { top: r.top, bottom: r.bottom, height: r.height, reached: !!hit && e.contains(hit) };
      });
      const { main, controls } = window.openSinnohApp!.layout;
      return { rows, top: objective ? box(objective).top : box(root).top, objective: !!objective, bottom: box(root).bottom, hud: box(document.querySelector('.ui-hud')!).bottom, floor: main.y + main.height, controls: controls!.dpad.y };
    });
    const at = `${width}×${height}: ${JSON.stringify(m)}`;
    expect(m.rows, at).toHaveLength(7);
    expect(m.rows.every((r) => r.reached), at).toBe(true);
    expect(Math.min(...m.rows.map((r) => r.height)), at).toBeGreaterThanOrEqual(34);
    expect(m.bottom, at).toBeLessThanOrEqual(Math.min(m.floor, m.controls));
    expect(m.top, at).toBeGreaterThanOrEqual(m.hud - 0.5);
    // Where there is room for both, it stays.
    if (height >= 844) expect(m.objective, at).toBe(true);
    await page.keyboard.press('KeyX');
    await expect(menu).toHaveCount(0);
  }
});
