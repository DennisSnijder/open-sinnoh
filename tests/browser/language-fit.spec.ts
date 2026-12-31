/**
 * OpenSinnoh's own screens in each language but English (its browser, the fixture pack: no import, so the shell speaks the
 * browser's language) on the narrowest phone (375 px) and a desktop: the ROM page, the first-run setup's questions and
 * every Options page. The others run longer than English (Korean is shorter, but breaks its lines in other places), so nothing of their text may leave the screen, be clipped by a box, or run off its
 * button; the Options tabs fit their row without scrolling, also at 360 px. At 320 px they may scroll, and the open page's
 * tab is shown whole. So for Cheats and the question before leaving the game. Structure, not pixels (no ROM content).
 */
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { strings } from '../../packages/app/src/strings/all.ts';
import { toField } from './fixture-play.ts';

const LANGUAGES = [['de', 'de-DE'], ['fr', 'fr-FR'], ['es', 'es-ES'], ['it', 'it-IT'], ['ja', 'ja-JP'], ['ko', 'ko-KR']] as const;

/** The Options screen of the title's menu, in a browser of that language. */
async function openOptions(page: Page): Promise<Locator> {
  await page.addInitScript(() => {
    localStorage.setItem('lantern-nds:setup', '["reports","addon","textSpeed","visualStyle","menuStyle"]');
    localStorage.setItem('lantern-nds:error-reports', 'false');
  });
  await page.goto('/?packs=fixture&title');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await page.locator('#title').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
  await page.locator('.tm-options').click();
  const board = page.locator('[data-screen="options"]');
  await expect(board).toBeVisible();
  return board;
}

test.skip(({ isMobile }) => isMobile, 'each test sets its own size');

const SIZES = [
  { name: 'phone-small', viewport: { width: 375, height: 812 }, touch: true },
  { name: 'desktop', viewport: { width: 1280, height: 720 }, touch: false },
] as const;

async function speaking(locale: string, browser: Browser, s: { viewport: { width: number; height: number }; touch: boolean }): Promise<Page> {
  const context = await browser.newContext({ locale, viewport: s.viewport, hasTouch: s.touch, isMobile: s.touch, deviceScaleFactor: s.touch ? 3 : 1 });
  return context.newPage();
}

const settled = (page: Page) =>
  page
    .waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity))
    .then(() => page.evaluate(() => new Promise(requestAnimationFrame)));

/**
 * Each shown text run, against the viewport, every box that clips it (lists that scroll clip only along their scroll,
 * and what they scroll out is not shown) and the button, tab or chip it labels.
 */
