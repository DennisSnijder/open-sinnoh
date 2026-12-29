/**
 * What must never cost a player their progress, on the fixture pack at desktop and phone:
 * - a new game not saved yet, its tab killed, over an older adventure's save: CONTINUE is the new game, the menu says the
 *   old save is kept, and it is, until the new game's own SAVE; the earlier save of a third adventure stays beside it;
 * - EXIT with a save the browser refuses does not leave: try again, or back to the game, the suspend point kept;
 * - an older save of the same adventure played on is what CONTINUE goes on from, and the one with more play is kept;
 * - a full disk at the start does not stop it: CONTINUE takes the place the page left;
 * - the player's save that does not open: it has not been changed, and what to do;
 * - a save that would not load again is refused in the SAVE window's words, reported, and the last one stays;
 * - a reset (the credits', the Battle Tower's REST) whose save the browser refuses waits in a dialog and tries again;
 *   over another adventure's save it goes to the suspend slot;
 * - the battle engine's chunk that did not load at the start loads at the battle; still gone there, the reload screen
 *   keeps the player's place;
 * - a visible tab closed, reloaded or sent elsewhere keeps the suspend point;
 * - a crash keeps the place, and a place that crashes again is the earlier save: CONTINUE is the save;
 * - a file missing from the import, however the renderer wraps it, leads to the import again;
 * - a lost WebGL context holds the game until it is back, and past five seconds asks for a reload.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createPokemon, type Id } from '@opensinnoh/core';
import { dexOf, pokeBallOf } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { readPack } from '../../packages/game/test/packs.ts';
import { mainCanvasStats } from '../../packages/cli/src/browser.ts';
import { inWebKit } from './engine.ts';
import { fastOpening, fastTitle, skipSetup } from './intro.ts';
import { saveGame } from './save.ts';
import { pageStrings } from './words.ts';

/** The battle engine's chunk in this run's build (`browserArtifacts`): the one with the sim's dex mod in it. */
const engineChunk = () => {
  const assets = join(import.meta.dirname, '../../test-artifacts/browser-build/assets');
  const found = readdirSync(assets).filter((f) => f.startsWith('src-') && f.endsWith('.js') && readFileSync(join(assets, f), 'utf8').includes('opensinnohpass'));
  if (found.length !== 1) throw new Error(`the battle engine's chunk is one of [${found.join(', ')}]`);
  return `**/assets/${found[0]!}`;
};

/** The game on its idle field (wall clock). */
async function toField(page: Page): Promise<void> {
  await skipSetup(page);
  await fastOpening(page);
  await fastTitle(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
}

const slot = (page: Page, key: 'main' | 'suspend' | 'before-mods' | 'before-mods-2') =>
  page.evaluate(
    (key) =>
      new Promise<string | null>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction('saves').objectStore('saves').get(key);
          get.onsuccess = () => {
            open.result.close();
            resolve((get.result as string | undefined) ?? null);
          };
        };
      }),
    key,
  );
const seedOf = (json: string | null) => (json === null ? null : (JSON.parse(json) as { state: { seed: number } }).state.seed);
const ticksOf = (json: string | null) => (json === null ? null : (JSON.parse(json) as { state: { tick: number } }).state.tick);

/** The stored save becomes an older, much longer one, by a player called Olda: of another adventure, unless `same`. */
const storeOldAdventure = (page: Page, { same = false, key = 'main', other = 1 }: { same?: boolean; key?: 'main' | 'before-mods'; other?: number } = {}) =>
  page.evaluate(
    ({ same, key, other }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          const store = tx.objectStore('saves');
          const get = store.get('main');
          get.onsuccess = () => {
            const env = JSON.parse(get.result as string);
            env.savedAt = '2020-01-01T00:00:00.000Z';
            Object.assign(env.state, { tick: 540_000 }, same ? {} : { seed: env.state.seed ^ other, trainerId: env.state.trainerId ^ other });
            env.state.names.player = 'Olda';
            store.put(JSON.stringify(env), key);
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { same, key, other },
  );

/** The title's main menu, from a page load. */
async function toMenu(page: Page): Promise<void> {
  await page.goto('/?packs=fixture&title');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await page.locator('#title').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
}

/** CONTINUE on the main menu, to the field; the game's tick there. */
async function continueGame(page: Page): Promise<number> {
  await page.locator('.tm-continue').click();
  await page.waitForFunction(() => (window.openSinnohApp?.ticks ?? 0) > 5 && !document.querySelector('.at-title'));
  return page.evaluate(() => window.openSinnohApp!.game.state.tick);
}

const hidePage = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });

