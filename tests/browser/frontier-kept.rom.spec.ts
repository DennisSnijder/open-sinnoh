/**
 * A Battle Frontier challenge in a page that goes away (docs/decisions.md): a Battle Factory challenge in normal play,
 * reloaded in its first battle, in the room between battles and once a battle is lost; CONTINUE goes on in it each time.
 * Screenshots go to test-artifacts/frontier-kept (gitignored: ROM content, never commit).
 */
import { expect, test, type Page } from '@playwright/test';
import { loadGamePacks } from '@opensinnoh/game';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { pageDriver, waitForScene } from '../../packages/cli/src/browser.ts';
import { romSlice } from '../rom.ts';
import { runReplay } from './replay.ts';
import { fastForward, fastTitle, setFastSpeed } from './intro.ts';
import { saveSlot } from './save.ts';
import { seedRomImport } from './seed.ts';

const SHOTS = 'test-artifacts/frontier-kept';
test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

const LOBBY = `party 0 platinum:SPECIES_GARCHOMP 60 platinum:MOVE_EARTHQUAKE
warp platinum:MAP_HEADER_BATTLE_FACTORY 21 7 up
until idle`;

/** Normal play from the title: CONTINUE. */
const continueGame = async (page: Page) => {
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title' && !window.openSinnohTitle.inputBlocked, undefined, { timeout: 60_000 });
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await page.locator('#title').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
  await page.locator('[data-option="continue"]').click();
  await page.waitForFunction(() => !window.openSinnohTitle && !!window.openSinnohApp?.game, undefined, { timeout: 60_000 });
};

type Asks = 'menu' | 'yesNo' | 'app' | 'battle';
/** Reads every message on until the game asks for this. */
const readTo = async (page: Page, what: Asks) => {
  await expect
    .poll(
      async () => {
        const now = await page.evaluate(() => {
          const { game } = window.openSinnohApp!;
          const v = game.scripts.view();
          return { menu: !!v.menu, yesNo: !!v.yesNo, app: game.app() !== null, battle: game.battle?.prompting() === true, waits: v.message?.waitingForInput || v.waitsForAB || v.frontier?.waitsForAB };
        });
        if (!now[what] && !now.menu && !now.yesNo && now.waits) await page.keyboard.press('KeyJ', { delay: 40 });
        return now[what];
      },
      { timeout: 120_000, intervals: [60] },
    )
    .toBe(true);
  // A prompt takes its first press once it stands.
  await page.waitForTimeout(500);
};
const press = async (page: Page, key: string) => {
  await page.keyboard.press(key, { delay: 60 });
  await page.waitForTimeout(250);
};
/** Answers the battle's prompt, if one is up: the first move, and after a faint the first Pokémon that can go in. */
const fight = (page: Page) =>
  page.evaluate(() => {
    const { game } = window.openSinnohApp!;
    const prompt = game.battle?.prompting() ? game.battle.view().prompt : null;
    if (prompt?.kind === 'command') game.battleChoose({ kind: 'move', slot: 0 });
    else if (prompt?.kind === 'party')
      for (let slot = 0; slot < 6; slot++) {
        try {
          game.battleChoose({ kind: 'switch', slot });
          break;
        } catch {
          // Fainted: the next.
        }
      }
    return game.inBattle() ? 'on' : 'over';
  });
const foe = (page: Page) => page.evaluate(() => window.openSinnohApp!.game.battle!.view().battlers.map((b) => [b.side, b.species, b.maxHp]));
const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string | undefined>((resolve, reject) => {
        const open = indexedDB.open('lantern-nds-saves');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction('saves').objectStore('saves').get('suspend');
          get.onsuccess = () => resolve(get.result as string | undefined);
          get.onerror = () => reject(get.error);
        };
      }),
  );
