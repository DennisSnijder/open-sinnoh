/**
 * Professor Rowan's questions in NEW GAME's intro (title/look-questions.ts) on the real ROM (OPENSINNOH_NDS_ROM; skipped
 * without it): each is shown while the cursor is on it and kept once taken, his song plays on, the game's own canvas is
 * back in its place after it, and a device that has answered is not asked again.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { fastTitle, press, ticks, TitleScreens } from './intro.ts';
import { seedRomImport } from './seed.ts';
import { appStrings } from './words.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

const stored = (page: Page, key: string) => page.evaluate((key) => localStorage.getItem(key), key);
/** The style the renderer draws (null: DS). */
const drawn = (page: Page) => page.evaluate(() => !!(globalThis as unknown as { openSinnohRenderStats?: { enhanced: unknown } }).openSinnohRenderStats?.enhanced);

/** NEW GAME on a device that has not said how the game should look, and what a hand does there. */
async function start(page: Page, touch: boolean) {
  await seedRomImport(page);
  await page.evaluate(() => localStorage.setItem('lantern-nds:setup', '["reports","addon"]'));
  await fastTitle(page);
  const screens = new TitleScreens(page, touch, appStrings());
  const intro = screens.flow('New game');
  const cursor = intro.locator('.intro-menu [aria-current="true"]');
  return {
    screens,
    intro,
    cursor,
    newGame: async () => {
      await page.goto('/');
      await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title' && !window.openSinnohTitle.inputBlocked, undefined, { timeout: 60_000 });
      if (touch) await page.locator('#title').tap();
      else await press(page, 'Enter');
      await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu', undefined, { timeout: 30_000 });
      if (touch) await page.locator('.tm-new-game').tap();
      else await press(page, 'KeyZ');
    },
    /** The cursor to entry `i`: a tap or the keys. */
    show: async (i: number) => {
      const entry = intro.locator(`.intro-menu [data-tap="menu:${i}"]`);
      if (touch) await entry.tap();
      else await press(page, 'ArrowDown');
      await expect(entry).toHaveAttribute('aria-current', 'true');
    },
    take: async () => {
      // A press right as the choice opens was meant for the words before it (packages/menus `LOOK_GUARD`).
      await ticks(page, 12);
      const menu = await intro.locator('.intro-menu').elementHandle();
      if (touch) await cursor.tap();
      else await press(page, 'KeyZ');
      // This one goes; the next may be there already.
      await page.waitForFunction((m) => !m!.isConnected, menu);
    },
  };
}
const spoken = (line: string) => line.replace(/\s*\n\s*/g, ' ');

test('Rowan asks for the text speed, the look and the menus, each shown before it is taken; the next new game does not', async ({ page }, info) => {
  test.setTimeout(240_000);
  const touch = info.project.name === 'phone';
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const words = appStrings().rowan;
  const { screens, intro, cursor, newGame, show, take } = await start(page, touch);
  const scene = intro.locator('.intro-scene');
  /** Nothing shown lies under Rowan's words or the choice. */
  const clear = async (what: Locator) => {
    const over = await what.evaluate((e) => {
      const a = e.getBoundingClientRect();
      return ['.msg-box', '.intro-menu'].filter((s) => {
        const b = document.querySelector(`.intro-scene ${s}`)!.getBoundingClientRect();
        return a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      });
    });
    expect(over).toEqual([]);
  };

  await newGame();
  expect(await screens.menu(intro)).toEqual(words.speed.entries.map((e) => e.label));
  await expect(cursor).toHaveText(words.speed.entries[1]!.label);
  // A screen reader hears the choice under the cursor with his whole words about it.
  await expect(cursor).toBeFocused();
  await expect(cursor).toHaveAttribute('aria-description', spoken(words.speed.ask));
  await show(2);
  await expect(intro.locator('.msg-box')).toContainText(words.speed.entries[2]!.line.split('\n')[0]!);
  await expect(cursor).toBeFocused();
  await expect(cursor).toHaveAttribute('aria-description', spoken(words.speed.entries[2]!.line));
  await take();

  expect(await screens.menu(intro)).toEqual(words.look.entries.map((e) => e.label));
  await expect(scene).toHaveAttribute('data-stage', 'place');
  await expect(page.locator('.title > #main-canvas')).toBeVisible();
  expect(await drawn(page)).toBe(false);
  await show(1);
  await expect.poll(() => drawn(page)).toBe(true);
  // Shown, not kept: only a choice taken is stored.
  expect(await stored(page, 'lantern-nds:visual-style')).toBeNull();
  expect(await page.evaluate(() => window.openSinnohApp!.game.sound.bgmHandles().map((h) => h.seq))).toEqual([expect.stringMatching(/SEQ_OPENING$/)]);
  await take();

  expect(await screens.menu(intro)).toEqual(words.menus.entries.map((e) => e.label));
  // The page opens over the town, as it does in the game.
  await expect(page.locator('.title > #main-canvas')).toBeVisible();
  await expect(intro.locator('.intro-page')).toHaveJSProperty('inert', true);
  await clear(intro.locator('.intro-page [data-screen], .intro-page .ui-screen').first());
  await show(1);
  await expect(intro.locator('.intro-page .mm-main')).toBeVisible();
  await clear(intro.locator('.intro-page .mm-main'));
  await take();
  await expect(page.locator('#game > #main-canvas')).toHaveCount(1);
  // His own question comes next.
  expect(await screens.menu(intro)).toHaveLength(2);
  expect(await stored(page, 'lantern-nds:visual-style')).toBe('subtle');
  expect(await stored(page, 'lantern-nds:menu-style')).toBe('modern');
  expect((JSON.parse((await stored(page, 'lantern-nds:options'))!) as { textSpeed: number }).textSpeed).toBe(2);
  expect(await stored(page, 'lantern-nds:setup')).toBe('["reports","addon","textSpeed","visualStyle","menuStyle"]');

  await newGame();
  await screens.menu(intro);
  await expect(cursor).not.toHaveText(words.speed.entries[2]!.label);
  await expect(scene).not.toHaveAttribute('data-stage');
  expect(errors).toEqual([]);
});

test('without his pictures Rowan asks all the same, and the game goes on', async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.route(/look-preview/, (r) => r.abort());
  const { screens, intro, newGame, take } = await start(page, info.project.name === 'phone');
  const words = appStrings().rowan;
  await newGame();
  for (const q of [words.speed, words.look, words.menus]) {
    expect(await screens.menu(intro)).toEqual(q.entries.map((e) => e.label));
    await expect(intro.locator('.intro-scene')).not.toHaveAttribute('data-stage');
    await take();
  }
  expect(await screens.menu(intro)).toHaveLength(2);
  expect(await stored(page, 'lantern-nds:setup')).toBe('["reports","addon","textSpeed","visualStyle","menuStyle"]');
  // Said in the console and the problem report, once; the game never crashed.
  expect(errors.filter((e) => e.startsWith('look preview:'))).toHaveLength(1);
  expect(errors.filter((e) => !e.startsWith('look preview:') && !e.startsWith('Failed to load resource'))).toEqual([]);
});