const showPage = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });

/** The browser has no room for a save until `room()`. */
const fillDisk = (page: Page) =>
  page.evaluate(() => {
    const w = window as { room?: () => void };
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'saves') throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    };
    w.room = () => (IDBObjectStore.prototype.put = put);
  });

/** The credits have ended (or the Battle Tower's REST): the game has reset with this moment's save. */
const reset = (page: Page) =>
  page.evaluate(() => {
    const game = window.openSinnohApp!.game;
    const save = game.save();
    game.resetSave = () => save;
    game.hasReset = () => true;
    return save.state.tick;
  });

test("a new game not saved yet is what CONTINUE offers, beside an older adventure's save", async ({ page }, info) => {
  test.setTimeout(120_000);
  await toField(page);
  await saveGame(page);
  const fresh = seedOf(await slot(page, 'main'))!;
  await storeOldAdventure(page);
  const old = await slot(page, 'main');
  // A third adventure is the earlier save already.
  await storeOldAdventure(page, { key: 'before-mods', other: 2 });
  const third = await slot(page, 'before-mods');
  await hidePage(page);
  await expect.poll(() => slot(page, 'suspend').then(seedOf)).toBe(fresh);

  await toMenu(page);
  await expect(page.locator('.tm-status')).toContainText("This new game is not saved yet. Olda's save is kept until you save over it");
  // Worth knowing, not wrong: the calm banner.
  await expect(page.locator('.tm-status .os-banner.info')).toHaveCount(1);
  const status = (await page.locator('.tm-status').boundingBox())!;
  expect(status.y + status.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect(page.locator('.tm-continue')).not.toContainText('Olda');
  await page.screenshot({ path: `test-artifacts/save-safety/title-${info.project.name}.png` });
  await continueGame(page);
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.seed)).toBe(fresh);
  expect(await slot(page, 'main')).toBe(old);
  // Until this run writes its own, the place stays: a phone can kill the tab while it loads.
  expect(seedOf(await slot(page, 'suspend'))).toBe(fresh);

  // The new game's own SAVE replaces it, and it is an earlier save, beside the one that was there.
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  await saveGame(page);
  await expect.poll(() => slot(page, 'main').then(seedOf)).toBe(fresh);
  expect(await slot(page, 'before-mods')).toBe(third);
  expect(await slot(page, 'before-mods-2')).toBe(old);
});

test('EXIT with a save the browser refuses: it does not leave, tries again or goes back to the game, and the suspend point stays', async ({ page }, info) => {
  test.setTimeout(120_000);
  await toField(page);
  await playPastSave(page);
  const before = await slot(page, 'main');
  await hidePage(page);
  await expect.poll(() => slot(page, 'suspend')).not.toBeNull();
  const point = await slot(page, 'suspend');
  await showPage(page);
  await fillDisk(page);
  await page.evaluate(() => void ((window as { old?: true }).old = true));

  const window_ = page.locator('[data-screen="save"]');
  const phase = () => page.evaluate(() => (window.openSinnohApp!.game.app() as { phase?: string } | null)?.phase);
  await page.getByRole('button', { name: 'Start menu', exact: true }).click();
  await page.locator('[data-screen="start-menu"] [data-entry="exit"]').click();
  // Leave: yes. Save first: yes (the same buttons, on the next question).
  await expect(async () => {
    if ((await phase()) === 'ask') await window_.locator('[data-tap="yes"]').click({ timeout: 1000 });
    expect(await phase()).toBe('error');
  }).toPass({ timeout: 30_000 });
  await expect(window_.locator('.ui-error')).toContainText('out of storage space');
  await expect(window_.getByRole('button', { name: 'Try again' })).toBeVisible();
  for (const b of [window_.locator('.ui-error'), window_.locator('[data-tap="yes"]'), window_.locator('[data-tap="no"]')]) {
    const box = (await b.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  }
  await page.screenshot({ path: `test-artifacts/save-safety/exit-refused-${info.project.name}.png` });

  // Still full: the same window again. Nothing was lost.
  await window_.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(phase).toBe('saving');
  await expect.poll(phase, { timeout: 15_000 }).toBe('error');
  expect(await slot(page, 'main')).toBe(before);
  expect(await slot(page, 'suspend')).toBe(point);

  // Back to the game: it goes on, on the same page.
  await window_.getByRole('button', { name: 'Back to the game' }).click();
  await expect(page.locator('[data-screen]')).toHaveCount(0);
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  expect(await page.evaluate(() => (window as { old?: true }).old)).toBe(true);

  // Room again: SAVE says so, once it is written.
  await page.evaluate(() => (window as { room?: () => void }).room!());
  await saveGame(page);
  await expect.poll(() => slot(page, 'main').then(ticksOf)).toBeGreaterThan(ticksOf(before)!);
});

test('an older save played on is what CONTINUE goes on from; the one with more play is kept', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'the slots do not depend on the viewport');
  test.setTimeout(120_000);
  await toField(page);
  await saveGame(page);
  // The save is the same adventure's, much further on but saved earlier: this run goes on from an older file.
  await storeOldAdventure(page, { same: true });
  const longer = await slot(page, 'main');
  await hidePage(page);
  await expect.poll(() => slot(page, 'suspend')).not.toBeNull();

  await toMenu(page);
  await expect(page.locator('.tm-status')).toContainText('Your save with more play time is kept');
  expect(await continueGame(page)).toBeLessThan(500_000);
  expect(await slot(page, 'main')).toBe(longer);
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  await saveGame(page);
  await expect.poll(() => slot(page, 'main').then(ticksOf)).toBeLessThan(500_000);
  expect(await slot(page, 'before-mods')).toBe(longer);
});

