/**
 * The kept HeartGold ROM with the real imports (OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM; skipped without them): both
 * ROMs added from their files are kept; an update of both importers, and one of HeartGold's alone, convert them by
 * themselves to the very same game with Johto on, and the save stays as it was; without the copy the update opens the game,
 * and HeartGold's file is taken and kept again; Options › Data deletes the copy alone, and with HeartGold; where both do
 * not fit, Platinum's is the one that stays. Prints times and sizes.
 */
import { expect, type Page } from '@playwright/test';
import { ADDON_VERSION } from '../../packages/app/src/importer.ts';
import type { ImportMeta } from '../../packages/app/src/store.ts';
import { hgssSha1 } from '../hgss-rom.ts';
import { romSha1 } from '../rom.ts';
import { fileChooser, inWebKit } from './engine.ts';
import { fastTitle, skipSetup } from './intro.ts';
import { keptInBrowser, test } from './kept.ts';
import { appStrings } from './words.ts';

const [ROM, HGSS] = [process.env.OPENSINNOH_NDS_ROM, process.env.OPENSINNOH_HGSS_ROM];
test.skip(!ROM || !HGSS, 'OPENSINNOH_NDS_ROM and OPENSINNOH_HGSS_ROM are needed');
test.describe.configure({ mode: 'serial' });

type Store = typeof import('../../packages/app/src/store.ts');
const SHOTS = 'test-artifacts/kept-heartgold';
const SAVE = '{"a save":1}';
/** The slot this spec fills: another base pack's, so the title does not read it. */
const SLOT = 'other:main';
const board = (page: Page) => page.locator('[data-screen="options"]');
const row = (page: Page, id: string) => board(page).locator(`[data-setting="${id}"]`);
const start = (page: Page) => page.locator('#start-playing');

/** The stored imports, the game's first: the row of each, and one digest over its files' paths and bytes. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    const hex = async (bytes: BufferSource) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const found = [];
    for (const meta of (await store.listImports(db)).sort((a, b) => Number(!!a.addon) - Number(!!b.addon))) {
      const keys = await store.done(db.transaction('files').objectStore('files').getAllKeys(IDBKeyRange.bound([meta.key], [meta.key, []])));
      let all = '';
      for (const key of keys) {
        const value: unknown = await store.done(db.transaction('files').objectStore('files').get(key));
        all += `${(key as string[])[1]}:${await hex(value instanceof Blob ? await value.arrayBuffer() : (value as BufferSource))}\n`;
      }
      found.push({ meta, digest: await hex(new TextEncoder().encode(all)) });
    }
    db.close();
    return found;
  });
type Stored = Awaited<ReturnType<typeof stored>>;
const digests = (s: Stored) => s.map((i) => [i.meta.importerVersion, i.digest]);

/** The stored save: written when `write`, then read. */
const save = (page: Page, write = false) =>
  page.evaluate(
    ({ SLOT, SAVE, write }) =>
      new Promise<unknown>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('saves');
        open.onerror = () => reject(open.error!);
        open.onsuccess = () => {
          const saves = open.result.transaction('saves', 'readwrite').objectStore('saves');
          if (write) saves.put(SAVE, SLOT);
          const get = saves.get(SLOT);
          get.onsuccess = () => (open.result.close(), resolve(get.result));
        };
      }),
    { SLOT, SAVE, write },
  );

/** As after an update that bumped these imports' importers. Leaves the page on an empty one. */
async function outdate(page: Page, imports: readonly ImportMeta[]): Promise<void> {
  await page.goto('/__opensinnoh/packs.json');
  await page.evaluate(async (imports) => {
    const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
    const db = await store.openDb();
    for (const m of imports) await store.putMeta(db, { ...m, importerVersion: m.addon ? 'hgss-1' : 'platinum-1' });
    db.close();
  }, imports);
}

const title = (page: Page) => page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 300_000 });
const usage = (page: Page) => page.evaluate(async () => Math.round(((await navigator.storage.estimate()).usage ?? 0) / 1048576));
const packs = (page: Page) => page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => p.id));

async function options(page: Page): Promise<void> {
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 60_000 });
  await page.locator('#title').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
  await page.locator('.tm-options').click();
  await board(page).locator('[role="tab"][data-section="data"]').click();
}

