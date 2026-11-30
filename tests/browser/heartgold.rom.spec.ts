/**
 * HeartGold as a base game (OPENSINNOH_HGSS_ROM; skipped without it; docs/research/heartgold-1.md H1), on desktop and
 * phone: with Platinum imported too (a stand-in), the app asks which game to play; HeartGold's title, NEW GAME (no intro
 * yet) and New Bark's field; a walk into the player's house and out, a save into HeartGold's own slot (`main:heartgold`),
 * a reload, the choice again and CONTINUE. A Platinum save on the same device is untouched. All with the HeartGold
 * preview on (seedHgssImport; heartgold-preview.ts); without it a HeartGold ROM on the game's picker is still the
 * follower add-on. Screenshots go to test-artifacts/heartgold.
 */
import { expect, test, type Page } from '@playwright/test';
import { press, skipSetup } from './intro.ts';
import { hasSave, saveGame } from './save.ts';
import { seedHgssImport, seedPlatinumStandIn } from './seed.ts';
import { settle } from './settle.ts';

const ROM = process.env.OPENSINNOH_HGSS_ROM;
const SHOTS = 'test-artifacts/heartgold';
const SLOT = 'main:heartgold';

test.skip(!ROM, 'OPENSINNOH_HGSS_ROM is not set');

/** A stored Platinum save, as the slot holds one (only compared, never loaded). */
const PLATINUM_SAVE = JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '2026-01-01T00:00:00.000Z', state: { names: { player: 'Lucas', rival: 'Barry' }, gender: 'male', tick: 1, badges: [], pokedex: { obtained: false } } });

function slot(page: Page, name: string, value?: string): Promise<string | null> {
  return page.evaluate(
    ([name, value]) =>
      new Promise<string | null>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('saves');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', value === undefined ? 'readonly' : 'readwrite');
          const store = tx.objectStore('saves');
          const req = value === undefined ? store.get(name) : store.put(value, name);
          tx.oncomplete = () => (open.result.close(), resolve(value === undefined ? ((req.result as string | undefined) ?? null) : value));
          tx.onerror = () => reject(tx.error);
        };
      }),
    [name, value] as const,
  );
}

/** The game choice: HeartGold (a click, or a tap on the phone). */
async function chooseHeartGold(page: Page, touch: boolean): Promise<void> {
  const choice = page.locator('#game-choice');
  await expect(choice).toBeVisible({ timeout: 60_000 });
  await expect(choice.locator('[data-game]')).toHaveCount(2);
  const hg = choice.locator('[data-game="heartgold"]');
  if (touch) await hg.tap();
  else await hg.click();
}

/** The title, then the main menu. */
async function toMenu(page: Page, touch: boolean): Promise<void> {
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 120_000 });
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  if (touch) await page.locator('#title').tap();
  else await press(page, 'Enter');
  await expect.poll(() => page.evaluate(() => window.openSinnohTitle?.phase)).toBe('menu');
}

/** Holds a direction until the player's zone is `zone`. */
async function walkInto(page: Page, key: string, zone: string): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForFunction((z) => window.openSinnohApp!.game.state.player.zone === z, zone, { timeout: 30_000 });
  await page.keyboard.up(key);
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave(), undefined, { timeout: 30_000 });
}

test('HeartGold: chosen beside Platinum, a new game in New Bark, a walk, a save, a reload and CONTINUE', async ({ page }, info) => {
  test.setTimeout(400_000);
  const touch = info.project.name === 'phone';
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await seedPlatinumStandIn(page);
  await seedHgssImport(page);
  await slot(page, 'main', PLATINUM_SAVE);

  await page.goto('/');
  await chooseHeartGold(page, touch);
  await toMenu(page, touch);
  // No save yet: NEW GAME starts the game at once (no intro until H2).
  if (touch) await page.locator('.tm-new-game').tap();
  else await press(page, 'KeyZ');
  await expect(page.locator('#title')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('#game')).toBeVisible();
  expect(await page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id))).toEqual(['heartgold']);
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.player)).toMatchObject({ zone: 'heartgold:MAP_NEW_BARK', x: 695, z: 397 });
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave(), undefined, { timeout: 60_000 });
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-new-bark.png` });

  // Into the player's house and out again.
  await walkInto(page, 'ArrowUp', 'heartgold:MAP_NEW_BARK_PLAYER_HOUSE_1F');
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-house.png` });
  await walkInto(page, 'ArrowDown', 'heartgold:MAP_NEW_BARK');
  await saveGame(page, SLOT);
  const saved = await page.evaluate(() => window.openSinnohApp!.game.state.player);
  expect(await slot(page, 'main')).toBe(PLATINUM_SAVE);

  // A new launch: the choice again (HeartGold first, remembered), then CONTINUE loads HeartGold's save.
  await page.reload();
  await expect(page.locator('#game-choice [data-game]').first()).toHaveAttribute('data-game', 'heartgold', { timeout: 60_000 });
  await chooseHeartGold(page, touch);
  await toMenu(page, touch);
  const resume = page.locator('.tm-continue');
  await expect(resume).toContainText('Ethan');
  if (touch) await resume.tap();
  else await press(page, 'Enter');
  await expect(page.locator('#title')).toHaveCount(0, { timeout: 30_000 });
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.player)).toEqual(saved);
  expect(await slot(page, 'main')).toBe(PLATINUM_SAVE);
  expect(await hasSave(page, SLOT)).toBe(true);
  expect(errors).toEqual([]);
});

test('without the HeartGold preview, a HeartGold ROM on the game picker imports as the follower add-on, as before', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'the import: one project');
  test.setTimeout(300_000);
  await skipSetup(page);
  await page.goto('/');
  await page.locator('#rom-input').setInputFiles(ROM!);
  await expect(page.locator('#picker-note')).toContainText('every Pokémon can follow you. Now choose your Pokémon Platinum ROM', { timeout: 240_000 });
  const metas = await page.evaluate(
    () =>
      new Promise<{ addon?: string; base?: string }[]>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction('imports').objectStore('imports').getAll();
          get.onsuccess = () => (open.result.close(), resolve(get.result as { addon?: string; base?: string }[]));
          get.onerror = () => reject(get.error);
        };
      }),
  );
  expect(metas.map((m) => ({ addon: m.addon, base: m.base }))).toEqual([{ addon: 'hgss-followers', base: undefined }]);
  await expect(page.locator('#game-choice')).toBeHidden();
});