test('a full disk at the start: the game opens, and CONTINUE goes on from the place the page left', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'the slots do not depend on the viewport');
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'saves' && localStorage.getItem('test:full')) throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await toField(page);
  const saved = await playPastSave(page);
  await page.evaluate(() => localStorage.setItem('test:full', '1'));
  await toMenu(page);
  expect(await continueGame(page)).toBeGreaterThan(saved + 30);
  expect(await slot(page, 'suspend')).toBeNull();
  // Not in its slot, so it stays where the page left it.
  expect(await page.evaluate(() => localStorage.getItem('opensinnoh:suspend-left:suspend'))).not.toBeNull();
});

/** Damages the stored save: `state[field]` is no longer what it was. */
const damageSave = (page: Page, field: 'party' | 'names') =>
  page.evaluate(
    (field) =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('lantern-nds-saves');
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          const store = tx.objectStore('saves');
          const get = store.get('main');
          get.onsuccess = () => {
            const env = JSON.parse(get.result as string);
            env.state[field] = 'gone';
            store.put(JSON.stringify(env), 'main');
          };
          tx.oncomplete = () => (open.result.close(), resolve());
        };
      }),
    field,
  );

test('a save that does not open: it has not been changed and what to do, at the title or at CONTINUE', async ({ page }, info) => {
  test.setTimeout(120_000);
  // Leaving the page would keep its place, which still opens: without it, CONTINUE is the save.
  await page.addInitScript(() => localStorage.setItem('lantern-nds:suspend', 'off'));
  await toField(page);
  await saveGame(page);
  const status = page.locator('.tm-status');
  // What the title's card shows is whole, the rest is not: CONTINUE finds it. Then the card's own data: the title does.
  for (const field of ['party', 'names'] as const) {
    await damageSave(page, field);
    const damaged = await slot(page, 'main');
    await toMenu(page);
    if (field === 'party') await page.locator('.tm-continue').click();
    await expect(status, field).toContainText('Your save could not be opened. It has not been changed.');
    await expect(status, field).not.toContainText('state.');
    const box = (await status.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    await page.screenshot({ path: `test-artifacts/save-safety/unreadable-${field}-${info.project.name}.png` });
    expect(await slot(page, 'main'), field).toBe(damaged);
  }
});

test('a save that would not load again is refused, reported, and the last one stays', async ({ page }, info) => {
  test.setTimeout(120_000);
  const reports: string[] = [];
  const { protocol, host } = new URL(info.project.use.baseURL!);
  await page.route(/\/api\/1\/envelope\//, (route) => {
    reports.push(route.request().postData() ?? '');
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.addInitScript((dsn) => ((window as { openSinnohTestDsn?: string }).openSinnohTestDsn = dsn), `${protocol}//public@${host}/1`);
  await toField(page);
  await page.evaluate(() => localStorage.setItem('lantern-nds:error-reports', 'true'));
  await saveGame(page);
  const before = await slot(page, 'main');
  await page.evaluate(() => (window.openSinnohApp!.game.state.coins = -1));
  await page.getByRole('button', { name: 'Start menu', exact: true }).click();
  await page.locator('[data-screen="start-menu"] [data-entry="save"]').click();
  await page.locator('[data-screen="save"] [data-tap="yes"]').click();
  const error = page.locator('[data-screen="save"] .ui-error');
  await expect(error).toContainText('Your previous save is kept');
  const box = (await error.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await page.screenshot({ path: `test-artifacts/save-safety/refused-${info.project.name}.png` });
  expect(await slot(page, 'main')).toBe(before);
  // Nor does a hidden page keep it as the suspend point.
  await page.locator('[data-screen="save"] [data-tap="ok"]').click();
  await expect(async () => {
    if (await page.locator('[data-screen]').count()) await page.keyboard.press('Escape');
    await expect(page.locator('[data-screen]')).toHaveCount(0, { timeout: 500 });
  }).toPass();
  await hidePage(page);
  expect(await slot(page, 'main')).toBe(before);
  expect(await slot(page, 'suspend')).toBeNull();
});

test('a reset whose save the browser refuses says so and tries again', async ({ page }, info) => {
  test.setTimeout(120_000);
  await toField(page);
  await saveGame(page);
  const before = await slot(page, 'main');
  await fillDisk(page);
  const ticks = await reset(page);
  const dialog = page.getByRole('alertdialog', { name: 'Your game is not saved yet' });
  await expect(dialog).toContainText('out of storage space');
  const again = dialog.getByRole('button', { name: 'Try again' });
  await expect(again).toBeFocused();
  await page.screenshot({ path: `test-artifacts/save-safety/retry-${info.project.name}.png` });
  // Still full: asked again, the save before it untouched.
  await again.click();
  await expect(again).toBeFocused();
  expect(await slot(page, 'main')).toBe(before);
  // Room again: written, and the page starts over.
  await page.evaluate(() => {
    (window as { room?: () => void; old?: true }).room!();
    (window as { old?: true }).old = true;
  });
  await again.click();
  await page.waitForFunction(() => !(window as { old?: true }).old && (window.openSinnohApp?.ticks ?? 0) > 0);
  expect(ticksOf(await slot(page, 'main'))).toBe(ticks);
  expect(await slot(page, 'suspend')).toBeNull();
});

test("a reset never replaces another adventure's save: it goes beside it", async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'the slots do not depend on the viewport');
  test.setTimeout(120_000);
  await toField(page);
  await saveGame(page);
  await storeOldAdventure(page);
  const old = await slot(page, 'main');
  await page.evaluate(() => void ((window as { old?: true }).old = true));
  const ticks = await reset(page);
  await page.waitForFunction(() => !(window as { old?: true }).old && (window.openSinnohApp?.ticks ?? 0) > 0);
  expect(await slot(page, 'main')).toBe(old);
  expect(ticksOf(await slot(page, 'suspend'))).toBe(ticks);
});

/** Puts the player, with a Pokémon, on the road below the fixture's trainer Rook (tests/integration/fixture-trainers.test.ts), on an idle field. */
async function toTrainer(page: Page): Promise<void> {
  const reg = loadGamePacks([readPack('fixture')]).registries;
  const mon = createPokemon(dexOf(reg), { species: 'fixture:SPECIES_SKYLET' as Id, level: 20, pid: 0x1234_5679, ivs: 20, otId: 0x0001_0002, otName: 'Ari', otGender: 'male', ball: pokeBallOf(reg) });
  await page.evaluate((mon) => {
    const { game } = window.openSinnohApp!;
    const env = game.save();
    env.state.player = { ...env.state.player, zone: 'fixture:ROUTE_E' as Id, x: 42, z: 15, y: 0, facing: 'up' };
    env.state.party = [mon];
    env.state.objects = [];
    game.load(env, 'arrival');
  }, mon);
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
}

/** Walks into Rook's sight and reads on until the battle is asked for. */
async function startBattle(page: Page): Promise<void> {
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => window.openSinnohApp!.game.scripts.running());
  await page.keyboard.up('ArrowUp');
  await expect(async () => {
    await page.keyboard.press('KeyZ');
    expect(await page.evaluate(() => window.openSinnohApp!.game.inBattle())).toBe(true);
  }).toPass({ intervals: [200], timeout: 20_000 });
}

