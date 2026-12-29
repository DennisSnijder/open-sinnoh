/** Native activation must follow the active Bag action and item-use dialog, not a covered row. */
import { expect, test } from '@playwright/test';
import { loadGamePacks } from '@opensinnoh/game';
import { romSlice } from '../rom.ts';
import { runReplay } from './replay.ts';
import { seedRomImport } from './seed.ts';
import { pageDriver } from '../../packages/cli/src/browser.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

test('Space follows Bag actions and the item-use message back to the Bag', async ({ page }) => {
  test.setTimeout(180_000);
  const registries = loadGamePacks([romSlice().pack]).registries;
  await seedRomImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready, undefined, { timeout: 60_000 });
  const result = await runReplay(pageDriver(page, 'test-artifacts/menu-dialogs', 'item'), `party 0 platinum:SPECIES_PIPLUP 5
set state party[0].hp 1
give item platinum:ITEM_POTION 20
warp platinum:MAP_HEADER_ROUTE_201 115 853 right
until idle
+1 press x
+1 release x
until app start-menu
+1 tap entry:1
+1 tap pocket:1
+1 tap row:0
`, { registries, repeat: false });
  expect(result.error).toBeUndefined();
  const advance = (ticks = 2) => page.evaluate((n) => window.openSinnohGame!.advance(n), ticks);
  await advance();
  const action = page.locator('[data-screen="bag"] .menu-entry.is-cursor');
  await expect(action).toBeFocused();
  await page.keyboard.press('Space');
  await advance();
  const party = page.locator('[data-screen="party"]');
  await expect(party).toBeVisible();
  await party.locator('[data-tap="slot:0"]').click();
  // The HP bar counts up before the message prints; the ROM's arrow never lies on the letters still to come.
  const printing = party.locator('.msg-box.printing');
  for (let i = 0; i < 100 && !(await printing.count()); i++) await advance(1);
  await expect(printing).toBeVisible();
  await expect(printing.locator('.msg-arrow').filter({ visible: true })).toHaveCount(0);
  await advance(200);
  const message = party.locator('.msg-box.waiting');
  await expect(message).toBeFocused();
  await page.keyboard.press('Space');
  await advance();
  await expect(page.locator('[data-screen="bag"]')).toBeVisible();
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.bag.medicine![0]!.count)).toBe(19);

  // A message that goes on: its arrow waits until the page is printed.
  await page.evaluate(() => (window.openSinnohApp!.game.state.bag.key_items = [{ item: 'platinum:ITEM_GOOD_ROD' as never, count: 1 }]));
  const bag = page.locator('[data-screen="bag"]');
  for (const tap of ['pocket:7', 'row:0', 'menu:0']) {
    await bag.locator(`[data-tap="${tap}"]`).first().click();
    await advance();
  }
  const box = bag.locator('.msg-box');
  await expect(box).toHaveClass(/printing/);
  await expect(box.locator('.msg-arrow').first()).toBeAttached();
  await expect(box.locator('.msg-arrow').filter({ visible: true })).toHaveCount(0);
  await advance(300);
  await expect(box).not.toHaveClass(/printing/);
  await expect(box.locator('.msg-arrow').filter({ visible: true })).not.toHaveCount(0);
});
