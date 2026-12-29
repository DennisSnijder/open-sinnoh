/** The fixture pack in the place of a player's imported game (no ROM needed), for specs about imports. */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { skipSetup } from './intro.ts';

type Store = typeof import('../../packages/app/src/store.ts');
const ROOT = join(import.meta.dirname, '../../packs/fixture');
const ASSETS = (readdirSync(ROOT, { recursive: true, withFileTypes: true }) as { isFile(): boolean; parentPath: string; name: string }[])
  .filter((e) => e.isFile() && e.parentPath !== ROOT)
  .map((e) => join(e.parentPath, e.name).slice(ROOT.length + 1));
export const FIXTURE_SHA1 = '0123456789abcdef0123456789abcdef01234567';

/** Stores the fixture as this device's import, made by importer `version`, and a save. */
export async function storeFixture(page: Page, version: string, sha1 = FIXTURE_SHA1): Promise<void> {
  await skipSetup(page);
  await page.goto('/__opensinnoh/packs.json');
  await page.evaluate(
    async ({ sha1, version, assets }) => {
      const store = (await new Function('u', 'return import(u)')('/__test/store.js')) as Store;
      const { packs } = (await (await fetch('/__opensinnoh/packs.json?packs=fixture')).json()) as { packs: object[] };
      const files: [string, Uint8Array][] = [['@pack-data.json', new TextEncoder().encode(JSON.stringify(packs[0]))], ['test/gone.bin', new Uint8Array(9)]];
      for (const path of assets) files.push([path, new Uint8Array(await (await fetch(`/__opensinnoh/assets/fixture/${path}`)).arrayBuffer())]);
      const key = store.importKey(sha1, version);
      const db = await store.openDb();
      const size = await store.putFiles(db, key, files);
      await store.putMeta(db, { key, romSha1: sha1, romName: 'Pokémon Platinum', importerVersion: version, ...size, importedAt: 'then' });
      db.close();
      // A stamp of the build under this key: the upgraded import is checked in full all the same.
      localStorage.setItem('opensinnoh:import-checked', `${key} anything`);
    },
    { sha1, version, assets: ASSETS },
  );
}