test('the battle engine that did not load at the start loads at the battle', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'loading does not depend on the viewport');
  test.setTimeout(120_000);
  let asked = 0;
  await page.route(engineChunk(), (route) => (asked++, route.abort()));
  await toField(page);
  await expect.poll(() => asked).toBeGreaterThan(0);
  await page.unroute(engineChunk());
  await toTrainer(page);
  await startBattle(page);
  // WebKit never fetches a module again once it failed (packages/app/src/chunk.ts): the player reloads, the place kept.
  if (inWebKit(page)) return void (await expect(page.getByRole('alertdialog', { name: 'OpenSinnoh needs a reload' })).toContainText('Your place is kept'));
  await page.waitForFunction(() => window.openSinnohApp!.game.battle !== null, undefined, { timeout: 30_000 });
  await expect(page.locator('.crash')).toHaveCount(0);
});

test("the battle engine still missing at the battle: the reload screen keeps the player's place, with the suspend point off", async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('lantern-nds:suspend', 'off'));
  let asked = 0;
  await page.route(engineChunk(), (route) => (asked++, route.fulfill({ status: 404, body: 'gone' })));
  await toField(page);
  await expect.poll(() => asked).toBeGreaterThan(0);
  const seed = await page.evaluate(() => window.openSinnohApp!.game.state.seed);
  await toTrainer(page);
  // The last idle moment is kept every three seconds.
  await page.waitForTimeout(3500);
  await startBattle(page);
  const screen = page.getByRole('alertdialog', { name: 'OpenSinnoh needs a reload' });
  await expect(screen).toContainText('Your place is kept: reload, and CONTINUE goes on from there.');
  await page.screenshot({ path: `test-artifacts/save-safety/reload-${info.project.name}.png` });
  expect(seedOf(await slot(page, 'suspend'))).toBe(seed);
});