const shot = async (page: Page, name: string) => {
  await waitForScene(page);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` });
};

test('a Battle Factory challenge goes on after the page went away', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await seedRomImport(page);
  await fastTitle(page);
  await setFastSpeed(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  const { registries } = loadGamePacks([romSlice().pack]);
  const lobby = await runReplay(pageDriver(page, SHOTS, 'lobby'), LOBBY, { registries, seed: 1, name: 'lobby', repeat: false });
  expect(lobby.error).toBeUndefined();
  await page.evaluate(() => {
    for (let i = 0; i < 300 && !window.openSinnohApp!.game.canSave(); i++) window.openSinnohGame!.advance(1);
  });
  await saveSlot(page);
  const party = await page.evaluate(() => JSON.stringify(window.openSinnohApp!.game.state.party));

  // SINGLE, LEVEL 50, the save (YES twice), and three rentals.
  await page.goto('/');
  await continueGame(page);
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave());
  await fastForward(page, async () => {
    await press(page, 'KeyJ');
    await readTo(page, 'menu');
    await press(page, 'KeyJ');
    await readTo(page, 'menu');
    await press(page, 'KeyJ');
    await readTo(page, 'yesNo');
    await press(page, 'KeyJ');
    await readTo(page, 'yesNo');
    await press(page, 'KeyJ');
    await readTo(page, 'app');
  });
  for (const tap of ['ball:3', 'entry:1', 'ball:4', 'entry:1', 'ball:5', 'entry:1', 'entry:0']) await page.locator(`.frontier-app [data-tap="${tap}"]`).click();
  await fastForward(page, () => readTo(page, 'battle'));
  const first = await foe(page);
  await shot(page, '1-battle');

  // In the battle: the same battle from its start.
  await page.reload();
  await continueGame(page);
  await readTo(page, 'battle');
  expect(await foe(page)).toEqual(first);
  await shot(page, '2-battle-again');
  await fastForward(page, async () => {
    await expect.poll(() => fight(page), { timeout: 120_000, intervals: [60] }).toBe('over');
    await readTo(page, 'menu');
  });
  await shot(page, '3-room');
  // Written as it goes, for a page the phone ends without a word.
  await expect.poll(async () => (JSON.parse((await stored(page))!) as SaveEnvelope).state.frontier?.run?.scene?.said).toBeTruthy();

  // Between battles: the same room with the same question.
  const words = () => page.evaluate(() => window.openSinnohApp!.game.scripts.view().message?.text);
  const asked = await words();
  await page.reload();
  await continueGame(page);
  await readTo(page, 'menu');
  expect(await words()).toBe(asked);
  await shot(page, '4-room-again');

  // CONTINUE, no trade; the second battle is given up, and the page goes as soon as that is said.
  await press(page, 'KeyJ');
  await fastForward(page, async () => {
    await readTo(page, 'yesNo');
    await press(page, 'KeyK');
    await readTo(page, 'battle');
  });
  await page.evaluate(() => window.openSinnohApp!.game.battleChoose({ kind: 'run' }));
  await page.waitForFunction(() => window.openSinnohApp!.game.battle?.view().prompt?.kind === 'forfeit');
  await page.evaluate(() => window.openSinnohApp!.game.battleChoose({ kind: 'answer', yes: true }));
  await page.waitForFunction(() => window.openSinnohApp!.game.battle?.ending());
  await page.reload();
  await continueGame(page);
  await fastForward(page, async () => {
    await readTo(page, 'yesNo');
    await press(page, 'KeyK');
    await expect
      .poll(
        async () => {
          const done = await page.evaluate(() => window.openSinnohApp!.game.canSave());
          if (!done) await page.keyboard.press('KeyJ', { delay: 40 });
          return done;
        },
        { timeout: 120_000, intervals: [100] },
      )
      .toBe(true);
  });
  const after = await page.evaluate(() => ({ party: JSON.stringify(window.openSinnohApp!.game.state.party), frontier: window.openSinnohApp!.game.state.frontier }));
  expect(after.party).toBe(party);
  expect(after.frontier!.factory!.streaks[0]).toMatchObject({ record: 1, latest: 1 });
  expect(after.frontier!.factory!.active[0]).toBe(false);
  expect(errors).toEqual([]);
});
