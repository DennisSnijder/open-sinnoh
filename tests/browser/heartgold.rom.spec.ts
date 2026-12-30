/**
 * HeartGold as a base game (OPENSINNOH_HGSS_ROM; skipped without it; docs/research/heartgold-1.md H1 and H2's screens),
 * on desktop and phone: with Platinum imported too (a stand-in), the app asks which game to play; HeartGold's title
 * (Ho-Oh; the wordmark whole and on top across its flight), NEW GAME and Oak's intro (NO INFO NEEDED, the boy, a name) to the player's bedroom; down the stairs, Mom's scene and out,
 * into the player's house and out, a save into HeartGold's own slot (`main:heartgold`), a reload, the choice again and
 * CONTINUE. A Platinum save on the same device is untouched. All with the HeartGold
 * preview on (seedHgssImport; heartgold-preview.ts); without it a HeartGold ROM on the game's picker is still the
 * follower add-on. Screenshots go to test-artifacts/heartgold.
 */
import { expect, test, type Page } from '@playwright/test';
import { fastForward, fastTitle, inRealTime, press, setFastSpeed, skipSetup, ticks, TitleScreens } from './intro.ts';
import { hasSave, saveGame } from './save.ts';
import { seedHgssImport, seedPlatinumStandIn } from './seed.ts';
import { settle } from './settle.ts';
import { HEARTGOLD_ROM } from '../hgss-rom.ts';

const ROM = HEARTGOLD_ROM;
const SHOTS = 'test-artifacts/heartgold';
const SLOT = 'main:heartgold';

test.skip(!ROM, 'OPENSINNOH_HGSS_ROM is not set, or not the US HeartGold');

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

/** Moments of the title's scene: the flight's holds and legs, and the wing beats over the wordmark (measured). */
const TITLE_FRAMES = [100, 200, 500, 800, 1100, 1300];

/**
 * The title's composition over its flight: at each sampled frame the wordmark shows every letter (its reveal over)
 * and is what the page draws at each letter's centre (nothing of the 3D over it), and a shot of the frame. Returns the
 * share of the wordmark's box Ho-Oh's body draws behind it at each frame (logged: the DS frames Ho-Oh to fill its
 * screen, so its wings pass behind the wordmark).
 */
async function titleComposition(page: Page, shot: string): Promise<number[]> {
  const letters = page.locator('.title-brand svg g.f');
  await expect.poll(() => letters.evaluateAll((gs) => gs.length > 0 && gs.every((g) => getComputedStyle(g).visibility === 'visible'))).toBe(true);
  const covers: number[] = [];
  for (const frame of TITLE_FRAMES) {
    await page.evaluate((f) => window.openSinnohTitle!.seekScene(f), frame);
    await ticks(page, 2);
    // The brand takes no pointer events (taps go to the title), which hit testing skips: on for the test only.
    const onTop = await letters.evaluateAll((gs) => {
      const brand = document.querySelector<HTMLElement>('.title-brand')!;
      brand.style.pointerEvents = 'auto';
      const hits = gs.map((g) => {
        const r = g.getBoundingClientRect();
        return !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.title-brand');
      });
      brand.style.pointerEvents = '';
      return hits;
    });
    expect(onTop.every(Boolean), `frame ${frame}: a letter of the wordmark is under something`).toBe(true);
    covers.push(await page.evaluate(() => window.openSinnohTitle!.modelOverWordmark()));
    await page.screenshot({ path: `${shot}-${frame}.png` });
  }
  return covers;
}

/** The title, then the main menu. */
async function toMenu(page: Page, touch: boolean, shot?: string): Promise<void> {
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 120_000 });
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  if (shot) console.log(`${shot}: Ho-Oh's body behind the wordmark at frames ${TITLE_FRAMES.join(', ')}: ${(await inRealTime(page, () => titleComposition(page, shot))).map((c) => c.toFixed(2)).join(', ')}`);
  if (touch) await page.locator('#title').tap();
  else await press(page, 'Enter');
  await expect.poll(() => page.evaluate(() => window.openSinnohTitle?.phase)).toBe('menu');
}

/** Holds a direction until the player stands at (x, z). */
async function walkTo(page: Page, key: string, x: number, z: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForFunction(([x, z]) => window.openSinnohApp!.game.state.player.x === x && window.openSinnohApp!.game.state.player.z === z, [x, z] as const, { timeout: 30_000 });
  await page.keyboard.up(key);
}

/**
 * A scene's messages, answered with A (KeyZ) until the game can save again; a shot of its first message. The loop
 * runs on the wall clock: each press waits until the message has changed or the scene is over.
 */
async function throughScene(page: Page, shot: string): Promise<void> {
  const waiting = () => page.evaluate(() => window.openSinnohApp!.game.scripts.view().message?.waitingForInput === true);
  await page.waitForFunction(() => window.openSinnohApp!.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 30_000 });
  await page.screenshot({ path: shot });
  for (let i = 0; i < 100 && !(await page.evaluate(() => window.openSinnohApp!.game.canSave())); i++) {
    if (!(await waiting())) {
      await page.waitForFunction(() => window.openSinnohApp!.game.canSave() || window.openSinnohApp!.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 30_000 });
      continue;
    }
    const text = await page.evaluate(() => window.openSinnohApp!.game.scripts.view().message?.text);
    await page.keyboard.down('KeyZ');
    await page.waitForFunction((t) => window.openSinnohApp!.game.scripts.view().message?.text !== t || !window.openSinnohApp!.game.scripts.view().message?.waitingForInput, text, { timeout: 30_000 });
    await page.keyboard.up('KeyZ');
  }
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave(), undefined, { timeout: 30_000 });
}

