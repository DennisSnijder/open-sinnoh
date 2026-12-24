/**
 * The Floaroma Flower Shop's accessory exchange in the app on the real ROM (OPENSINNOH_NDS_ROM), desktop and phone: the
 * clerk's own script, driven by the keyboard or by the phone's on-screen buttons. Screenshots go to test-artifacts (ROM
 * content, never commit).
 */
import { expect, test } from '@playwright/test';
import type { Button, Id } from '@opensinnoh/core';
import { loadGamePacks } from '@opensinnoh/game';
import { pageDriver } from '../../packages/cli/src/browser.ts';
import { romSlice } from '../rom.ts';
import { runReplay } from './replay.ts';
import { seedRomImport } from './seed.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');
const KEYS: Partial<Record<Button, string>> = { a: 'z', b: 'x', down: 'ArrowDown' };

test('the clerk trades a berry for an accessory', async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seedRomImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  const { registries } = loadGamePacks([romSlice().pack]);
  const good = [...registries.newGame.values()][0]!.accessoryShop![1]!;
  const driver = pageDriver(page, 'test-artifacts/accessory-shop', info.project.name);
  const replay = await runReplay(driver, 'warp platinum:MAP_HEADER_FLOWER_SHOP 5 6 up\nuntil idle 600\n', { registries, name: 'flower-shop', repeat: false });
  expect(replay.error).toBeUndefined();
  await page.evaluate(([berry, label]) => {
    const { game } = window.openSinnohApp!;
    game.state.bag.berries = [{ item: berry!, count: 3 }];
    game.scripts.start({ label: label!, zone: game.state.player.zone, source: 'test' });
  }, [good.berry, 'platinum:FlowerShop_Beauty' as Id]);
  const press = async (b: Button) => {
    if (info.project.use.isMobile) await page.locator(`.controls button[data-button="${b}"]`).dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch' });
    else await page.keyboard.down(KEYS[b]!);
    await driver.advance!(2);
    if (info.project.use.isMobile) await page.locator(`.controls button[data-button="${b}"]`).dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch' });
    else await page.keyboard.up(KEYS[b]!);
    await driver.advance!(2);
  };
  const view = () => page.evaluate(() => window.openSinnohApp!.game.scripts.view());
  const held = () => page.evaluate((a) => window.openSinnohApp!.game.state.fashionCase.accessories[a], good.accessory);
  /** Reads on (A at every waiting message) until `done`. */
  const until = async (done: (v: Awaited<ReturnType<typeof view>>) => boolean | Promise<boolean>) => {
    for (let i = 0; i < 100; i++) {
      const v = await view();
      if (await done(v)) return v;
      if (v.message?.waitingForInput) await press('a');
      else await driver.advance(10);
    }
    throw new Error('the shop never got there');
  };
  const purchase = registries.texts.get('platinum:FlowerShop_Text_Purchase' as Id)!.text;
  expect((await until((v) => v.menu !== null && v.message?.text === purchase)).menu).toMatchObject({ cursor: 0, rows: 8 });
  await driver.screenshot!('list');
  await press('down');
  expect((await view()).floorWindow!.lines[0]!.text).toBe(registries.items.get(good.berry)!.name);
  await press('a');
  expect((await until((v) => v.yesNo !== null)).yesNo).toMatchObject({ cursor: 0 });
  await driver.screenshot!('confirm');
  await press('a');
  await until(async () => (await held()) === 1);
  expect((await until((v) => v.message?.text === purchase)).floorWindow!.lines[2]!.text).toContain('2');
  await press('b');
  await until(() => page.evaluate(() => !window.openSinnohApp!.game.scripts.running()));
  expect(errors).toEqual([]);
});
