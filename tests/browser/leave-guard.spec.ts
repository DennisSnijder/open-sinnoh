/**
 * Leaving the page while a game is played asks first (app leave-guard.ts), on the fixture pack:
 * - a reload and another address ask through the browser's own question; staying goes on with no key stuck;
 * - Back asks ours: what it says is what CONTINUE will do, the game stands still under it, "Leave" goes back once and keeps
 *   the place, "Keep playing" (Escape and Back too) goes on where it was, however often;
 * - the title, a reload into it, EXIT and a crash ask nothing, and one Back leaves them;
 * - on Android with no page before, "Leave" is the title.
 */
import type { SaveView } from '@opensinnoh/contracts';
import { expect, test, type BrowserContext, type Dialog, type Page } from '@playwright/test';
import { pastOpening, startBattle, toField, toTrainer } from './fixture-play.ts';
import { hold, installPads, PAD, press, run } from './pad.ts';

const BEFORE = '/robots.txt';
const question = (page: Page) => page.getByRole('alertdialog', { name: 'Leave the game?' });
const answer = (page: Page, name: 'Leave' | 'Keep playing') => question(page).getByRole('button', { name, exact: true });
const ticks = (page: Page) => page.evaluate(() => window.openSinnohApp!.ticks);
const entries = (page: Page) => page.evaluate(() => history.length);
/** A step back of the browser's, which may end in the page's own history. */
const back = (page: Page) => page.goBack({ waitUntil: 'commit' });
const SHOTS = 'test-artifacts/leave-guard';

/** The dev packs' page opens in the game: once it has, its address opens the title, as a player's does. */
const titleNext = (on: Page | BrowserContext) =>
  on.addInitScript(() => addEventListener('load', () => location.search === '?packs=fixture' && history.replaceState(null, '', '/?packs=fixture&title')));

/** The field, with a page before it and a key pressed: what a browser wants before a page may ask. */
async function play(page: Page): Promise<void> {
  await titleNext(page);
  await page.goto(BEFORE);
  await toField(page);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => page.evaluate(() => history.state !== null)).toBe(true);
}

async function goesOn(page: Page): Promise<void> {
  const now = await ticks(page);
  await page.waitForFunction((t) => window.openSinnohApp!.ticks > t + 5, now);
}

/** The browser's questions, each answered with `leave`. */
function asked(page: Page, leave: boolean): string[] {
  const types: string[] = [];
  page.on('dialog', (d: Dialog) => {
    types.push(d.type());
    void (leave ? d.accept() : d.dismiss());
  });
  return types;
}

async function atTitle(page: Page): Promise<void> {
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 30_000 });
}

async function leavesInOne(page: Page): Promise<void> {
  await back(page);
  await expect(page).toHaveURL(BEFORE);
}

test("a reload or another address in play asks in the browser's words; staying goes on, and no key is stuck", async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'leaving a page does not depend on the viewport');
  await play(page);
  const types = asked(page, false);
  await page.keyboard.down('ArrowRight');
  for (const [n, go] of [() => location.assign('/robots.txt'), () => location.reload()].entries()) {
    await page.evaluate(go);
    await expect.poll(() => types).toHaveLength(n + 1);
    await goesOn(page);
  }
  expect(types).toEqual(['beforeunload', 'beforeunload']);
  expect(await page.evaluate(() => window.openSinnohApp!.lastInput!.held)).toEqual([]);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.down('ArrowRight');
  await expect.poll(() => page.evaluate(() => window.openSinnohApp!.lastInput!.held)).toEqual(['right']);
  await page.keyboard.up('ArrowRight');
});

test('Back asks over the game, which stands still; "Keep playing" goes on, however often', async ({ page }) => {
  await play(page);
  const types = asked(page, true);
  const before = await entries(page);
  const answers = [
    () => page.keyboard.press('Escape'),
    () => page.keyboard.press('KeyX'),
    () => back(page),
    () => page.keyboard.press('Enter'),
    () => answer(page, 'Keep playing').click(),
  ];
  for (const stay of answers) {
    await page.keyboard.down('ArrowDown');
    await back(page);
    await expect(question(page)).toContainText('Your place is kept: CONTINUE goes on from here.');
    await expect(answer(page, 'Keep playing')).toBeFocused();
    await page.keyboard.up('ArrowDown');
    const still = await ticks(page);
    await page.waitForTimeout(300);
    expect(await ticks(page)).toBe(still);
    await stay();
    await expect(question(page)).toHaveCount(0);
    await goesOn(page);
    expect(await page.evaluate(() => [window.openSinnohApp!.lastInput!.held, window.openSinnohApp!.game.app()])).toEqual([[], null]);
    expect(await entries(page)).toBe(before);
  }
  expect(types).toEqual([]);
});

test('"Leave" goes back to the page before, once, with the place kept; Forward is the title, which asks nothing', async ({ page }) => {
  test.setTimeout(120_000);
  await play(page);
  const types = asked(page, true);
  await back(page);
  await expect(question(page)).toBeVisible();
  const left = await page.evaluate(() => window.openSinnohApp!.game.state.tick);
  await page.screenshot({ path: `${SHOTS}/here-${test.info().project.name}.png` });
  await answer(page, 'Leave').click();
  await expect(page).toHaveURL(BEFORE);
  await page.goForward({ waitUntil: 'commit' });
  await page.waitForFunction(() => window.openSinnohApp && document.querySelector('.at-title'), undefined, { timeout: 30_000 });
  await leavesInOne(page);
  expect(types).toEqual([]);
  await page.goto('/?packs=fixture&title&continue');
  await page.waitForFunction(() => (window.openSinnohApp?.ticks ?? 0) > 5 && !document.querySelector('.at-title'), undefined, { timeout: 30_000 });
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.tick)).toBeGreaterThanOrEqual(left);
});