/** Holds a direction until the player's zone is `zone`. */
async function walkInto(page: Page, key: string, zone: string): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForFunction((z) => window.openSinnohApp!.game.state.player.zone === z, zone, { timeout: 30_000 });
  await page.keyboard.up(key);
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave(), undefined, { timeout: 30_000 });
}

test('HeartGold: chosen beside Platinum, the title, Oak\'s intro to the bedroom, a walk, a save, a reload and CONTINUE', async ({ page }, info) => {
  test.setTimeout(600_000);
  const touch = info.project.name === 'phone';
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await fastTitle(page);
  await setFastSpeed(page);
  await seedPlatinumStandIn(page);
  await seedHgssImport(page);
  await slot(page, 'main', PLATINUM_SAVE);

  await page.goto('/');
  await chooseHeartGold(page, touch);
  await toMenu(page, touch, `${SHOTS}/${info.project.name}-title`);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-title-menu.png` });
  // No save yet: NEW GAME runs Oak's intro.
  if (touch) await page.locator('.tm-new-game').tap();
  else await press(page, 'KeyZ');
  const screens = new TitleScreens(page, touch);
  const intro = screens.flow('New game');
  await expect(intro).toBeVisible({ timeout: 30_000 });
  expect(await screens.menu(intro)).toEqual(['ADVENTURE INFO', 'NO INFO NEEDED']);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-intro-topics.png` });
  await screens.choose(intro, 1);
  // Oak, Marill, then the gender choice: Ethan and Lyra in their frames.
  await screens.advance(intro, async () => (await intro.locator('.intro-avatar').count()) === 2, 2000);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-intro-gender.png` });
  await screens.gender(intro, 'boy');
  expect(await screens.menu(intro)).toEqual(['YES', 'NO']);
  await screens.choose(intro, 0);
  await screens.name(intro, 'Kai', ['page:0', 'key:1:0', 'page:1', 'key:0:0', 'key:0:8']);
  expect(await screens.menu(intro)).toEqual(['YES', 'NO']);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-intro-name.png` });
  await screens.choose(intro, 0);
  // The closing words and the shrink, then the game in the bedroom.
  await screens.advance(intro, async () => (await page.locator('#title').count()) === 0, 2000);
  await expect(page.locator('#game')).toBeVisible();
  expect(await page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id))).toEqual(['heartgold']);
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.player)).toMatchObject({ zone: 'heartgold:MAP_NEW_BARK_PLAYER_HOUSE_2F', x: 6, z: 6 });
  expect(await page.evaluate(() => [window.openSinnohApp!.game.state.names.player, window.openSinnohApp!.game.state.gender])).toEqual(['Kai', 'male']);
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave(), undefined, { timeout: 60_000 });
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-bedroom.png` });

  // Down the stairs (3, 4: west into them), Mom's scene (A through her words), and out of the house's door: outside,
  // Marill and Lyra run past.
  await walkTo(page, 'ArrowLeft', 3, 6);
  await walkTo(page, 'ArrowUp', 3, 4);
  await page.keyboard.down('ArrowLeft');
  await page.waitForFunction(() => window.openSinnohApp!.game.state.player.zone === 'heartgold:MAP_NEW_BARK_PLAYER_HOUSE_1F', undefined, { timeout: 30_000 });
  await page.keyboard.up('ArrowLeft');
  await fastForward(page, async () => {
    await throughScene(page, `${SHOTS}/${info.project.name}-mom.png`);
    await walkInto(page, 'ArrowDown', 'heartgold:MAP_NEW_BARK');
  });
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.player)).toMatchObject({ zone: 'heartgold:MAP_NEW_BARK', x: 695, z: 397 });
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
  await expect(resume).toContainText('Kai');
  if (touch) await resume.tap();
  else await press(page, 'Enter');
  await expect(page.locator('#title')).toHaveCount(0, { timeout: 30_000 });
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.player)).toEqual(saved);
  expect(await slot(page, 'main')).toBe(PLATINUM_SAVE);
  expect(await hasSave(page, SLOT)).toBe(true);
  expect(errors).toEqual([]);
});

test('without the HeartGold preview, a HeartGold ROM on the game picker goes to Johto, and the page asks for Platinum', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'the import: one project');
  test.setTimeout(300_000);
  await skipSetup(page);
  await page.goto('/');
  await page.locator('#rom-input').setInputFiles(ROM!);
  await expect(page.locator('#picker-note')).toContainText('goes to Johto. Now add Pokémon Platinum');
  await expect(page.locator('#johto')).toContainText('Johto is on', { timeout: 240_000 });
  await expect(page.locator('#picker')).toBeVisible();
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
