/**
 * Fast taps on the battle command card (touch.ts synthesizes a click when it cancels a double-tap's
 * touchend). A first battle enables Fight only; Bag, Run and Pokémon stay disabled. Their labels are
 * nested canvas/span, so a click on the child used to bubble to the disabled button and send Party
 * (OPEN-SINNOH-P). Disabled commands must ignore those taps; Fight must still answer.
 */
import { expect, test, type Page } from '@playwright/test';
import type { Id } from '@opensinnoh/core';
import { setupPokemon, type GameState } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { readPack } from '../../packages/game/test/packs.ts';
import { fastOpening, skipSetup } from './intro.ts';
import { rapidTaps } from './touch-guards.ts';

const registries = loadGamePacks([readPack('fixture')]).registries;

async function firstBattle(page: Page): Promise<void> {
  await skipSetup(page);
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
  const state = await page.evaluate(() => window.openSinnohApp!.game.state);
  const mon = setupPokemon(state as GameState, registries, 0, 'fixture:SPECIES_DRIPLING' as Id, 5);
  await page.evaluate(async (mon) => {
    const { game } = window.openSinnohApp!;
    game.state.party.splice(0, game.state.party.length, mon);
    await game.loadBattleEngine();
    game.world.startBattle({ kind: 'first', trainers: ['fixture:TRAINER_RIVAL_FIRST'], wild: [] });
  }, mon);
  await page.waitForFunction(() => window.openSinnohApp!.game.battle?.view().prompt?.kind === 'command', undefined, { timeout: 60_000 });
  await expect(page.locator('.battle-card')).toBeVisible();
}

test.describe('battle card touch', () => {
  test.beforeEach(({ page: _ }, info) => test.skip(info.project.name !== 'phone', 'phone-only (touch)'));

  test('fast taps on a disabled command do nothing; Fight still answers', async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await firstBattle(page);

    const prompt = await page.evaluate(() => window.openSinnohApp!.game.battle!.view().prompt);
    expect(prompt).toMatchObject({ kind: 'command', enabled: [true, false, false, false] });
    await expect(page.locator('.bc-fight')).toBeEnabled();
    await expect(page.locator('.bc-bag')).toBeDisabled();
    await expect(page.locator('.bc-run')).toBeDisabled();
    await expect(page.locator('.bc-pokemon')).toBeDisabled();

    // The tap lands on the nested label, not the button: that is the click touch.ts synthesizes.
    const hit = await page.locator('.bc-pokemon').evaluate((b) => {
      const r = b.getBoundingClientRect();
      const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { tag: e?.tagName ?? null, onButton: e === b, inButton: !!e && b.contains(e) };
    });
    expect(hit.inButton, JSON.stringify(hit)).toBe(true);
    expect(hit.onButton, JSON.stringify(hit)).toBe(false);

    await rapidTaps(page, page.locator('.bc-pokemon'), 4);
    await rapidTaps(page, page.locator('.bc-bag'), 3);
    await rapidTaps(page, page.locator('.bc-run'), 3);
    // A click on the nested label, as the synthesized tap does, must not answer either.
    await page.locator('.bc-pokemon canvas').evaluate((el) => (el as HTMLElement).click());
    expect(errors).toEqual([]);
    await expect(page.locator('.crash-report')).toHaveCount(0);
    expect(await page.evaluate(() => window.openSinnohApp!.game.battle?.view().prompt?.kind)).toBe('command');
    await expect(page.locator('.battle-card')).toHaveAttribute('data-kind', 'command');

    await rapidTaps(page, page.locator('.bc-fight'), 2);
    await page.waitForFunction(() => window.openSinnohApp!.game.battle?.view().prompt?.kind === 'fight');
    await expect(page.locator('.battle-card')).toHaveAttribute('data-kind', 'fight');
    expect(errors).toEqual([]);
  });
});
