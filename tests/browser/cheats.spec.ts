/**
 * Cheats (Options › Game › Cheats) on the fixture pack, in play: the first time with its backup, the switches, the item
 * picker by keys, gamepad and touch, the mark in the field and the line a game opens with. In light and dark every page of
 * it passes axe and has its contrast measured. Structure only, no pixels.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { axe } from './axe.ts';
import { contrastFailures } from './contrast.ts';
import { fastOpening, fastTitle, skipSetup } from './intro.ts';
import { installPads, PAD, press, run } from './pad.ts';
import { hasSave, saveGame } from './save.ts';

const board = (page: Page) => page.locator('[data-screen="options"]');
const row = (page: Page, id: string) => board(page).locator(`[data-setting="${id}"]`);
const wand = (page: Page) => page.locator('.hud-cheat');
const cheats = (page: Page) => page.evaluate(() => window.openSinnohApp!.game.state.cheats);
const count = (page: Page, item: string) => page.evaluate((i) => Object.values(window.openSinnohApp!.game.state.bag).flat().find((s) => s.item === i)?.count ?? 0, item);

async function toField(page: Page): Promise<void> {
  await skipSetup(page);
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 60_000 });
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
}
async function openCheats(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Start menu', exact: true }).click();
  await page.locator('[data-screen="start-menu"] [data-entry="options"]').click();
  const tab = board(page).locator('[role="tab"][data-section="game"]');
  await expect(async () => {
    await tab.click({ timeout: 1500 });
    await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 1500 });
  }).toPass();
  await row(page, 'cheats').getByRole('button', { name: 'OPEN' }).click();
  await expect(row(page, 'cheat/on')).toBeVisible();
}
/** Cheats on from the first time's sheet, without a backup. */
async function turnOn(page: Page): Promise<void> {
  await row(page, 'cheat/on').getByRole('switch').click();
  await page.getByRole('button', { name: 'TURN ON ONLY' }).click();
  await expect.poll(async () => (await cheats(page))?.on).toBe(true);
}
const closed = async (page: Page) => {
  await expect(async () => {
    if (await page.locator('[data-screen]').count()) await page.keyboard.press('Escape');
    await expect(page.locator('[data-screen]')).toHaveCount(0, { timeout: 500 });
  }).toPass();
};