async function textProblems(page: Page): Promise<string[]> {
  await settled(page);
  return page.evaluate(() => {
    const out: string[] = [];
    const tag = (e: Element) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent!.trim();
      const el = n.parentElement!;
      if (!text || el.closest('[hidden], .sr-only, .os-sr, script, style') || el.getClientRects().length === 0) continue;
      // Not drawn: hidden, transparent, or inside a visually hidden box (1 px or clipped away).
      let drawn = true;
      for (let a: HTMLElement | null = el; a; a = a.parentElement) {
        const s = getComputedStyle(a);
        const r = a.getBoundingClientRect();
        if (s.visibility === 'hidden' || s.opacity === '0' || s.clipPath !== 'none' || r.width <= 1 || r.height <= 1) drawn = false;
      }
      if (!drawn) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (!r.width) continue;
      const label = `"${text.slice(0, 60)}"`;
      if (r.left < -1 || r.right > innerWidth + 1) out.push(`off the screen: ${label}`);
      let scrolledY = false;
      let scrolledX = false;
      for (let a: HTMLElement | null = el; a && a !== document.body; a = a.parentElement) {
        const s = getComputedStyle(a);
        if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
        const ar = a.getBoundingClientRect();
        const scrollsY = s.overflowY === 'auto' || s.overflowY === 'scroll';
        const scrollsX = s.overflowX === 'auto' || s.overflowX === 'scroll';
        const outX = r.left < ar.left - 1 || r.right > ar.right + 1;
        const outY = r.top < ar.top - 1 || r.bottom > ar.bottom + 1;
        if ((outX && !scrollsX && !scrolledX) || (outY && !scrollsY && !scrolledY)) {
          out.push(`clipped by ${tag(a)}: ${label}`);
          break;
        }
        if (outX && scrollsX) out.push(`scrolled out sideways in ${tag(a)}: ${label}`);
        scrolledY ||= scrollsY && a.scrollHeight > a.clientHeight + 1;
        scrolledX ||= scrollsX && a.scrollWidth > a.clientWidth + 1;
      }
      const control = el.closest('button, [role="button"], [role="tab"], .os-chip');
      if (control) {
        const cr = control.getBoundingClientRect();
        if (r.left < cr.left - 1 || r.right > cr.right + 1 || r.top < cr.top - 1 || r.bottom > cr.bottom + 1) out.push(`runs off ${tag(control)}: ${label}`);
      }
    }
    // The header's title beside Back, which stands over the end of its bar.
    for (const title of document.querySelectorAll('.os-panel > .os-tab > .t')) {
      const range = document.createRange();
      range.selectNodeContents(title);
      const r = range.getBoundingClientRect();
      for (const b of title.closest('.os-panel')!.querySelectorAll('.os-foot button')) {
        const br = b.getBoundingClientRect();
        if (r.width > 1 && r.right > br.left && r.left < br.right && r.bottom > br.top && r.top < br.bottom) out.push(`under ${tag(b)}: "${title.textContent}"`);
      }
    }
    if (document.scrollingElement!.scrollWidth > innerWidth + 1) out.push(`the page scrolls sideways (${document.scrollingElement!.scrollWidth} > ${innerWidth})`);
    return [...new Set(out)];
  });
}

