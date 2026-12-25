/**
 * A remembered mod that no longer loads (OPENSINNOH_NDS_ROM; skipped without it): an installed mod made for another mod
 * API version, turned on on this device, would stop the imported game from ever opening. It opens without that mod,
 * forgets it, and the notice says which mod failed and why.
 */
import { expect, test } from '@playwright/test';
import { strToU8 } from 'fflate';
import type { PackData } from '@opensinnoh/core';
import { seedRomImport } from './seed.ts';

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
  await expect(page.locator('.ui-notice')).toContainText('The game opened without Old lantern: it does not load (old-lantern needs engine ^0.1.0, have 1.0.0). Turn it on again in Options › DATA once that is fixed.', { timeout: 30_000 });
  expect(await page.evaluate(() => localStorage.getItem('lantern-nds:mods'))).toBe('[]');
  expect(await page.evaluate(() => window.openSinnohGame!.snapshot().state.packs.map((p) => p.id))).toEqual(['platinum']);
  expect(errors).toEqual([]);
});
