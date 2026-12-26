/**
 * A mod's scripts at a catch and at a battle's end (`moments` records), on the fixture (no ROM), desktop and phone: the
 * original Catch Club (tests/fixtures/moment-mod.ts) installed from its .zip and turned on, two of its three catches made,
 * the third one caught in a wild battle: the field is back when its line shows, and the player walks on after it.
 */
import { Buffer } from 'node:buffer';
import { expect, test } from '@playwright/test';
import { createPokemon, type Id } from '@opensinnoh/core';
import { dexOf, pokeBallOf } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { readPack } from '../../packages/game/test/packs.ts';
import { modZip } from '../fixtures/mod.ts';
import { CATCH_CLUB, CLUB, momentModFiles } from '../fixtures/moment-mod.ts';
import { fileChooser } from './engine.ts';
import { fastOpening } from './intro.ts';
import { openOptionsData, saveGame, sheetIn } from './save.ts';

const SHOTS = 'test-artifacts/mod-moments';

test("a mod's script runs after a catch, back on the field", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const data = page.locator('[data-screen="options"]');
  const idle = () => page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.sceneLoading());
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await page.keyboard.press('z');
  await idle();
  await saveGame(page);
  await openOptionsData(page);
  const [chooser] = await Promise.all([fileChooser(page), data.locator('[data-setting="installMod"] .options-value').click()]);
  await chooser.setFiles({ name: `${CLUB}.zip`, mimeType: 'application/zip', buffer: Buffer.from(modZip(momentModFiles(CATCH_CLUB))) });
  await expect(data.locator('.options-desc.is-status')).toContainText('Installed catch club 1.0.0.');
  await data.locator(`[data-setting="mod/${CLUB}"] .options-value`).click();
  await sheetIn(page);
  await data.locator('.options-sheet [data-tap="settings:choose:0"]').click();
  await page.locator('[data-tap="settings:answer:yes"]').click();
  await expect(page.locator('.ui-notice.is-info')).toContainText('Enabled catch club.', { timeout: 60_000 });
  await idle();

  const reg = loadGamePacks([readPack('fixture')]).registries;
  const mon = createPokemon(dexOf(reg), { species: 'fixture:SPECIES_SKYLET' as Id, level: 5, pid: 0x1234_5679, ivs: 20, otId: 0x0001_0002, otName: 'Ari', otGender: 'male', ball: pokeBallOf(reg) });
  await page.evaluate(async ({ mon, club }) => {
    const { game } = window.openSinnohApp!;
    const env = game.save();
    env.state.party = [mon];
    env.state.bag.balls!.push({ item: 'fixture:ITEM_CAPTURE_ORB' as Id, count: 99 });
    env.state.vars[`${club}:VAR_CAUGHT` as Id] = 2;
    // A state whose next battle's first orb catches (at full HP most take many throws).
    env.state.rng = { seed: 8 };
    game.load(env);
    await game.loadBattleEngine();
  }, { mon, club: CLUB });
  await idle();
  const { money, x } = await page.evaluate(() => ({ money: window.openSinnohApp!.game.state.money, x: window.openSinnohApp!.game.state.player.x }));
  await page.evaluate(() => window.openSinnohApp!.game.world.startBattle({ kind: 'wild', trainers: [], wild: [{ species: 'fixture:SPECIES_BURROWBIT' as Id, level: 3 }] }));
  await page.waitForFunction(() => window.openSinnohApp!.game.battle?.view().prompt?.kind === 'command', undefined, { timeout: 60_000 });
  await page.screenshot({ path: `${SHOTS}/battle-${test.info().project.name}.png` });
  // An orb a turn, everything else read on or declined, until the club speaks.
  await expect(async () => {
    const { said, read } = await page.evaluate(() => {
      const { game } = window.openSinnohApp!;
      const kind = game.battle?.view().prompt?.kind;
      if (kind === 'command' || kind === 'fight') game.battleChoose({ kind: 'item', item: 'fixture:ITEM_CAPTURE_ORB' as Id });
      else if (kind === 'nickname') game.battleChoose({ kind: 'nickname', give: false });
      return { said: !game.inBattle() && game.scripts.view().message?.waitingForInput === true, read: !!game.battle?.waitsForButton() || game.app() !== null };
    });
    if (read) await page.keyboard.press('z');
    expect(said).toBe(true);
  }).toPass({ intervals: [250], timeout: 90_000 });
  expect(await page.evaluate(() => [window.openSinnohApp!.game.scripts.view().message!.text, window.openSinnohApp!.game.app()])).toEqual(['The Catch Club:\nthat makes three!', null]);
  await page.screenshot({ path: `${SHOTS}/third-${test.info().project.name}.png` });
  await page.keyboard.press('z');
  await idle();
  const after = await page.evaluate((club) => {
    const { vars, money, party, player } = window.openSinnohApp!.game.state;
    return { money, party: party.length, x: player.x, vars: ['VAR_CAUGHT', 'VAR_SPECIES', 'VAR_WHERE', 'VAR_RESULT'].map((v) => vars[`${club}:${v}` as Id] ?? 0) };
  }, CLUB);
  // A catch is no win: no prize.
  expect(after).toEqual({ money, party: 2, x, vars: [3, 5, 0, 4] });
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction((x) => window.openSinnohApp!.game.state.player.x > x, x);
  await page.keyboard.up('ArrowRight');
  expect(errors).toEqual([]);
});
