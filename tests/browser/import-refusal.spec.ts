/**
 * Options › Data › Import save with a file that cannot be used: a sheet with the whole reason and one button. Every
 * reason a cartridge save can be refused for, and the longest of a save file's, in English and German, is readable in
 * full at every size (measured, no scrolling). The fixture pack: it refuses any cartridge save, which opens the sheet.
 */
import { expect, test } from '@playwright/test';
import { strings } from '../../packages/app/src/strings/all.ts';
import type { Language } from '../../packages/app/src/strings/index.ts';
import { fileChooser } from './engine.ts';
import { fastTitle, skipSetup } from './intro.ts';
import { sheetIn } from './save.ts';

test.skip(({ isMobile }) => isMobile, 'each test sets its own size');

const SIZES = [
  { width: 1440, height: 900, touch: false },
  { width: 1280, height: 720, touch: false },
  { width: 390, height: 844, touch: true },
  { width: 844, height: 390, touch: true },
  { width: 667, height: 375, touch: true },
] as const;

for (const { width, height, touch } of SIZES) {
  for (const [language, locale] of [['en', 'en-US'], ['de', 'de-DE']] as [Language, string][]) {
    test(`${width}×${height}, ${language}: every reason is readable in full`, async ({ browser }) => {
      const S = strings(language);
      const context = await browser.newContext({ locale, viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 3 : 1 });
      const page = await context.newPage();
      await skipSetup(page);
      await fastTitle(page);
      await page.goto('/?packs=fixture&title');
      await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
      await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
      await page.locator('#title').click();
      await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
      await page.locator('.tm-options').click();
      const board = page.locator('[data-screen="options"]');
      await board.locator('[role="tab"][data-section="data"]').click();
      const [chooser] = await Promise.all([fileChooser(page), board.locator('[data-setting="importSave"] .options-value').click()]);
      await chooser.setFiles({ name: 'mine.sav', mimeType: 'application/octet-stream', buffer: Buffer.alloc(100) });

      const sheet = board.locator('.options-sheet');
      await expect(sheet.locator('.options-sheet-text')).toHaveText(S.cartSave.refused.game);
      await expect(sheet).toContainText(S.options.importRefused);
      await expect(sheet.locator('.options-sheet-action')).toHaveText([S.options.ok]);
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));

      const packs = 'platinum@0.1.0, fogbound-valley@0.1.0';
      const reasons = [...Object.values(S.cartSave.refused), S.game.saveTooLarge, S.saveErrors.notASave, S.saveErrors.newer, [S.saveErrors.otherPacks, S.saveErrors.inUse(packs, S.saveErrors.usePokemon), S.saveErrors.without(packs, true)].join(' ')];
      // Each reason in the open sheet's own line, as the screen writes it.
      const bad = await sheet.evaluate((win, reasons) => {
        const line = win.querySelector<HTMLElement>('.options-sheet-text')!;
        const body = win.querySelector<HTMLElement>('.sb')!;
        const out: string[] = [];
        for (const reason of reasons) {
          line.textContent = reason;
          for (const e of [line, body, win]) if (e.scrollHeight > e.clientHeight || e.scrollWidth > e.clientWidth) out.push(`cut in ${e.className} (${e.scrollWidth}×${e.scrollHeight} in ${e.clientWidth}×${e.clientHeight}): ${reason}`);
          for (const e of [win.querySelector('.os-tab > .t')!, line, win.querySelector('.options-sheet-action')!]) {
            const r = e.getBoundingClientRect();
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (!r.height || r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth || !e.contains(top)) out.push(`not in sight, ${e.className}: ${reason}`);
          }
        }
        return out;
      }, reasons);
      expect(bad).toEqual([]);

      await sheetIn(page);
      await sheet.locator('.options-sheet-action').click();
      await expect(sheet).toHaveCount(0);
      await context.close();
    });
  }
}