test('the first time: a backup file and a kept copy; then the switches, the mark in the field and the line a game opens with', async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await toField(page);
  await expect(wand(page)).toBeHidden();
  await saveGame(page);
  await openCheats(page);

  // Everything waits for the main switch, and the sheet closed again changes nothing.
  await expect(row(page, 'cheat/walls')).toHaveAttribute('aria-disabled', 'true');
  await row(page, 'cheat/on').getByRole('switch').click();
  await expect(page.getByRole('dialog', { name: 'Turn cheats on?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Turn cheats on?' })).toHaveCount(0);
  expect(await cheats(page)).toBeUndefined();
  expect(await hasSave(page, 'before-mods')).toBe(false);

  await row(page, 'cheat/on').getByRole('switch').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'BACK UP AND TURN ON' }).click()]);
  const file = JSON.parse(readFileSync((await download.path())!, 'utf8')) as { state: { cheats?: unknown } };
  expect(file.state.cheats).toBeUndefined();
  await expect(row(page, 'cheat/on').getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  for (const id of ['walls', 'noWild', 'catch', 'shiny']) {
    await row(page, `cheat/${id}`).getByRole('switch').click();
    await expect(row(page, `cheat/${id}`).getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  }
  await row(page, 'cheat/exp').getByRole('button', { name: '4x' }).click();
  await expect.poll(() => cheats(page)).toMatchObject({ on: true, walls: true, noWild: true, catch: true, shiny: true, exp: 4 });
  await row(page, 'cheat/money').getByRole('button', { name: 'ADD' }).click();
  await page.getByRole('button', { name: '100,000' }).click();
  await expect.poll(() => page.evaluate(() => window.openSinnohApp!.game.state.money)).toBeGreaterThanOrEqual(100_000);

  // The save from before is kept too (`?packs=` lists no earlier saves; data-actions.test.ts has the row of it).
  expect(await hasSave(page, 'before-mods')).toBe(true);
  await closed(page);

  // In the field the mark leads straight back to the page.
  await expect(wand(page)).toBeVisible();
  await expect(wand(page)).toHaveAccessibleName('Cheats are on');
  await saveGame(page);
  await wand(page).click();
  await expect(row(page, 'cheat/on')).toBeVisible();
  // Off for a moment: no mark, and the choices are still there.
  await row(page, 'cheat/on').getByRole('switch').click();
  await expect.poll(async () => (await cheats(page))?.on).toBe(false);
  await closed(page);
  await expect(wand(page)).toBeHidden();
  // On again without a question. The page keeps the place as it goes, and CONTINUE goes on from there.
  await openCheats(page);
  await row(page, 'cheat/on').getByRole('switch').click();
  await expect.poll(() => cheats(page)).toMatchObject({ on: true, walls: true, exp: 4 });
  await expect(page.getByRole('dialog', { name: 'Turn cheats on?' })).toHaveCount(0);
  await closed(page);

  await fastTitle(page);
  await page.goto('/?packs=fixture&title');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await page.locator('#title').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
  await page.locator('.tm-continue').click();
  await page.waitForFunction(() => window.openSinnohApp?.game.canSave() === true, undefined, { timeout: 60_000 });
  await expect(page.getByText(/Cheats are on: .*Walk through walls.*4x experience/)).toBeVisible({ timeout: 30_000 });
  await expect(wand(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test('Get an item: the search, a pocket, how many, and a full pocket', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await toField(page);
  await openCheats(page);
  await turnOn(page);
  await row(page, 'cheat/items').getByRole('button', { name: 'CHOOSE' }).click();
  const find = page.getByRole('searchbox', { name: 'Find an item' });
  await expect(find).toBeVisible();
  const items = page.locator('.cheats-list .os-item');
  // The keyboard's: letters go to the search and not to the game, Enter to the list, Z gets.
  await find.fill('');
  await find.focus();
  await page.keyboard.type('tonic');
  await expect(items).toHaveCount(1);
  await expect(find).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(items.first()).toBeFocused();
  const before = await count(page, 'fixture:ITEM_TONIC');
  await page.keyboard.press('KeyZ');
  await expect.poll(() => count(page, 'fixture:ITEM_TONIC')).toBe(before + 1);
  await expect(page.getByText(/1 × .* is in your Bag\./)).toBeVisible();
  // Pressed: 99 at a time until the pocket has no room, which is said and gives none.
  await page.getByRole('button', { name: '99', exact: true }).click();
  for (let have = before + 1; have + 99 <= 999; have += 99) {
    await page.getByRole('button', { name: 'GET 99' }).click();
    await expect.poll(() => count(page, 'fixture:ITEM_TONIC')).toBe(have + 99);
  }
  const full = await count(page, 'fixture:ITEM_TONIC');
  await page.getByRole('button', { name: 'GET 99' }).click();
  await expect(page.getByText(`Your Bag has room for ${999 - full} more of these.`)).toBeVisible();
  expect(await count(page, 'fixture:ITEM_TONIC')).toBe(full);
  // Nothing found; a pocket ends the search.
  await find.fill('zzz');
  await expect(page.getByText('No item has that name.')).toBeVisible();
  // A touch, after the keys: the page has its touch sizes again.
  const balls = page.getByRole('tab', { name: 'Poké Balls' });
  await (isMobile ? balls.tap() : balls.click());
  await expect(find).toHaveValue('');
  await expect(items.filter({ hasText: 'Capture Orb' })).toBeVisible();
  // Nothing the story counts on.
  await expect(page.getByRole('tab', { name: /key|mail/i })).toHaveCount(0);
  if (isMobile) for (const e of await page.locator('.cheats-items button:visible, .cheats-items input:visible').all()) {
    const box = (await e.boundingBox())!;
    expect(Math.min(box.width, box.height), await e.textContent() ?? '').toBeGreaterThanOrEqual(43.5);
  }
});

test('all of it with a gamepad', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same path on every size');
  test.setTimeout(120_000);
  await installPads(page);
  await toField(page);
  const pad = async (...bs: (keyof typeof PAD)[]) => {
    for (const b of bs) {
      await press(page, PAD[b]);
      await run(page, 80);
    }
  };
  const cursor = page.locator('[data-setting].is-cursor');
  await openCheats(page);
  await expect(cursor).toHaveAttribute('data-setting', 'cheat/on');
  // Never saved: the sheet's one way on.
  await pad('a');
  await expect(page.getByRole('dialog', { name: 'Turn cheats on?' })).toBeVisible();
  await pad('a');
  await expect.poll(async () => (await cheats(page))?.on).toBe(true);
  await pad('down', 'a');
  await expect.poll(async () => (await cheats(page))?.walls).toBe(true);
  await pad('right');
  await expect.poll(async () => (await cheats(page))?.walls).toBeUndefined();
  // Down to Items, which opens on its list.
  for (let i = 0; i < 12 && (await cursor.getAttribute('data-setting')) !== 'cheat/items'; i++) await pad('down');
  await pad('a');
  await expect(page.locator('.cheats-items')).toBeVisible();
  await pad('r', 'down', 'right');
  const chosen = await page.locator('.cheats-list .is-cursor .lab').textContent();
  await pad('a');
  await expect(page.getByText(`5 × ${chosen} is in your Bag.`)).toBeVisible();
  await pad('b');
  await expect(cursor).toHaveAttribute('data-setting', 'cheat/items');
  await pad('b');
  await expect(cursor).toHaveAttribute('data-setting', 'cheats');
});

for (const theme of ['dark', 'light'] as const)
  test(`${theme}: every page of it passes axe, and its text and controls have their contrast`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await toField(page);
    const check = async (what: string) => {
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
      // Behind a dialog the rows are inert: nothing in them takes focus, and axe asks for something that does.
      const inert = await page.evaluate(() => !!document.querySelector('.options-rows')?.closest('[inert]'));
      const { violations } = await axe(page, '[data-screen="options"]');
      expect(violations.filter((v) => !inert || v.id !== 'scrollable-region-focusable'), what).toEqual([]);
      expect(await contrastFailures(page, '[data-screen="options"]'), what).toEqual([]);
    };
    await openCheats(page);
    await check('off');
    await row(page, 'cheat/on').getByRole('switch').click();
    await expect(page.getByRole('dialog', { name: 'Turn cheats on?' })).toBeVisible();
    await check('the first time');
    await page.getByRole('button', { name: 'TURN ON ONLY' }).click();
    await row(page, 'cheat/walls').getByRole('switch').click();
    await expect.poll(async () => (await cheats(page))?.walls).toBe(true);
    await check('on');
    await row(page, 'cheat/money').getByRole('button', { name: 'ADD' }).click();
    await expect(page.getByRole('dialog', { name: 'Add money' })).toBeVisible();
    await check('money');
    await page.keyboard.press('Escape');
    await row(page, 'cheat/items').getByRole('button', { name: 'CHOOSE' }).click();
    await expect(page.locator('.cheats-items')).toBeVisible();
    await check('items');
    await closed(page);
    // The mark's picture on its face: a part, 3 to 1.
    await expect(wand(page)).toBeVisible();
    const ratio = await wand(page).evaluate((b) => {
      const lum = (c: string) => {
        const [r, g, bl] = c.match(/[\d.]+/g)!.map(Number).map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
      };
      const s = getComputedStyle(b);
      // The button's face is its ::before (style.css).
      const [x, y] = [lum(s.color), lum(getComputedStyle(b, '::before').backgroundColor)].sort((p, q) => q - p);
      return (x! + 0.05) / (y! + 0.05);
    });
    expect(ratio).toBeGreaterThan(3);
  });