test('kept with Platinum, converted by itself after an update, deleted alone and with HeartGold', async ({ page }, info) => {
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await skipSetup(page);
  await fastTitle(page);
  await page.goto('/');
  await page.locator('#rom-input').setInputFiles(ROM!);
  await page.locator('#addon-input').setInputFiles(HGSS!);
  await expect(page.locator('#johto-added')).toBeVisible({ timeout: 600_000 });
  // Either ROM may have gone first.
  await expect(start(page)).not.toHaveAttribute('aria-disabled', /./, { timeout: 600_000 });
  for (const id of ['#rom-not-kept', '#johto-not-kept']) await expect(page.locator(id)).toBeHidden();
  const [platinum, heartgold] = [await keptInBrowser(page), await keptInBrowser(page, 'heartgold')];
  expect([platinum?.sha1, heartgold?.sha1]).toEqual([romSha1(), hgssSha1()]);
  const first = await stored(page);
  expect(first).toHaveLength(2);
  console.log(`kept: Platinum ${platinum!.bytes}, HeartGold ${heartgold!.bytes} bytes; add-on import ${first[1]!.meta.bytes} bytes; storage used ${await usage(page)} MB`);

  // Both importers changed. The page never asks for anything.
  await outdate(page, first.map((i) => i.meta));
  expect(await save(page, true)).toBe(SAVE);
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => {
      new MutationObserver(() => {
        if (['picker', 'start-playing', 'johto-offer'].some((id) => document.getElementById(id)?.getClientRects().length)) sessionStorage.setItem('asked', '1');
      }).observe(document.body, { subtree: true, childList: true, attributes: true });
    });
  });
  let t0 = Date.now();
  await page.goto('/');
  await expect(page.locator('#rom')).toContainText(appStrings().rom.updating);
  await expect(page.locator('#johto')).toContainText(appStrings().rom.waitingForPlatinum);
  await title(page);
  console.log(`both converted, to the title: ${Date.now() - t0} ms; storage used ${await usage(page)} MB`);
  expect(digests(await stored(page))).toEqual(digests(first));
  expect(await packs(page)).toEqual(['platinum', 'hgss', 'johto']);

  // HeartGold's alone.
  await outdate(page, [first[1]!.meta]);
  t0 = Date.now();
  await page.goto('/');
  await expect(page.locator('#addon-job')).toBeVisible();
  await expect(page.locator('#johto')).toContainText(appStrings().rom.steps.world, { timeout: 60_000 });
  await page.screenshot({ path: `${SHOTS}/real-updating-${info.project.name}.png` });
  await title(page);
  console.log(`HeartGold converted, to the title: ${Date.now() - t0} ms`);
  expect(digests(await stored(page))).toEqual(digests(first));
  expect(await packs(page)).toEqual(['platinum', 'hgss', 'johto']);
  expect(await save(page)).toBe(SAVE);
  expect([await keptInBrowser(page), await keptInBrowser(page, 'heartgold')]).toEqual([platinum, heartgold]);
  expect(await page.evaluate(() => sessionStorage.getItem('asked'))).toBeNull();

  // A conversion that did not end well, and was said: the game opens without it, and Options' ADD needs no file.
  await outdate(page, [first[1]!.meta]);
  await page.evaluate((version) => localStorage.setItem('opensinnoh:converting-heartgold', `${version} told`), ADDON_VERSION);
  await page.goto('/');
  await title(page);
  expect(await packs(page)).toEqual(['platinum']);
  await options(page);
  await row(page, 'addon').hover();
  await expect(row(page, 'addon')).toContainText(appStrings().heartGoldCopy.addText.split('\n')[0]!);
  await page.screenshot({ path: `${SHOTS}/add-${info.project.name}.png` });
  await row(page, 'addon').locator('.options-value').click();
  await expect(page.locator('#addon-job')).toBeVisible();
  await page.waitForFunction(() => window.openSinnohApp?.game.loadOrder.some((p) => p.id === 'johto'), undefined, { timeout: 300_000 });
  await title(page);
  expect(digests(await stored(page))).toEqual(digests(first));

  // Options › Data: the copy goes by itself, and the storage line with it.
  await options(page);
  await expect(row(page, 'keptHeartGold')).toContainText(`${(heartgold!.bytes / 1048576).toFixed(1)} MB`);
  await row(page, 'keptHeartGold').scrollIntoViewIfNeeded();
  await row(page, 'keptHeartGold').hover();
  await page.screenshot({ path: `${SHOTS}/options-${info.project.name}.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await row(page, 'keptHeartGold').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/options-narrow.png` });
  await page.setViewportSize({ width: 1280, height: 720 });
  const before = await usage(page);
  await row(page, 'keptHeartGold').locator('.options-value').click();
  await page.screenshot({ path: `${SHOTS}/delete-${info.project.name}.png`, animations: 'disabled' });
  await board(page).locator('[data-tap="settings:answer:yes"]').click();
  await expect(row(page, 'keptHeartGold').locator('.options-value')).toHaveAttribute('aria-disabled', 'true');
  expect([await keptInBrowser(page), await keptInBrowser(page, 'heartgold')]).toEqual([platinum, null]);
  // WebKit answers `estimate()` from a cache.
  if (!inWebKit(page)) expect(before - (await usage(page))).toBeGreaterThan(110);
  await page.screenshot({ path: `${SHOTS}/options-none-${info.project.name}.png` });

  // An update without the copy, as for a player who added HeartGold before it was kept: the game opens, and Options takes the file.
  await outdate(page, [first[1]!.meta]);
  await page.goto('/');
  await title(page);
  expect(await packs(page)).toEqual(['platinum']);
  await options(page);
  await expect(row(page, 'keptHeartGold')).toHaveCount(0);
  const chooser = fileChooser(page);
  await row(page, 'addon').locator('.options-value').click();
  await (await chooser).setFiles(HGSS!);
  await expect(page.locator('#johto-added')).toBeVisible({ timeout: 300_000 });
  expect(await keptInBrowser(page, 'heartgold')).toEqual(heartgold);
  await start(page).click();
  await title(page);
  expect(await packs(page)).toEqual(['platinum', 'hgss', 'johto']);

  // Removing HeartGold takes the copy too: nothing converts at the next start.
  await options(page);
  await row(page, 'addon').locator('.options-value').click();
  await board(page).locator('[data-tap="settings:answer:yes"]').click();
  await expect.poll(async () => (await stored(page).catch(() => [])).length, { timeout: 60_000 }).toBe(1);
  await title(page);
  expect([await keptInBrowser(page), await keptInBrowser(page, 'heartgold')]).toEqual([platinum, null]);
  expect(errors).toEqual([]);
});

