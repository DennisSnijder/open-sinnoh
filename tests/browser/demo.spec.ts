/**
 * The demo for a visitor without a ROM (main.ts `?demo`, pack-source.ts `staticSource`, tools/demo-pack.ts), on
 * desktop and phone: the ROM page's "Play the demo" → the demo's title → NEW GAME → the field; a save, a reload and
 * CONTINUE. Its saves are its own (game-scope.ts): the demo never offers the imported game's save, and the imported
 * game never offers the demo's (the dev packs read the imported game's names, so no ROM is needed for that side).
 * The new game's steps are the demo pack's intro. Screenshots go to test-artifacts/demo.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { DEMO_PACK_DIR } from '../../tools/demo-pack.ts';
import { newSave } from './demo-save.ts';
import { fastTitle, press, skipSetup, TitleScreens } from './intro.ts';
import { hasSave, saveGame } from './save.ts';
import { settle } from './settle.ts';

const SHOTS = 'test-artifacts/demo';
/** The demo's pack id: its saves are `main:<id>` (game-scope.ts). */
const DEMO_ID = (JSON.parse(readFileSync(join(DEMO_PACK_DIR, 'pack.json'), 'utf8')) as { id: string }).id;

/** The title, then the main menu (Enter or a tap). */
async function toMenu(page: Page, touch: boolean): Promise<void> {
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 30_000 });
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  if (touch) await page.locator('#title').tap();
  else await press(page, 'Enter');
  await expect.poll(() => page.evaluate(() => window.openSinnohTitle?.phase)).toBe('menu');
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
}

/** A save as the title's CONTINUE panel reads it, written into `slot` (the database as the app makes it). */
function seedSave(page: Page, slot: string, player: string): Promise<void> {
  return putSave(page, slot, JSON.stringify({ state: { names: { player, rival: 'Mo' }, gender: 'female', tick: 3000, badges: [], pokedex: { obtained: false } } }));
}

const savedIn = (page: Page, slot: string): Promise<unknown> =>
  page.evaluate(
    (slot) =>
      new Promise((resolve) => {
        const open = indexedDB.open('lantern-nds-saves', 1);
        open.onsuccess = () => {
          const get = open.result.transaction('saves').objectStore('saves').get(slot);
          get.onsuccess = () => (open.result.close(), resolve(get.result === undefined ? null : JSON.parse(get.result as string)));
        };
      }),
    slot,
  );

function putSave(page: Page, slot: string, save: string): Promise<void> {
  return page.evaluate(
    ([slot, save]) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('saves');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(save, slot);
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    [slot, save] as const,
  );
}

test('the ROM page plays the demo: new game, the field, a save, a reload and CONTINUE, kept in its own slot', async ({ page }, info) => {
  test.setTimeout(300_000);
  const touch = info.project.name === 'phone';
  const project = info.project.name;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && errors.push(m.text()));
  await skipSetup(page);
  await fastTitle(page);
  await page.goto('/');
  const play = page.getByRole('button', { name: 'Play the demo' });
  await expect(play).toBeVisible();
  await expect(page.locator('#demo-row')).toContainText('It needs no ROM.');
  await play.scrollIntoViewIfNeeded();
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-rom-page.png`, fullPage: true });
  if (touch) await play.tap();
  else await play.click();
  await expect(page).toHaveURL(/\?demo$/);
  await toMenu(page, touch);
  // No save yet: NEW GAME is the cursor.
  expect(await page.evaluate(() => window.openSinnohTitle!.focused)).toBe('new-game');
  // A place of another game, never saved (the title reads the slot again): the new game must not cost it.
  const place = await newSave();
  await putSave(page, `suspend:${DEMO_ID}`, JSON.stringify(place));
  if (touch) await page.locator('.tm-new-game').tap();
  else await press(page, 'KeyZ');
  const screens = new TitleScreens(page, touch);
  const flow = screens.flow('New game');
  await expect(flow).toBeVisible();
  await screens.menu(flow);
  await screens.choose(flow, 1);
  await screens.openBall(flow);
  await screens.gender(flow, 'girl');
  await screens.menu(flow);
  await screens.choose(flow, 0);
  await screens.name(flow, 'Kai', ['page:0', 'key:1:0', 'page:1', 'key:0:0', 'key:0:8']);
  await screens.menu(flow);
  await screens.choose(flow, 0);
  await screens.menu(flow);
  await screens.choose(flow, 0);
  await screens.name(flow, 'Mo', ['page:0', 'key:1:2', 'page:1', 'key:1:4']);
  await screens.menu(flow);
  await screens.choose(flow, 0);
  await screens.advance(flow, async () => (await page.locator('#title').count()) === 0, 2000);

  // The field of the demo's own pack.
  await expect(page.locator('#game')).toBeVisible();
  expect(await page.evaluate(() => window.openSinnohApp!.game.loadOrder[0]!.id)).toBe(DEMO_ID);
  await page.waitForFunction(() => window.openSinnohApp!.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${project}-field.png` });
  // Mum's wake-up call: A through its pages until the game can be saved.
  await expect
    .poll(
      async () => {
        if (await page.evaluate(() => window.openSinnohApp!.game.canSave())) return true;
        if (await page.evaluate(() => window.openSinnohApp!.game.scripts.view().message?.waitingForInput === true)) await press(page, 'KeyZ');
        return false;
      },
      { timeout: 30_000, intervals: [50] },
    )
    .toBe(true);
  expect(await savedIn(page, `main:${DEMO_ID}`)).toEqual(place);
  await saveGame(page, `main:${DEMO_ID}`);
  await expect.poll(() => savedIn(page, `before-mods:${DEMO_ID}`)).toEqual(place);
  // The imported game's slot is untouched.
  expect(await hasSave(page, 'main')).toBe(false);
  const saved = await page.evaluate(() => window.openSinnohApp!.game.state.player);

  // A new launch of the demo: CONTINUE shows its save and loads it.
  await page.reload();
  await toMenu(page, touch);
  const resume = page.locator('.tm-continue');
  await expect(resume).toContainText('Kai');
  if (touch) await resume.tap();
  else await press(page, 'Enter');
  await expect(page.locator('#title')).toHaveCount(0, { timeout: 10_000 });
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.player)).toEqual(saved);
  expect(errors).toEqual([]);
});

test("the demo never offers the imported game's save, nor the imported game the demo's", async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'storage only: one project');
  await skipSetup(page);
  await fastTitle(page);
  await page.goto('/');
  await seedSave(page, 'main', 'Kai');
  await seedSave(page, `main:${DEMO_ID}`, 'Moa');

  await page.goto('/?demo');
  await toMenu(page, false);
  await expect(page.locator('.tm-continue')).toContainText('Moa');
  await expect(page.locator('.tm-continue')).not.toContainText('Kai');

  // The imported game's names (the dev packs read them too: no ROM needed).
  await page.goto('/?packs=fixture&title');
  await toMenu(page, false);
  await expect(page.locator('.tm-continue')).toContainText('Kai');
  await expect(page.locator('.tm-continue')).not.toContainText('Moa');
});
