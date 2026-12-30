/**
 * HeartGold's menus (OPENSINNOH_HGSS_ROM; skipped without it; docs/research/heartgold-1.md H4), on desktop and phone,
 * in both drawings (Original, Modern), with the HeartGold preview on (seedHgssImport): a save made on the bridge with a
 * party, items, two badges and every start menu entry unlocked, CONTINUEd from the title in normal play (replays keep
 * the original drawing); the start menu, then each of its screens (the Pokédex in Johto order, the party, a summary,
 * the bag with HeartGold's pockets, the POKéGEAR placeholder, the trainer card with sixteen badges, the options), each
 * drawn with no page error, its sound HeartGold's own. Screenshots go to test-artifacts/heartgold-menus (gitignored).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { giveItem, markCaught, setupPokemon, type GameState } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { loadGamePacks } from '@opensinnoh/game';
import { strings } from '../../packages/app/src/strings/all.ts';
import { HEARTGOLD_ROM, hgssSlice } from '../hgss-rom.ts';
import { seedHgssImport } from './seed.ts';
import { settle } from './settle.ts';

const ROM = HEARTGOLD_ROM;
const SHOTS = 'test-artifacts/heartgold-menus';
const SLOT = 'main:heartgold';
const hg = (s: string) => `heartgold:${s}` as Id;
const S = strings('en');

test.skip(!ROM, 'OPENSINNOH_HGSS_ROM is not set, or not the US HeartGold');

/** The state the menus show: two Pokémon (one holding a Potion), items in four pockets, three caught, two badges, every entry. */
function menuState(state: GameState): GameState {
  const reg = loadGamePacks([hgssSlice().pack]).registries;
  const s = structuredClone(state);
  s.party = [setupPokemon(s, reg, 0, hg('SPECIES_CYNDAQUIL'), 12), setupPokemon(s, reg, 1, hg('SPECIES_PIDGEY'), 5)];
  s.party[1]!.heldItem = hg('ITEM_POTION');
  for (const [k, species] of ['CYNDAQUIL', 'PIDGEY', 'HOOTHOOT'].entries()) markCaught(s, reg, setupPokemon(s, reg, k, hg(`SPECIES_${species}`), 5));
  s.pokedex.obtained = true;
  for (const f of ['FLAG_GOT_BAG', 'FLAG_GOT_TRAINER_CARD', 'FLAG_GOT_SAVE_BUTTON', 'FLAG_GOT_OPTIONS_BUTTON', 'FLAG_GOT_POKEGEAR']) s.flags[hg(f)] = true;
  s.badges = [hg('BADGE_ZEPHYR'), hg('BADGE_BOULDER')];
  for (const item of ['ITEM_POTION', 'ITEM_ANTIDOTE', 'ITEM_POKE_BALL', 'ITEM_ORAN_BERRY', 'ITEM_REPEL']) giveItem(s, reg, hg(item), 3);
  return s;
}

