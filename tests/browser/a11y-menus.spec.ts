/**
 * The in-game menus for a screen reader (WCAG 2.2 A and AA, axe-core), Original and Modern, on the fixture pack: every
 * screen a player opens from the field is clean, named in words, and the Original says a condition the picture shows. The setup, OPTIONS
 * and OpenSinnoh's own screens: a11y.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import type { BagSlot, Id } from '@opensinnoh/core';
import { setupPokemon, type GameState } from '@opensinnoh/contracts';
import { readPack } from '../../packages/game/test/packs.ts';
import { loadGamePacks } from '@opensinnoh/game';
import { axe } from './axe.ts';
import { fastOpening, skipSetup } from './intro.ts';
import { settle } from './settle.ts';

const registries = loadGamePacks([readPack('fixture')]).registries;
const message = (page: Page) => page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 60_000 });

/** The field after the opening, with a party (the first poisoned) and something in the bag. */
async function field(page: Page, style: 'original' | 'modern'): Promise<void> {
  await skipSetup(page);
  await fastOpening(page);
  await page.addInitScript((s) => localStorage.setItem('lantern-nds:menu-style', s), style);
  await page.goto('/?packs=fixture');
  await message(page);
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
  const state = await page.evaluate(() => window.openSinnohApp!.game.state);
  const party = (['SPECIES_EMBERKIT', 'SPECIES_SKYLET'] as const).map((sp, i) => setupPokemon(state as GameState, registries, i, `fixture:${sp}` as Id, 7));
  party[0]!.status = 'poison';
  party[0]!.heldItem = 'fixture:ITEM_TONIC' as Id;
  const bag: Record<string, BagSlot[]> = { items: [{ item: 'fixture:ITEM_LAMP_OIL' as Id, count: 3 }] };
  await page.evaluate(({ party, bag }) => {
    const s = window.openSinnohApp!.game.state;
    s.party.splice(0, s.party.length, ...party);
    Object.assign(s.bag, bag);
    s.pokedex.obtained = true;
  }, { party, bag });
}

const screen = (page: Page, app: string) => page.locator(`[data-screen="${app}"]`);

for (const style of ['original', 'modern'] as const)
  test(`the ${style} menus are clean and named in words`, async ({ page }) => {
    test.setTimeout(180_000);
    await field(page, style);
    const clean = async (app: string, what = app) => {
      await expect(screen(page, app)).toBeVisible();
      await settle(page);
      // The Original draws the DS's own screens at the DS's places, small tabs and arrows with them: keys, a pad and the
      // touch controls do the same, and Modern has full-size targets.
      const violations = (await axe(page, `[data-screen="${app}"]`)).violations.filter((v) => style === 'modern' || v.id !== 'target-size');
      expect.soft(violations.map((v) => `${what}: ${v.id} (${v.impact}) ${v.help}\n  ${v.nodes.slice(0, 6).join('\n  ')}`)).toEqual([]);
      // A dialog says what it is, never the app's id.
      const name = await screen(page, app).getAttribute('aria-label');
      expect.soft(name?.trim(), what).toBeTruthy();
      expect.soft(name, what).not.toBe(app);
    };
    /** Opens a start menu entry and comes back to the menu after `look`. */
    const from = async (entry: string, look: () => Promise<void>) => {
      await screen(page, 'start-menu').locator(`[data-entry="${entry}"]`).click();
      await look();
      await expect(async () => {
        if (!(await screen(page, 'start-menu').count())) await page.keyboard.press('KeyX');
        await expect(screen(page, 'start-menu')).toBeVisible({ timeout: 700 });
      }).toPass();
    };
    await page.keyboard.press('KeyC');
    await clean('start-menu');
    await from('pokemon', async () => {
      await clean('party');
      // Modern names the condition's picture, which this pack has none of (with the game's: modern-menus.rom.spec.ts).
      if (style === 'original') await expect(screen(page, 'party').getByRole('button', { name: /Poisoned/ })).toHaveCount(1);
      // What a Pokémon holds is a picture too.
      await expect(screen(page, 'party').getByRole('button', { name: new RegExp(registries.items.get('fixture:ITEM_TONIC' as Id)!.name) })).toHaveCount(1);
      await page.keyboard.press('KeyZ');
      await expect(screen(page, 'party').locator('[data-tap^="menu:"]').first()).toBeVisible();
      await clean('party', 'party actions');
      await screen(page, 'party').locator('[data-tap^="menu:"]').first().click();
      await clean('summary');
      if (style === 'original') await expect(screen(page, 'summary').getByText(/Poisoned/).first()).toBeAttached();
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press('ArrowRight');
        await clean('summary', `summary page ${i + 2}`);
      }
    });
    await from('bag', async () => {
      await clean('bag');
      await page.keyboard.press('KeyZ');
      await expect(screen(page, 'bag').locator('[data-tap^="menu:"]').first()).toBeVisible();
      await clean('bag', 'bag actions');
    });
    await from('trainer', () => clean('trainer-card'));
    await from('pokedex', () => clean('pokedex'));
    await from('save', () => clean('save'));
  });
