/**
 * The menus' messages print letter by letter in both drawings (packages/menus Dialog, ui/letters.ts), on the fixture
 * pack, desktop and phone: a Tonic from the bag onto Dripling. While "HP was restored" prints, the box holds the whole
 * message (screen readers hear it once) and shows its first letters, without its arrow; a tap finishes it, and only the
 * next one goes on. The waiting arrow is there only while the text goes on. A machine's question: its box is as large while it prints as with YES and NO, which take the focus.
 * SAVE's question and the naming board keep the focus in them, by touch too, where the board does not open the soft keyboard.
 * Screenshots go to test-artifacts/menu-text.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { DEFAULT_DEVICE_OPTIONS, setupPokemon, type GameState, type NamingView, type PartyView } from '@opensinnoh/contracts';
import { readPackFolder, type Id } from '@opensinnoh/core';
import { loadGamePacks } from '@opensinnoh/game';
import { fastOpening, skipSetup } from './intro.ts';

const fixtureRoot = join(import.meta.dirname, '../../packs/fixture');
const registries = loadGamePacks([readPackFolder((p) => (existsSync(join(fixtureRoot, p)) ? readFileSync(join(fixtureRoot, p), 'utf8') : undefined), 'packs/fixture')]).registries;
/** The drawn waiting arrow: the fixture's (`::after`) or the ROM's in the Original menus, the Modern ones' chevron. */
const arrow = (box: Locator) => box.evaluate((b) => !!b.closest('.mm-msg')?.querySelector('.mm-next') || [...b.querySelectorAll('.msg-arrow')].some((a) => getComputedStyle(a).visibility !== 'hidden') || (b.matches('.msg-box') && !['none', 'normal'].includes(getComputedStyle(b, '::after').content)));
const message = (page: Page) => page.evaluate(() => (window.openSinnohApp!.game.app() as PartyView | null)?.message ?? null);


/** The bag open over the fixture's field at the slowest text speed, with a hurt Dripling, two Tonics and a machine. */
async function openBag(page: Page, info: TestInfo, style: string) {
  const touch = info.project.name === 'phone';
  const press = (target: Locator) => (touch ? target.tap() : target.click());
  await page.addInitScript(({ style, options }) => {
    localStorage.setItem('lantern-nds:menu-style', style);
    localStorage.setItem('lantern-nds:options', options);
  }, { style, options: JSON.stringify({ ...DEFAULT_DEVICE_OPTIONS, textSpeed: 0, summaryRename: 0 }) });
  await skipSetup(page);
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 60_000 });
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
  const state = await page.evaluate(() => window.openSinnohApp!.game.state);
  const mon = setupPokemon(state as GameState, registries, 0, 'fixture:SPECIES_DRIPLING' as Id, 5);
  mon.hp = 1;
  await page.evaluate((mon) => {
    const s = window.openSinnohApp!.game.state;
    s.party.push(mon);
    Object.assign(s.bag, { medicine: [{ item: 'fixture:ITEM_TONIC', count: 2 }], tmhms: [{ item: 'fixture:ITEM_LESSON_DIG', count: 1 }] });
  }, mon);
  await press(page.getByRole('button', { name: 'Start menu', exact: true }));
  await press(page.locator('[data-screen="start-menu"] [data-entry="bag"]'));
  return { press, bag: page.locator('[data-screen="bag"]') };
}

