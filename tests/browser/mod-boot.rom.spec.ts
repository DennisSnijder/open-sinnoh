/**
 * A remembered mod that no longer loads (OPENSINNOH_NDS_ROM; skipped without it): an installed mod made for another mod
 * API version, turned on on this device, would stop the imported game from ever opening. It opens without that mod,
 * forgets it, and the notice says which mod failed and why. The same for Johto when its HeartGold import is of an older
 * OpenSinnoh: what a save holds of it is asked about at CONTINUE, and a save standing in Johto is left alone.
 */
import { expect, test, type Page } from '@playwright/test';
import { ENGINE_VERSION } from '@opensinnoh/game';
import { strToU8 } from 'fflate';
import type { PackData } from '@opensinnoh/core';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { fastTitle, press } from './intro.ts';
import { saveSlot } from './save.ts';
import { seedHgssStandIn, seedRomImport } from './seed.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

test('a remembered mod that does not load: the game opens without the mods and says why', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seedRomImport(page);
  // Installed as an older OpenSinnoh took it (put in the mods database as is), for a mod API this one no longer has.
  const pack: PackData = {
    manifest: { id: 'old-lantern', name: 'Old lantern', version: '1.0.0', engine: '^0.1.0', base: 'platinum', dependencies: { platinum: '^0.1.0' }, loadAfter: ['platinum'] },
    registries: { flags: [{ id: 'old-lantern:FLAG_LIT', initial: false, scope: 'saved' } as never] },
    scripts: { labels: {} },
    patches: [],
    remove: [],
    provenance: 'original',
  };
  await page.evaluate(async ([json, bytes]) => {
    const p = JSON.parse(json) as PackData;
    const source = (await new Function('return import("/__test/pack-source.js")')()) as typeof import('../../packages/app/src/pack-source.ts');
    const installed = await source.installedMods(async () => [], []);
    await installed.installs.put({ pack: p, assets: new Map([['notes.txt', new Uint8Array(bytes)]]) });
    localStorage.setItem('lantern-nds:mods', JSON.stringify(['old-lantern']));
  }, [JSON.stringify(pack), [...strToU8('x')]] as [string, number[]]);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
  await expect(page.locator('.ui-notice')).toContainText(`The game opened without Old lantern: it does not load (old-lantern needs engine ^0.1.0, have ${ENGINE_VERSION}). Turn it on again in Options › DATA once that is fixed.`, { timeout: 30_000 });
  expect(await page.evaluate(() => localStorage.getItem('lantern-nds:mods'))).toBe('[]');
  expect(await page.evaluate(() => window.openSinnohGame!.snapshot().state.packs.map((p) => p.id))).toEqual(['platinum']);
  expect(errors).toEqual([]);
});

/** The save slots, read (`write` null) or written. */
const slots = (page: Page, write: Record<string, string> | null = null): Promise<Record<string, SaveEnvelope>> =>
  page.evaluate(
    (write) =>
      new Promise((resolve, reject) => {
        const db = indexedDB.open('lantern-nds-saves', 1);
        db.onerror = () => reject(db.error);
        db.onsuccess = () => {
          const tx = db.result.transaction('saves', 'readwrite');
          const store = tx.objectStore('saves');
          for (const [slot, json] of Object.entries(write ?? {})) store.put(json, slot);
          const [keys, values] = [store.getAllKeys(), store.getAll()];
          tx.oncomplete = () => (db.result.close(), resolve(Object.fromEntries(keys.result.map((k, i) => [String(k), JSON.parse(values.result[i] as string) as SaveEnvelope]))));
        };
      }),
    write,
  );

test('an outdated HeartGold import: the game opens without Johto; CONTINUE asks before a save loses Johto, and leaves one standing there alone', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seedRomImport(page);
  await seedHgssStandIn(page, 'hgss-1');
  // A save in Sinnoh, then as one that went to Johto: made with the add-on, a flag of each.
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
  await page.evaluate(async () => {
    const game = window.openSinnohGame!;
    const next = game.snapshot().state;
    next.player = { zone: 'platinum:MAP_HEADER_CANALAVE_CITY', x: 44, z: 751, y: 0, facing: 'right' } as never;
    next.objects = [];
    next.follower = null;
    await game.load(JSON.stringify({ format: 'lantern-nds-save', version: 1, savedAt: '2026-01-01T00:00:00.000Z', state: next }), 'arrival');
    for (let i = 0; i < 3000 && !window.openSinnohApp!.game.canSave(); i++) game.advance(1);
  });
  await saveSlot(page);
  const sinnoh = (await slots(page)).main!;
  sinnoh.state.packs.push({ id: 'hgss', version: '1.1.0' }, { id: 'johto', version: '0.8.0', name: 'Johto' });
  Object.assign(sinnoh.state.flags, { 'hgss:FLAG_HIDE_NEW_BARK_RIVAL': true, 'johto:FLAG_ARRIVED': true });
  const there = structuredClone(sinnoh);
  there.state.player.zone = 'hgss:MAP_NEW_BARK' as never;

  const title = async (save: SaveEnvelope) => {
    await slots(page, { main: JSON.stringify(save) });
    await page.evaluate(() => localStorage.setItem('lantern-nds:mods', '["johto"]'));
    await page.goto('/');
    await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 120_000 });
    await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
    await press(page, 'Enter');
    await expect.poll(() => page.evaluate(() => window.openSinnohTitle?.phase)).toBe('menu');
    await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  };
  const shot = (name: string) => page.screenshot({ path: `${process.env.OPENSINNOH_WAY_BACK_SHOTS ?? 'test-artifacts/mod-way-back'}/${name}-${test.info().project.name}.png` });
  await fastTitle(page);

  // Standing in New Bark: refused, in words for a ROM to add, and nothing is written.
  await title(there);
  await expect(page.locator('.tm-status')).toContainText('The game opened without Johto: it needs');
  await shot('johto-title-notice');
  await press(page, 'Enter');
  await expect(page.locator('.tm-status')).toContainText('It still uses HeartGold (where you are): add your HeartGold ROM under Options › DATA to go on.');
  await shot('johto-refused');
  expect(await slots(page)).toEqual({ main: there });

  // Back in Sinnoh: asked, and the copy is there before the game goes on.
  await title(sinnoh);
  await press(page, 'Enter');
  const question = page.locator('.save-retry');
  await expect(question).toContainText('Go on without HeartGold and Johto?');
  await expect(question).toContainText('Your save holds 2 things you did there');
  await expect(question).toContainText('add your HeartGold ROM again under Options › DATA');
  await shot('johto-question');
  expect(await slots(page)).toEqual({ main: sinnoh });
  await question.getByRole('button', { name: 'Yes' }).click();
  await page.waitForFunction(() => !window.openSinnohTitle && window.openSinnohApp?.game.canSave() === true, undefined, { timeout: 60_000 });
  expect((await slots(page))['before-mods']).toEqual(sinnoh);
  expect(errors).toEqual([]);
});