for (const [language, locale] of LANGUAGES) for (const s of SIZES) {
  test(`${language}, ${s.name}: the ROM page and the setup's questions fit`, async ({ browser }) => {
    test.setTimeout(120_000);
    const page = await speaking(locale, browser, s);
    await page.goto('/');
    await expect(page.locator('.rom-panel')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', language);
    expect(await textProblems(page), 'the ROM page').toEqual([]);

    await page.goto('/?packs=fixture&title');
    await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
    await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
    await page.locator('#title').click();
    await page.waitForFunction(() => window.openSinnohTitle?.phase === 'setup');
    let questions = 0;
    while ((await page.evaluate(() => window.openSinnohTitle?.phase)) === 'setup') {
      const heading = await page.locator('.setup-choices').evaluate((e) => e.closest('[role="dialog"]')?.textContent ?? '');
      expect(await textProblems(page), `setup question ${questions + 1}`).toEqual([]);
      await page.locator('.setup-choices [data-tap^="menu:"]').first().click();
      await expect.poll(() => page.evaluate(() => (window.openSinnohTitle?.phase === 'setup' ? document.querySelector('.setup-choices')?.closest('[role="dialog"]')?.textContent ?? '' : 'done'))).not.toBe(heading);
      questions++;
    }
    expect(questions).toBeGreaterThan(1);
    await page.context().close();
  });

  test(`${language}, ${s.name}: every Options page fits, its tabs in one row`, async ({ browser }) => {
    test.setTimeout(120_000);
    const page = await speaking(locale, browser, s);
    const board = await openOptions(page);
    const row = board.locator('.os-tabs');
    expect(await row.evaluate((e) => e.scrollWidth - e.clientWidth), 'the tabs scroll').toBeLessThanOrEqual(1);
    const sections = await board.locator('[role="tab"][data-section]').evaluateAll((t) => t.map((e) => e.getAttribute('data-section')!));
    expect(sections.length).toBe(5);
    for (const section of sections) {
      await board.locator(`[role="tab"][data-section="${section}"]`).click();
      await expect(board.locator(`[role="tab"][data-section="${section}"]`)).toHaveAttribute('aria-selected', 'true');
      // The page a screen at a time, down to its end.
      const list = board.locator('.options-rows');
      const steps = await list.evaluate((e) => Math.ceil(e.scrollHeight / e.clientHeight));
      for (let i = 0; i < steps; i++) {
        await list.evaluate((e, k) => (e.scrollTop = e.clientHeight * k), i);
        expect(await textProblems(page), `${section}, screen ${i + 1}`).toEqual([]);
      }
    }
    await page.context().close();
  });
}

/** Read in the game: a phone upright and on its side, and a desktop. */
const PLAYED = [
  { name: '360 px phone', viewport: { width: 360, height: 740 }, touch: true },
  { name: 'phone on its side', viewport: { width: 740, height: 360 }, touch: true },
  { name: 'desktop', viewport: { width: 1280, height: 720 }, touch: false },
] as const;
for (const [language, locale] of LANGUAGES) for (const s of PLAYED) {
  test(`${language}, ${s.name}: Cheats, its questions, the item picker and the question before leaving fit`, async ({ browser }) => {
    test.setTimeout(120_000);
    const words = strings(language);
    const page = await speaking(locale, browser, s);
    await page.goto('/robots.txt');
    await toField(page);
    const board = page.locator('[data-screen="options"]');
    let shots = 0;
    const fits = async (what: string) => {
      const list = board.locator('.options-rows');
      const steps = (await list.count()) ? await list.evaluate((e) => Math.ceil(e.scrollHeight / e.clientHeight)) : 1;
      for (let i = 0; i < steps; i++) {
        if (steps > 1) await list.evaluate((e, k) => (e.scrollTop = e.clientHeight * k), i);
        await page.screenshot({ path: `test-artifacts/language-fit/${language}-${s.name.replaceAll(' ', '-')}-${++shots}.png` });
        expect(await textProblems(page), `${what}, screen ${i + 1}`).toEqual([]);
      }
    };
    await page.locator('.hud-menu').click();
    await page.locator('[data-screen="start-menu"] [data-entry="options"]').click();
    await expect(async () => {
      await board.locator('[role="tab"][data-section="game"]').click({ timeout: 1500 });
      await expect(board.locator('[data-setting="cheats"]')).toBeVisible({ timeout: 1500 });
    }).toPass();
    await board.locator('[data-setting="cheats"] button').click();
    await expect(board.locator('[data-setting="cheat/on"]')).toBeVisible();
    await fits('off');
    await board.locator('[data-setting="cheat/on"] [role="switch"]').click();
    await expect(page.getByRole('dialog', { name: words.cheats.startTitle })).toBeVisible();
    await fits('the first question');
    await page.getByRole('button', { name: words.cheats.startOnly }).click();
    await fits('on');
    await board.locator('[data-setting="cheat/money"] button').click();
    await expect(page.getByRole('dialog', { name: words.cheats.moneyTitle })).toBeVisible();
    await fits('money');
    await page.keyboard.press('Escape');
    await board.locator('[data-setting="cheat/items"] button').click();
    await expect(page.locator('.cheats-items')).toBeVisible();
    await fits('the item picker');
    await page.goBack({ waitUntil: 'commit' });
    await expect(page.getByRole('alertdialog', { name: words.leave.here.title })).toBeVisible();
    await fits('the question before leaving');
    await page.context().close();
  });
}

for (const [language, locale] of LANGUAGES) for (const width of [360, 320]) {
  test(`${language}, ${width} px wide: the Options tabs ${width === 360 ? 'fit their row' : 'can all be reached'}`, async ({ browser }) => {
    const page = await speaking(locale, browser, { viewport: { width, height: 640 }, touch: true });
    const board = await openOptions(page);
    const strip = board.locator('.os-tabs-wrap');
    await settled(page);
    if (width === 360) await expect(strip).not.toHaveClass(/has-overflow/);
    const tabs = board.locator('[role="tab"][data-section]');
    for (let i = 0; i < 5; i++) {
      const next = strip.locator('.next');
      if (await next.isVisible()) await next.click();
      await tabs.nth(i).click();
      await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true');
      await settled(page);
      const off = await tabs.nth(i).evaluate((t) => {
        const [a, b] = [t.getBoundingClientRect(), t.parentElement!.getBoundingClientRect()];
        return Math.max(b.left - a.left, a.right - b.right, 0);
      });
      expect(off, `tab ${i + 1} is cut off`).toBeLessThanOrEqual(1);
    }
    await page.context().close();
  });
}