for (const style of ['original', 'modern'] as const) {
  test(`${style}: a message prints in place, a tap finishes it and the next goes on`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const { press, bag } = await openBag(page, info, style);
    await press(bag.locator('[data-tap="pocket:1"]').first());
    await press(bag.locator('[data-tap="row:0"]').first());
    await press(bag.locator('[data-tap="menu:0"]').first());
    await press(page.locator('[data-screen="party"] [data-tap="slot:0"]').first());

    const box = page.locator('[data-screen="party"] [data-says]');
    await expect(box).toHaveClass(/printing/);
    await expect.poll(async () => (await message(page))!.text.length).toBeGreaterThan(8);
    const printing = (await message(page))!;
    expect(printing.waiting).toBe(false);
    expect(printing.page!.startsWith(printing.text)).toBe(true);
    // The whole message is in the box from the start (heard once), and the box is the same element until it is printed.
    await expect(box).not.toHaveClass(/waiting/);
    expect((await box.textContent())!.replace(/\s+/g, ' ')).toContain(printing.page!.replace(/\s+/g, ' '));
    await box.evaluate((b) => ((b as HTMLElement & { same?: true }).same = true));
    await page.screenshot({ path: `test-artifacts/menu-text/${info.project.name}-${style}-printing.png` });
    const hidden = () => box.evaluate((b) => (b.querySelector('.px-flow') || b.matches('.px-flow') ? [...b.querySelectorAll<HTMLElement>('.px-flow-line > *')].filter((w) => w.style.clipPath).length : [...(CSS.highlights.get('unprinted') ?? [])].map(String).join('').length));
    expect(await hidden()).toBeGreaterThan(0);

    // A tap anywhere finishes it; the message stays.
    await press(box);
    await expect(box).toHaveClass(/waiting/);
    await expect(box).not.toHaveClass(/printing/);
    expect(await message(page)).toEqual({ text: printing.page, waiting: true });
    // Its only page: a press goes on, but nothing more is to be read.
    expect(await arrow(box)).toBe(false);
    expect(await hidden()).toBe(0);
    expect(await box.evaluate((b) => (b as HTMLElement & { same?: true }).same)).toBe(true);
    await page.screenshot({ path: `test-artifacts/menu-text/${info.project.name}-${style}-printed.png` });
    await press(box);
    await expect(bag).toBeVisible();
    expect(errors).toEqual([]);
  });

  test(`${style}: a question keeps its place while it prints, and YES takes the focus`, async ({ page }, info) => {
    const { press, bag } = await openBag(page, info, style);
    await press(bag.locator('[data-tap="pocket:3"]').first());
    await press(bag.locator('[data-tap="row:0"]').first());
    await press(bag.locator('[data-tap="menu:0"]').first());
    const box = bag.locator('[data-says]');
    // "Booted up…" first; its pages are gone through by taps.
    await expect(async () => {
      if (!(await message(page))?.asks) await press(box);
      expect((await message(page))?.asks).toBe(true);
    }).toPass();
    const frame = style === 'modern' ? bag.locator('.os-dlg') : box;
    await expect(box).toHaveClass(/printing/);
    await expect(bag.locator('[data-tap="yes"]')).toHaveCount(0);
    // The letters to come leave no shadow.
    if (style === 'modern') expect(await box.evaluate((e) => getComputedStyle(e).textShadow)).toBe('none');
    const before = await frame.boundingBox();
    await page.screenshot({ path: `test-artifacts/menu-text/${info.project.name}-${style}-asking.png` });
    await press(box);
    const yes = bag.locator('[data-tap="yes"]').first();
    await expect(yes).toBeFocused();
    await page.screenshot({ path: `test-artifacts/menu-text/${info.project.name}-${style}-asked.png` });
    expect(await frame.boundingBox()).toEqual(before);
  });
}

/** The focus is on the open screen (or in it); not on the text field by touch. */
const focused = (page: Page, screen: string) =>
  page.evaluate((screen) => {
    const at = document.activeElement as HTMLElement;
    return at.closest('[data-screen]')?.matches(`[data-screen="${screen}"]`) ? (at.dataset.tap ?? (at.dataset.screen ? 'screen' : at.tagName)) : 'outside';
  }, screen);

test("SAVE's question has the focus while it prints, and YES once it is there", async ({ page }, info) => {
  const { press, bag } = await openBag(page, info, 'original');
  await expect(bag).toBeVisible();
  await page.keyboard.press('Escape');
  await press(page.locator('[data-screen="start-menu"] [data-entry="save"]'));
  const save = page.locator('[data-screen="save"]');
  await expect(save.locator('.printing')).toBeVisible();
  expect(await focused(page, 'save')).toBe('screen');
  await press(save.locator('.message'));
  await expect(save.locator('[data-tap="yes"]')).toBeFocused();
});

test('the naming board keeps the focus through its keys', async ({ page }, info) => {
  const touch = info.project.name === 'phone';
  const { press, bag } = await openBag(page, info, 'original');
  await expect(bag).toBeVisible();
  await page.keyboard.press('Escape');
  await press(page.locator('[data-screen="start-menu"] [data-entry="pokemon"]'));
  await press(page.locator('[data-screen="party"] [data-tap="slot:0"]').first());
  await press(page.locator('[data-screen="party"] [data-tap="menu:0"]').first());
  await press(page.locator('[data-screen="summary"] [data-tap="rename"]').first());
  const board = page.locator('[data-screen="naming"]');
  await expect(board).toBeVisible();
  // By touch the board itself has it, so a keyboard's Enter stays START, which goes to OK.
  const stays = async () => expect(await focused(page, 'naming')).toBe(touch ? 'screen' : 'INPUT');
  await stays();
  const shown = () => page.evaluate(() => { const v = window.openSinnohApp!.game.app() as NamingView; return [v.text.length, v.page]; });
  expect(await shown()).toEqual([0, 0]);
  for (const [tap, then] of [['key:1:2', [1, 0]], ['del', [0, 0]], ['page:1', [0, 1]]] as const) {
    await press(board.locator(`[data-tap="${tap}"]`));
    await expect.poll(shown).toEqual(then);
    await stays();
  }
  await page.screenshot({ path: `test-artifacts/menu-text/${info.project.name}-naming.png` });
  if (!touch) return;
  // The board takes no press while its keys slide in.
  await expect(async () => {
    await page.keyboard.press('Enter');
    await expect(board.locator('[data-tap="ok"]')).toHaveClass(/is-cursor/, { timeout: 500 });
  }).toPass();
  await page.keyboard.press('KeyZ');
  await expect(board).toHaveCount(0);
});