test('a page left in a battle: CONTINUE goes on from before it, and says so once the field is back', async ({ page }) => {
  test.setTimeout(120_000);
  await toField(page);
  await toTrainer(page);
  // The last idle moment is kept every three seconds.
  await page.waitForTimeout(3500);
  await startBattle(page);
  await page.goto('/?packs=fixture&title&continue');
  await expect(page.locator('.ui-toast')).toHaveText((await pageStrings(page)).game.backBefore.battle, { timeout: 30_000 });
  // It is over the field, with the place's name gone (on a phone both stand at the top).
  expect(await page.evaluate(() => [window.openSinnohApp!.game.canSave(), window.openSinnohApp!.game.mapPopup()])).toEqual([true, null]);
});

/** The game's own SAVE, then some ticks more: what the suspend point must hold and the save does not. */
async function playPastSave(page: Page): Promise<number> {
  await saveGame(page);
  await expect(page.locator('[data-screen]')).toHaveCount(0);
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  const saved = ticksOf(await slot(page, 'main'))!;
  await page.waitForFunction((t) => window.openSinnohApp!.game.state.tick > t + 60 && window.openSinnohApp!.game.canSave(), saved);
  return saved;
}

for (const [how, leave] of [
  ['closed', (page: Page) => page.close({ runBeforeUnload: true })],
  ['reloaded', (page: Page) => page.evaluate(() => location.reload())],
  ['sent to another page', (page: Page) => page.evaluate(() => location.assign('/robots.txt'))],
] as const)
  test(`a visible tab ${how} keeps the player's place`, async ({ page, context }, info) => {
    test.skip(info.project.name === 'phone', 'leaving a page does not depend on the viewport');
    test.skip(how === 'closed' && inWebKit(page), "Playwright's WebKit closes a page without its pagehide");
    test.setTimeout(120_000);
    // A second tab of the site, without the game, to read the slots from.
    const other = await context.newPage();
    await other.goto('/robots.txt');
    await page.bringToFront();
    await toField(page);
    const saved = await playPastSave(page);
    expect(await slot(other, 'suspend')).toBeNull();
    await leave(page);
    // The next start's CONTINUE.
    await other.goto('/?packs=fixture&title&continue');
    await other.waitForFunction(() => (window.openSinnohApp?.ticks ?? 0) > 5 && !document.querySelector('.at-title'), undefined, { timeout: 30_000 });
    expect(await other.evaluate(() => window.openSinnohApp!.game.state.tick)).toBeGreaterThan(saved + 30);
  });

