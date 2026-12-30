/** The fixture pack played on the wall clock, for the specs about leaving the page and what is kept then (save-safety, leave-guard). */
import { expect, type Page } from '@playwright/test';
import { createPokemon, type Id } from '@opensinnoh/core';
import { dexOf, pokeBallOf } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { readPack } from '../../packages/game/test/packs.ts';
import { fastOpening, fastTitle, skipSetup } from './intro.ts';

/** The game on its idle field (wall clock). */
export async function toField(page: Page): Promise<void> {
  await skipSetup(page);
  await fastOpening(page);
  await fastTitle(page);
  await page.goto('/?packs=fixture');
  await pastOpening(page);
}

/** From the dev packs' page as it opens to the idle field. */
export async function pastOpening(page: Page): Promise<void> {
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
}

export const slot = (page: Page, key: 'main' | 'suspend' | 'before-mods' | 'before-mods-2') =>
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

/** Puts the player, with a Pokémon, on the road below the fixture's trainer Rook (tests/integration/fixture-trainers.test.ts), on an idle field. */
export async function toTrainer(page: Page): Promise<void> {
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
export async function startBattle(page: Page): Promise<void> {
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => window.openSinnohApp!.game.scripts.running());
  await page.keyboard.up('ArrowUp');
  await expect(async () => {
    await page.keyboard.press('KeyZ');
    expect(await page.evaluate(() => window.openSinnohApp!.game.inBattle())).toBe(true);
  }).toPass({ intervals: [200], timeout: 20_000 });
}