test("where both do not fit, HeartGold's gives way to the game and its ROM", async ({ page, baseURL }) => {
  test.skip(inWebKit(page), 'the quota is set through the DevTools protocol');
  test.setTimeout(900_000);
  await skipSetup(page);
  await fastTitle(page);
  await page.goto('/');
  // HeartGold first, before Platinum: there is room, and it is kept.
  await page.locator('#addon-input').setInputFiles(HGSS!);
  await expect(page.locator('#johto-added')).toBeVisible({ timeout: 300_000 });
  expect(await keptInBrowser(page, 'heartgold')).not.toBeNull();
  const used = await usage(page);
  // Room for the game (about 45 MB in Chromium) and its ROM (105 MB), but not beside HeartGold's. `estimate()` still answers
  // 10 GB, so the write that fails is what tells.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(baseURL!).origin, quotaSize: (used + 100) * 1048576 });
  await page.locator('#rom-input').setInputFiles(ROM!);
  await expect(start(page)).not.toHaveAttribute('aria-disabled', { timeout: 300_000 });
  await expect(page.locator('#johto-not-kept')).toHaveText(appStrings().heartGoldCopy.notKept);
  await expect(page.locator('#rom-not-kept')).toBeHidden();
  expect((await keptInBrowser(page))?.sha1).toBe(romSha1());
  expect(await keptInBrowser(page, 'heartgold')).toBeNull();
  await start(page).click();
  await title(page);
  expect(await packs(page)).toEqual(['platinum', 'hgss', 'johto']);
});

test("no room for the import itself: HeartGold's ROM goes and the import runs once more", async ({ page, baseURL }) => {
  test.skip(inWebKit(page), 'the quota is set through the DevTools protocol');
  test.setTimeout(900_000);
  await skipSetup(page);
  await fastTitle(page);
  await page.goto('/');
  await page.locator('#addon-input').setInputFiles(HGSS!);
  await expect(page.locator('#johto-added')).toBeVisible({ timeout: 300_000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(baseURL!).origin, quotaSize: ((await usage(page)) + 10) * 1048576 });
  await page.locator('#rom-input').setInputFiles(ROM!);
  await expect(start(page)).not.toHaveAttribute('aria-disabled', { timeout: 600_000 });
  expect(await keptInBrowser(page, 'heartgold')).toBeNull();
  await start(page).click();
  await title(page);
});
