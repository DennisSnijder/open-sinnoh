/**
 * The naming keyboard on the real ROM, in the ROM's language (OPENSINNOH_NDS_ROM; skipped without it), opened as Mystery
 * Gift's code: each page's picture and grid, a name tapped key by key (the Japanese marks, the Korean syllables), and on a
 * desktop an input method: its text shows as it is composed, the board stays, and what it ends as is typed.
 */
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import type { NamingView } from '@opensinnoh/contracts';
import { ENGLISH, JAPANESE, KOREAN } from '@opensinnoh/core';
import { loadGamePacks } from '@opensinnoh/game';
import { gameLanguage } from '@opensinnoh/services';
import { pageDriver } from '../../packages/cli/src/browser.ts';
import { romSlice } from '../rom.ts';
import { inWebKit } from './engine.ts';
import { expectNamingGrid } from './naming-grid.ts';
import { runReplay } from './replay.ts';
import { resetRomDevice, romContext } from './rom-context.ts';
import { settle } from './settle.ts';

const OPEN = `party 0 platinum:SPECIES_TURTWIG 10 platinum:MOVE_TACKLE
warp platinum:MAP_HEADER_SANDGEM_TOWN 187 844 up
until idle
+1 open mystery-gift
until app mystery-gift
+1 tap menu:0
until app naming
`;
/** The keys tapped, and the name. */
const TAPS: Record<number, [keys: string, name: string]> = { [ENGLISH]: ['ABC', 'ABC'], [JAPANESE]: ['か゛は゜つ', 'がぱつ'], [KOREAN]: ['ㅎㅏㄴㄱㅡㄹ', '한글'] };
/** What an input method shows step by step and commits (the last), what the entry shows meanwhile, and the name after it. */
type Composition = { steps: [shown: string, entry: string][]; commit: string; name: string };
const COMPOSED: Record<number, Composition[]> = {
  [ENGLISH]: [{ steps: [['a', 'a'], ['ab', 'ab']], commit: 'ab', name: 'ab' }],
  [JAPANESE]: [
    // Kanji are not in the game: the kana they were typed as stays.
    { steps: [['ｋ', 'ｋ'], ['か', 'か'], ['かｎ', 'かｎ'], ['かな', 'かな'], ['仮名', 'かな']], commit: '仮名', name: 'かな' },
    { steps: [['だ', 'かなだ'], ['ダ', 'かなダ']], commit: 'ダ', name: 'かなダ' },
  ],
  [KOREAN]: [
    { steps: [['ㅎ', 'ㅎ'], ['하', '하'], ['한', '한']], commit: '한', name: '한' },
    { steps: [['ㄱ', '한ㄱ'], ['그', '한그'], ['글', '한글']], commit: '글', name: '한글' },
  ],
};

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

let page: Page;
let language: number;
test.beforeEach(async ({ browser }, info) => {
  const { registries } = loadGamePacks([romSlice().pack]);
  language = gameLanguage(registries);
  page = await (await romContext(browser, info.project.use)).newPage();
  await resetRomDevice(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  const result = await runReplay(pageDriver(page, 'test-artifacts/naming', info.project.name), OPEN, { registries, name: 'naming', seed: 1, repeat: false });
  expect(result.error).toBeUndefined();
  // The game's clock runs from here on.
  await page.evaluate(() => void setInterval(() => window.openSinnohGame!.advance(1), 1000 / 30));
});
test.afterEach(() => page.close());

const view = () => page.evaluate(() => window.openSinnohApp!.game.app() as NamingView);
/** What the entry shows, by its letters' labels. */
const entry = () => page.locator('.naming-cell').allInnerTexts().then((cells) => cells.join('').trim());

test('every page, and a name tapped key by key', async () => {
  const info = test.info();
  test.setTimeout(180_000);
  const board = page.locator('[data-screen="naming"]');
  const pages = (await view()).pages.length;
  expect(pages).toBe(language === JAPANESE ? 4 : 3);
  for (let i = 0; i < pages; i++) {
    await board.locator(`[data-tap="page:${i}"]`).click();
    await expect.poll(async () => (await view()).page).toBe(i);
    await page.waitForTimeout(1000);
    await settle(page);
    await expectNamingGrid(page);
    await page.screenshot({ path: `test-artifacts/naming/${info.project.name}-page-${i}.png` });
  }
  await board.locator('[data-tap="page:0"]').click();
  const sample = TAPS[language];
  if (!sample) return;
  for (const c of sample[0]) await board.getByRole('button', { name: c, exact: true }).click();
  await expect.poll(async () => (await view()).text).toBe(sample[1]);
  await settle(page);
  await page.screenshot({ path: `test-artifacts/naming/${info.project.name}-tapped.png` });
});

test('an input method composes in the entry, and its text is typed', async () => {
  const info = test.info();
  test.skip(info.project.name !== 'desktop' || inWebKit(page), 'a keyboard, and an input method, which only Chromium can stand in for');
  const samples = COMPOSED[language];
  test.skip(!samples, 'no sample in this language');
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const compose = (text: string) => cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  await expect(page.locator('input[data-typing]')).toBeFocused();
  await page.evaluate(() => void (document.querySelector<HTMLElement>('[data-screen="naming"]')!.dataset.first = ''));
  for (const [i, { steps, commit, name }] of samples!.entries()) {
    for (const [shown, wanted] of steps) {
      await compose(shown);
      await expect.poll(entry).toBe(wanted);
    }
    // The board is the one the composition began on, and nothing is typed yet.
    if (i === 0) {
      await expect(page.locator('[data-screen="naming"][data-first]')).toHaveCount(1);
      expect((await view()).text).toBe('');
      await page.screenshot({ path: 'test-artifacts/naming/desktop-composing.png' });
    }
    await cdp.send('Input.insertText', { text: commit });
    // A Korean input method goes on with the next syllable at once.
    if (language === KOREAN && i === 0) await compose(samples![1]!.steps[0]![0]);
    await expect.poll(async () => (await view()).text).toBe(name);
  }
  const { name } = samples!.at(-1)!;
  await expect.poll(entry).toBe(name);
  await expect(page.locator('input[data-typing]')).toBeFocused();
  // One given up types nothing; the keys are the board's again.
  await compose('a');
  await compose('');
  await page.keyboard.press('Backspace');
  await expect.poll(async () => (await view()).text).toBe([...name].slice(0, -1).join(''));
  await expect.poll(entry).toBe([...name].slice(0, -1).join(''));
});