const throwInTick = (page: Page) =>
  page.evaluate(() => {
    window.openSinnohApp!.game.step = () => {
      throw new Error('test crash');
    };
  });

test('what fails because the page is leaving (Safari cancels its loads first) is no crash; a page that stays shows it after all', async ({ page }) => {
  await toField(page);
  await page.evaluate(() => dispatchEvent(new Event('beforeunload')));
  await throwInTick(page);
  const ticks = await page.evaluate(() => window.openSinnohApp!.ticks);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => window.openSinnohApp!.ticks), 'the loop stopped').toBe(ticks);
  await expect(page.locator('.crash')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('lantern-nds:suspend-crashed'))).toBeNull();
  await expect(page.locator('.crash')).toBeVisible({ timeout: 10_000 });
});

test('a crash keeps the place once; a place that crashes again is the earlier save, and CONTINUE is the save', async ({ page }) => {
  test.setTimeout(180_000);
  const crash = page.getByRole('alertdialog', { name: 'Something went wrong' });
  await toField(page);
  const saved = await playPastSave(page);
  // The last idle moment is kept every three seconds.
  await page.waitForFunction((t) => window.openSinnohApp!.game.state.tick > t + 180, saved);
  await throwInTick(page);
  await expect(crash).toContainText('Your place is kept');
  const kept = ticksOf(await slot(page, 'suspend'))!;
  expect(kept).toBeGreaterThan(saved);
  // Leaving the crash screen is a page going away too: the crashed game does not write again.
  const cont = async () => {
    await page.goto('/?packs=fixture&title&continue');
    await page.waitForFunction(() => (window.openSinnohApp?.ticks ?? 0) > 5 && !document.querySelector('.at-title'), undefined, { timeout: 30_000 });
    return page.evaluate(() => window.openSinnohApp!.game.state.tick);
  };
  expect(await cont()).toBeGreaterThanOrEqual(kept);
  await throwInTick(page);
  await expect(crash).toContainText('Progress since your last save may be lost');
  await expect.poll(() => slot(page, 'suspend')).toBeNull();
  expect(ticksOf(await slot(page, 'before-mods'))).toBe(kept);
  const again = await cont();
  expect(again).toBeGreaterThanOrEqual(saved);
  expect(again).toBeLessThan(kept);
});

test('a file missing from the import, wrapped by the renderer, says the import is incomplete', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'the crash screen itself is in telemetry.spec.ts');
  await toField(page);
  await page.evaluate(async () => {
    const { ImportIncompleteError } = (await new Function('u', 'return import(u)')('/__test/store.js')) as typeof import('../../packages/app/src/store.ts');
    window.openSinnohApp!.game.step = () => {
      throw new Error('render: chunk 1,2 failed to load: gone', { cause: new ImportIncompleteError('missing a.gltf') });
    };
  });
  await expect(page.locator('.crash')).toContainText('Your imported game data is incomplete.');
});

test('a lost WebGL context holds the game; restored it goes on, not restored it asks for a reload', async ({ page }, info) => {
  test.setTimeout(120_000);
  await toField(page);
  const context = (what: 'loseContext' | 'restoreContext') =>
    page.evaluate((what) => {
      const w = window as { lost?: WEBGL_lose_context };
      w.lost ??= (document.getElementById('main-canvas') as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
      w.lost[what]();
    }, what);
  const tick = () => page.evaluate(() => window.openSinnohApp!.game.state.tick);
  const { colours } = await mainCanvasStats(page);
  await context('loseContext');
  await page.waitForFunction(() => window.openSinnohApp!.hold().reason === 'the lost graphics');
  const at = await tick();
  await page.waitForTimeout(500);
  expect(await tick()).toBe(at);
  await context('restoreContext');
  await page.waitForFunction((t) => window.openSinnohApp!.game.state.tick > t + 10, at);
  // The picture is whole again.
  await expect.poll(async () => (await mainCanvasStats(page)).colours).toBeGreaterThan(colours / 2);

  await context('loseContext');
  const screen = page.getByRole('alertdialog', { name: 'OpenSinnoh needs a reload' });
  await expect(screen).toContainText("The browser lost the game's graphics and did not bring them back. Your place is kept", { timeout: 20_000 });
  await page.screenshot({ path: `test-artifacts/save-safety/graphics-${info.project.name}.png` });
  expect(await slot(page, 'suspend')).not.toBeNull();
});