/** A save on the bridge (`?replay`) with `menuState`, into HeartGold's slot; then the title in normal play and CONTINUE. */
async function continueWithMenus(page: Page, touch: boolean, style: 'original' | 'modern'): Promise<void> {
  await seedHgssImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 120_000 });
  const envelope = await page.evaluate(() => {
    const g = window.openSinnohGame!;
    for (let i = 0; i < 600 && !window.openSinnohApp!.game.canSave(); i++) g.advance(1);
    return JSON.parse(g.save()) as { state: GameState };
  });
  envelope.state = menuState(envelope.state);
  await page.evaluate(
    ([json, slot, style]) =>
      new Promise<void>((resolve, reject) => {
        localStorage.setItem('lantern-nds:menu-style', style);
        const open = indexedDB.open('lantern-nds-saves', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('saves');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(json, slot);
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    [JSON.stringify(envelope), SLOT, style] as const,
  );
  await page.goto('/');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title' && !window.openSinnohTitle.inputBlocked, undefined, { timeout: 120_000 });
  if (touch) await page.locator('#title').tap();
  else await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.openSinnohTitle?.focused === 'continue', undefined, { timeout: 60_000 });
  if (touch) await page.locator('.tm-continue').tap();
  else await page.keyboard.press('Enter');
  await expect(page.locator('#title')).toHaveCount(0, { timeout: 30_000 });
  await page.waitForFunction(() => (window.openSinnohApp?.ticks ?? 0) > 30 && !window.openSinnohApp!.sceneLoading(), undefined, { timeout: 120_000 });
}

for (const style of ['original', 'modern'] as const) {
  test(`HeartGold: each menu opens and closes in the ${style} drawing`, async ({ page }, info) => {
    test.setTimeout(420_000);
    const touch = info.project.name === 'phone';
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    const tap = (target: Locator) => (touch ? target.tap() : target.click());
    const shot = async (name: string) => {
      await settle(page);
      await page.screenshot({ path: `${SHOTS}/${info.project.name}-${style}-${name}.png` });
    };
    const closeAll = () =>
      expect(async () => {
        await page.keyboard.press('Escape');
        await expect(page.locator('[data-screen]')).toHaveCount(0, { timeout: 500 });
      }).toPass();
    const startMenu = async () => {
      await tap(page.getByRole('button', { name: S.aria.hud.menu, exact: true }));
      await expect(page.locator('[data-screen="start-menu"]')).toBeVisible();
    };
    const entry = async (id: string, screen: string) => {
      await startMenu();
      await tap(page.locator(`[data-screen="start-menu"] [data-entry="${id}"]`));
      const root = page.locator(`[data-screen="${screen}"]`);
      await expect(root).toBeVisible();
      return root;
    };

    await continueWithMenus(page, touch, style);
    const played: string[] = [];
    await page.exposeFunction('heartgoldMenusSound', (seq: string) => void played.push(seq));
    await page.evaluate(() => {
      const sound = window.openSinnohApp!.game.sound;
      const playSe = sound.playSe.bind(sound);
      sound.playSe = (seq) => ((window as unknown as { heartgoldMenusSound(s: string): void }).heartgoldMenusSound(seq), playSe(seq));
    });

    await startMenu();
    await expect(page.locator('[data-screen="start-menu"] [data-entry]')).toHaveCount(8);
    expect(await page.locator('[data-screen="start-menu"] [data-entry]').evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset.entry))).toEqual(['pokedex', 'pokemon', 'bag', 'pokegear', 'trainer', 'save', 'options', 'exit']);
    await shot('start-menu');
    await closeAll();

    // The Pokédex in Johto order: Cyndaquil is No. 004.
    const dex = await entry('pokedex', 'pokedex');
    await expect(dex).toContainText('CYNDAQUIL');
    await expect(dex).toContainText('004');
    await shot('pokedex');
    await closeAll();

    // The party, then a summary from it.
    const party = await entry('pokemon', 'party');
    await expect(party).toContainText('PIDGEY');
    await shot('party');
    if (style === 'modern') {
      await tap(party.locator('.mm-slot').first());
      await tap(party.locator('.mm-prompt .os-item').first());
    } else {
      await tap(party.locator('[data-tap="slot:0"]'));
      await tap(page.locator('[data-screen="party"] [data-tap="menu:0"]'));
    }
    await expect(page.locator('[data-screen="summary"]')).toBeVisible();
    await expect(page.locator('[data-screen="summary"]')).toContainText('CYNDAQUIL');
    await shot('summary');
    await closeAll();

    // The bag with HeartGold's pockets (MEDICINE has the Potion and the Antidote).
    const bag = await entry('bag', 'bag');
    if (style === 'modern') {
      await expect(bag.locator('.os-rail [role="tab"]')).toHaveCount(8);
      await tap(bag.locator('.os-rail [role="tab"]').nth(1));
      await expect(bag.locator('.mm-bagrow')).toHaveCount(2);
    } else {
      await tap(bag.locator('[data-tap="pocket:1"]'));
      await expect(bag).toContainText('Antidote');
    }
    await expect(bag).toContainText('Potion');
    await shot('bag');
    await closeAll();

    // POKéGEAR: its placeholder until H5.
    const gear = await entry('pokegear', 'pokegear');
    await expect(gear).toContainText(S.modern.pokegearSoon);
    await shot('pokegear');
    await closeAll();

    // The trainer card: sixteen badges' case, two of them got.
    const card = await entry('trainer', 'trainer-card');
    await expect(card).toBeVisible();
    await expect(page.locator('[data-screen="trainer-card"] .badge-case')).toHaveAttribute('aria-label', '2 / 16');
    await shot('trainer-card');
    await closeAll();

    await entry('options', 'options');
    await shot('options');
    await closeAll();

    // Every sound the menus played is HeartGold's own (none missing).
    expect(played.length).toBeGreaterThan(5);
    expect(played.every((s) => s.startsWith('heartgold:SEQ_'))).toBe(true);
    expect(await page.evaluate(() => window.openSinnohApp!.game.log.counts.get('audio:sequence-missing') ?? 0)).toBe(0);
    expect(errors).toEqual([]);
  });
}
