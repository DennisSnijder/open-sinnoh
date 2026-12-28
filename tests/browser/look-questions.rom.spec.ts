/**
 * Professor Rowan's questions in NEW GAME's intro (title/look-questions.ts) on the real ROM (OPENSINNOH_NDS_ROM; skipped
 * without it): each is shown while the cursor is on it and kept once taken, his song plays on, the game's own canvas is
 * back in its place after it, and a device that has answered is not asked again.
 */
import { expect, test, type Page } from '@playwright/test';
import { fastTitle, press, TitleScreens } from './intro.ts';
import { seedRomImport } from './seed.ts';
import { appStrings } from './words.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

const stored = (page: Page, key: string) => page.evaluate((key) => localStorage.getItem(key), key);
/** The style the renderer draws (null: DS). */
const drawn = (page: Page) => page.evaluate(() => !!(globalThis as unknown as { openSinnohRenderStats?: { enhanced: unknown } }).openSinnohRenderStats?.enhanced);

test('Rowan asks for the text speed, the look and the menus, each shown before it is taken; the next new game does not', async ({ page }, info) => {
  test.setTimeout(240_000);
  const touch = info.project.name === 'phone';
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await seedRomImport(page);
  await page.evaluate(() => localStorage.setItem('lantern-nds:setup', '["reports","addon"]'));
  await fastTitle(page);
  const words = appStrings().rowan;
  const screens = new TitleScreens(page, touch, appStrings());
  const intro = screens.flow('New game');
  const scene = intro.locator('.intro-scene');
  const cursor = intro.locator('.intro-menu [aria-current="true"]');
  const newGame = async () => {
    await page.goto('/');
    await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title' && !window.openSinnohTitle.inputBlocked, undefined, { timeout: 60_000 });
    if (touch) await page.locator('#title').tap();
    else await press(page, 'Enter');
    await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu', undefined, { timeout: 30_000 });
    if (touch) await page.locator('.tm-new-game').tap();
    else await press(page, 'KeyZ');
  };
  /** The cursor to entry `i`: a tap or the keys. */
  const show = async (i: number) => {
    const entry = intro.locator(`.intro-menu [data-tap="menu:${i}"]`);
    if (touch) await entry.tap();
    else await press(page, 'ArrowDown');
    await expect(entry).toHaveAttribute('aria-current', 'true');
  };
  const take = async () => {
    if (touch) await cursor.tap();
    else await press(page, 'KeyZ');
    await expect(intro.locator('.intro-menu')).toHaveCount(0);
  };

  await newGame();
  expect(await screens.menu(intro)).toEqual(words.speed.entries.map((e) => e.label));
  await expect(cursor).toHaveText(words.speed.entries[1]!.label);
  await show(2);
  await expect(intro.locator('.msg-box')).toContainText(words.speed.entries[2]!.line.split('\n')[0]!);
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
  await expect(page.locator('#game > #main-canvas')).toHaveCount(1);
  await expect(intro.locator('.intro-page')).toHaveJSProperty('inert', true);
  await show(1);
  await expect(intro.locator('.intro-page .mm-main')).toBeVisible();
  await take();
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