test('a game reloaded in play leaves its title with one Back', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'the history does not depend on the viewport');
  await play(page);
  const types = asked(page, true);
  await page.reload();
  await atTitle(page);
  expect(types).toEqual(['beforeunload']);
  expect(await page.evaluate(() => history.state)).toBeNull();
  await leavesInOne(page);
});

test('a game reloaded in play and played on asks at the first Back', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'the history does not depend on the viewport');
  await play(page);
  asked(page, true);
  // The dev packs' own address, which opens in the game.
  await page.evaluate(() => history.replaceState(history.state, '', '/?packs=fixture'));
  await page.reload();
  await pastOpening(page);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => page.evaluate(() => history.state !== null)).toBe(true);
  await back(page);
  await expect(question(page)).toBeVisible();
});

test('the question says what CONTINUE goes back to: before a battle, before a menu, or the save', async ({ page }, info) => {
  test.setTimeout(120_000);
  await play(page);
  await page.locator('.ui-hud').getByRole('button', { name: 'Start menu', exact: true }).click();
  await expect(page.locator('[data-screen="start-menu"]')).toBeVisible();
  await back(page);
  await expect(question(page)).toContainText('What you are doing now is not kept: CONTINUE goes on from before it.');
  await page.screenshot({ path: `${SHOTS}/menu-${info.project.name}.png` });
  await page.keyboard.press('Escape');
  // The menu is as it was, and has the focus again.
  await expect(page.locator('[data-screen="start-menu"] :focus')).toHaveCount(1);
  await goesOn(page);
  await page.keyboard.press('KeyX');
  await expect(page.locator('[data-screen]')).toHaveCount(0);

  await toTrainer(page);
  await page.waitForTimeout(3500);
  await startBattle(page);
  await back(page);
  await expect(question(page)).toContainText('The battle is not kept: CONTINUE goes on from before it.');
  await page.screenshot({ path: `${SHOTS}/battle-${info.project.name}.png` });
  await answer(page, 'Keep playing').click();
  await page.evaluate(() => localStorage.setItem('lantern-nds:suspend', 'off'));
  await back(page);
  await expect(question(page)).toContainText('Progress since your last save is lost.');
});

test('over photo mode the keys are the question\'s, and a pad answers it', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'keys and a pad');
  await installPads(page);
  await play(page);
  await page.getByRole('button', { name: 'Photo mode', exact: true }).click();
  const photo = page.getByRole('dialog', { name: 'Photo mode' });
  await expect(photo).toBeVisible();
  await back(page);
  await expect(question(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question(page)).toHaveCount(0);
  await expect(photo).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(photo).toHaveCount(0);

  await back(page);
  await expect(question(page)).toBeVisible();
  // What is down in the question's first frame was pressed for the game.
  await run(page, 100);
  await press(page, PAD.a);
  await expect(question(page)).toHaveCount(0);
  await goesOn(page);
  // B held as it answers is no press for the game.
  await back(page);
  await expect(question(page)).toBeVisible();
  await run(page, 100);
  await hold(page, PAD.b, true);
  await expect(question(page)).toHaveCount(0);
  await goesOn(page);
  expect(await page.evaluate(() => window.openSinnohApp!.lastInput!.held)).toEqual([]);
});

test('EXIT and a crash ask nothing, and one Back leaves from there', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'the history does not depend on the viewport');
  test.setTimeout(120_000);
  await play(page);
  const types = asked(page, true);
  const crash = () =>
    page.evaluate(() => {
      window.openSinnohApp!.game.step = () => {
        throw new Error('test crash');
      };
    });
  await page.locator('.ui-hud').getByRole('button', { name: 'Start menu', exact: true }).click();
  await page.locator('[data-screen="start-menu"] [data-entry="exit"]').click();
  // Leave: yes. Save first: no.
  const asks = () => page.evaluate(() => { const m = (window.openSinnohApp!.game.app() as SaveView).message; return m.page ?? m.text; });
  await expect(page.locator('[data-screen="save"]')).toBeVisible();
  const first = await asks();
  await page.locator('[data-screen="save"] [data-tap="yes"]').click();
  await expect.poll(asks).not.toBe(first);
  await page.locator('[data-screen="save"] [data-tap="no"]').click();
  await atTitle(page);
  await leavesInOne(page);

  await play(page);
  await crash();
  await expect(page.locator('.crash')).toBeVisible();
  await leavesInOne(page);
  await play(page);
  await crash();
  await page.locator('.crash-reload').click();
  await atTitle(page);
  await leavesInOne(page);
  expect(types).toEqual([]);
});

test('with no page before it, only Android has a Back to ask about, and "Leave" is the title', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'a phone');
  test.setTimeout(120_000);
  for (const android of [false, true]) {
    const context = await browser.newContext({ ...info.project.use, ...(android ? { userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' } : {}) });
    await titleNext(context);
    // A tab of its own, as a link from another app opens: Playwright's own has a blank page first.
    const opener = await context.newPage();
    await opener.goto(BEFORE);
    const opened = context.waitForEvent('page');
    await opener.evaluate(() => void window.open('/?packs=fixture', '_blank', 'noopener'));
    const page = await opened;
    const types = asked(page, true);
    expect(await entries(page)).toBe(1);
    await pastOpening(page);
    await page.touchscreen.tap(195, 200);
    if (!android) {
      await goesOn(page);
      expect(await entries(page)).toBe(1);
    } else {
      await expect.poll(() => entries(page)).toBe(2);
      await back(page);
      await answer(page, 'Leave').tap();
      await atTitle(page);
      expect(await page.evaluate(() => history.state)).toBeNull();
      expect(types).toEqual([]);
    }
    await context.close();
  }
});
