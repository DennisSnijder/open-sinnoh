/**
 * An import is checked record by record once by a build (packages/app/src/checked-import.ts). The fixture pack stands in
 * for the imported game (no ROM needed): the first start checks and stamps it, the next ones do not look again, another
 * build does, and a start that fails on what was not looked at has the one after it say what is wrong. Our own words come
 * from the build all the same (packages/game/src/own-records.ts).
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { IMPORTER_VERSION } from '../../packages/app/src/importer.ts';
import { skipSetup } from './intro.ts';

type Store = typeof import('../../packages/app/src/store.ts');
const ROOT = join(import.meta.dirname, '../../packs/fixture');
const ASSETS = (readdirSync(ROOT, { recursive: true, withFileTypes: true }) as { isFile(): boolean; parentPath: string; name: string }[])
  .filter((e) => e.isFile() && e.parentPath !== ROOT)
  .map((e) => join(e.parentPath, e.name).slice(ROOT.length + 1));
const SHA1 = '0123456789abcdef0123456789abcdef01234567';
const KEY = 'opensinnoh:import-checked';

/** Stores the fixture as this device's import, with `field` of its first `registry` record (`id`: that one) set to `value` (null: taken away); `as`: under this pack id. */
async function seed(page: Page, edit?: { registry: string; id?: string; field: string; value: string | null }, as = 'fixture'): Promise<void> {
  await page.goto('/__opensinnoh/packs.json');
  await page.evaluate(
    async ({ sha1, version, assets, edit, as }) => {
      const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
      const { packs } = (await (await fetch('/__opensinnoh/packs.json?packs=fixture')).json()) as { packs: { registries: Record<string, Record<string, unknown>[]> }[] };
      if (edit) {
        const records = packs[0]!.registries[edit.registry]!;
        const record = edit.id ? records.find((r) => r.id === edit.id)! : records[0]!;
        if (edit.value === null) delete record[edit.field];
        else record[edit.field] = edit.value;
      }
      const files: [string, Uint8Array][] = [['@pack-data.json', new TextEncoder().encode(JSON.stringify(packs[0]).replaceAll('"fixture:', `"${as}:`).replace('"id":"fixture"', `"id":"${as}"`))]];
      for (const path of assets) files.push([path, new Uint8Array(await (await fetch(`/__opensinnoh/assets/fixture/${path}`)).arrayBuffer())]);
      const key = store.importKey(sha1, version);
      const db = await store.openDb();
      await store.deleteImport(db, key);
      await store.putFiles(db, key, files);
      await store.putMeta(db, { key, romSha1: sha1, romName: 'Pokémon Platinum', importerVersion: version, files: files.length, bytes: files.reduce((n, [, b]) => n + b.length, 0), importedAt: new Date().toISOString() });
      db.close();
    },
    { sha1: SHA1, version: IMPORTER_VERSION, assets: ASSETS, edit, as },
  );
}

const stamp = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const opens = async (page: Page) => {
  await page.goto('/');
  await page.waitForFunction(() => window.openSinnohApp);
};
const fails = async (page: Page, message: string) => {
  await page.goto('/');
  await expect(page.locator('#picker-error')).toContainText(message);
};

test('an import is checked record by record once by each build', async ({ page }) => {
  await skipSetup(page);
  await seed(page);
  await opens(page);
  const checked = await stamp(page);
  expect(checked).toMatch(new RegExp(`^${SHA1}:${IMPORTER_VERSION} game-view-[\\w-]{8}\\.js$`));
  // Not looked at again: a field the check refuses, and nothing reads, goes unseen.
  await seed(page, { registry: 'zones', field: 'colour', value: 'red' });
  await opens(page);
  expect(await stamp(page)).toBe(checked);
  // An update checks everything.
  await page.evaluate(([k, v]) => localStorage.setItem(k!, v!), [KEY, checked!.replace(/-[\w-]{8}\.js$/, '-00000000.js')]);
  await fails(page, 'colour: unknown field');
  expect(await stamp(page)).toBeNull();
});

test('a start that fails on an import it did not check says what is wrong at the next one', async ({ page }) => {
  await skipSetup(page);
  await seed(page);
  await opens(page);
  expect(await stamp(page)).not.toBeNull();
  await seed(page, { registry: 'newGame', field: 'messageFont', value: null });
  await fails(page, 'is not a font record');
  expect(await stamp(page)).toBeNull();
  await fails(page, 'messageFont: missing');
});

test("our own words are this build's, whatever the import has, checked before or not", async ({ page }) => {
  await skipSetup(page);
  await seed(page, { registry: 'texts', id: 'fixture:Lantern_Options_AutoRun', field: 'text', value: 'Old words' }, 'platinum');
  const words = () => page.evaluate(() => [...window.openSinnohApp!.game.registries.texts.values()].find((t) => t.id === 'platinum:Lantern_Options_AutoRun')?.text);
  await opens(page);
  expect(await words()).toBe('AUTO-RUN');
  const checked = await stamp(page);
  expect(checked).not.toBeNull();
  await opens(page);
  expect(await words()).toBe('AUTO-RUN');
  expect(await stamp(page)).toBe(checked);
});
