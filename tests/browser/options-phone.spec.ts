/**
 * Options on a phone, on the fixture pack from the title: one line a row with a finger-sized control beside its label, the
 * help in the box under the list, Back in the header, all clear of a notch; every setting is reached by touch and by a
 * gamepad; and a tap leaves the list where it is, so a second tap at the same place meets the same row.
 */
import { expect, test, type Page } from '@playwright/test';
import { fastTitle, skipSetup } from './intro.ts';
import { installPads, PAD, press, run } from './pad.ts';

test.skip(({ isMobile }) => !isMobile, 'the phone: options-layout.spec.ts has the window sizes');

const SIZES = [
  { width: 390, height: 844, notch: { top: 47, right: 0, bottom: 34, left: 0 } },
  { width: 375, height: 667, notch: null },
  { width: 844, height: 390, notch: { top: 0, right: 47, bottom: 21, left: 47 } },
] as const;
const SECTIONS = ['game', 'device', 'controls', 'data', 'privacy'];

const board = (page: Page) => page.locator('[data-screen="options"]');
const tab = (page: Page, s: string) => board(page).locator(`[role="tab"][data-section="${s}"]`);
const row = (page: Page, id: string) => board(page).locator(`[data-setting="${id}"]`);
const ids = (page: Page) => board(page).locator('[data-setting]').evaluateAll((r) => r.map((e) => e.getAttribute('data-setting')!));
const box = (page: Page) => board(page).locator('.options-desc');

async function optionsFromTitle(page: Page): Promise<void> {
  await skipSetup(page);
  await fastTitle(page);
  await page.goto('/?packs=fixture&title');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await page.locator('#title').tap();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
  await page.locator('.tm-options').tap();
  await expect(board(page)).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
}

async function openSection(page: Page, id: string): Promise<void> {
  // The screen is drawn again after each change: a tap that lands mid-redraw is taken again.
  await expect(async () => {
    await tab(page, id).tap();
    await expect(tab(page, id)).toHaveAttribute('aria-selected', 'true', { timeout: 1500 });
  }).toPass();
}

/** What is wrong on the open page: a target under 44 px, something past its row or the window, a header under the notch. */
const problems = (page: Page, notch: (typeof SIZES)[number]['notch']) =>
  page.evaluate((notch) => {
    const root = document.querySelector('[data-screen="options"]')!;
    const list = root.querySelector<HTMLElement>('.options-rows')!;
    const out: string[] = [];
    const rect = (e: Element) => e.getBoundingClientRect();
    const say = (e: Element, what: string) => out.push(`${e.closest('[data-setting]')?.getAttribute('data-setting') ?? e.className}: ${what} ${JSON.stringify(rect(e))}`);
    for (const e of root.querySelectorAll('.options-row, .options-row .ctl button, .options-row [role="slider"], [role="tab"], .options-close')) {
      const r = rect(e);
      if (r.height < 43.5 || r.width < 43.5) say(e, 'small');
    }
    for (const c of root.querySelectorAll('.options-row .ctl, .options-row .lab')) {
      const r = rect(c);
      const own = rect(c.closest('.options-row')!);
      if (r.left < own.left - 0.5 || r.right > own.right + 0.5 || r.top < own.top - 0.5 || r.bottom > own.bottom + 0.5) say(c, 'past its row');
    }
    if (list.scrollWidth > list.clientWidth) out.push('the list scrolls sideways');
    if (list.scrollHeight > list.clientHeight + 1 !== (getComputedStyle(list).maskImage !== 'none')) out.push('the list goes on without a fade, or fades where it ends');
    const n = notch ?? { top: 0, right: 0, bottom: 0, left: 0 };
    for (const e of root.querySelectorAll('.os-tab, .options-tab[aria-selected="true"], .options-close, .options-rows, .options-desc')) {
      const r = rect(e);
      if (r.width && (r.left < n.left - 0.5 || r.top < n.top - 0.5 || r.right > innerWidth - n.right + 0.5 || r.bottom > innerHeight - n.bottom + 0.5)) say(e, 'under the edge');
    }
    return out;
  }, notch);

for (const { width, height, notch } of SIZES) {
  test(`${width}×${height}: every page fits, and every setting is a tap away with its help`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height });
    await optionsFromTitle(page);
    if (notch) await page.evaluate((n) => window.openSinnohSafeArea!(n), notch);
    for (const section of SECTIONS) {
      await openSection(page, section);
      expect(await problems(page, notch), section).toEqual([]);
      // Short enough to flick through: under four lists of rows upright, under six on its side.
      const lists = await page.evaluate(() => {
        const l = document.querySelector('.options-rows')!;
        return l.scrollHeight / l.clientHeight;
      });
      expect(lists, `${section}: ${lists} lists long`).toBeLessThan(height === 844 ? 4 : 6);
      for (const id of await ids(page)) {
        await row(page, id).locator('.options-label').tap();
        await expect(row(page, id)).toHaveClass(/is-cursor/);
        await expect(box(page)).toBeVisible();
        await expect(box(page)).toHaveText((await row(page, id).locator('.desc').textContent())!);
      }
      expect(await problems(page, notch), `${section}, a row picked`).toEqual([]);
    }
    await board(page).locator('.options-close').tap();
    await expect(board(page)).toHaveCount(0);
  });
}

/** A direction let go as soon as the screen answers: under load a timed press lasts into the hold's repeat and passes rows. */
async function step(page: Page, button: number): Promise<void> {
  await page.evaluate(async (button) => {
    const frame = () => new Promise(requestAnimationFrame);
    const html = () => document.querySelector('[data-screen="options"]')!.innerHTML;
    const pad = navigator.getGamepads()[0]!.buttons[button] as { pressed: boolean; value: number };
    const before = html();
    Object.assign(pad, { pressed: true, value: 1 });
    while (html() === before) await frame();
    Object.assign(pad, { pressed: false, value: 0 });
  }, button);
  await run(page, 100);
}

test('a gamepad reaches every setting, the row under the cursor in sight, and Back', async ({ page }) => {
  test.setTimeout(240_000);
  await installPads(page);
  for (const [width, height] of [[390, 844], [844, 390]] as const) {
    await page.setViewportSize({ width, height });
    await optionsFromTitle(page);
    // The title's clock is fast but for a key held down: a pad's press must not last until its repeat.
    await page.evaluate(() => void (window.titleSpeed = 1));
    for (const [i, section] of SECTIONS.entries()) {
      if (i) await press(page, PAD.r);
      await expect(tab(page, section)).toHaveAttribute('aria-selected', 'true');
      for (const [n, id] of (await ids(page)).entries()) {
        if (n) await step(page, PAD.down);
        await expect(row(page, id)).toHaveClass(/is-cursor/);
        const shown = await row(page, id).evaluate((r) => {
          const [a, l] = [r.getBoundingClientRect(), r.closest('.options-rows')!.getBoundingClientRect()];
          return a.top >= l.top - 0.5 && a.bottom <= l.bottom + 0.5;
        });
        expect(shown, `${width}×${height} ${id}`).toBe(true);
      }
    }
    // Link visits, the last page's row above the last: right turns it; past the last, down is Back, and A closes.
    await step(page, PAD.up);
    const linked = () => page.evaluate(() => localStorage.getItem('lantern-nds:linked-visits') !== null);
    const before = await linked();
    await step(page, PAD.right);
    await expect.poll(linked).toBe(!before);
    await step(page, PAD.down);
    await step(page, PAD.down);
    await expect(board(page).locator('.options-close')).toHaveClass(/is-cursor/);
    await press(page, PAD.a);
    await expect(board(page)).toHaveCount(0);
  }
});

test('sideways, every control size keeps the header and the row where they are; the bindings are one row until asked for', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await optionsFromTitle(page);
  await openSection(page, 'device');
  const at = async () => [(await tab(page, 'device').boundingBox())!.y, (await row(page, 'controlSize').boundingBox())!.y];
  const start = await at();
  for (const size of [2, 0, 1]) {
    await row(page, 'controlSize').locator('.options-value').nth(size).tap();
    await expect(row(page, 'controlSize').locator('.options-value').nth(size)).toHaveAttribute('aria-pressed', 'true');
    expect(await at(), `size ${size}`).toEqual(start);
  }
  await openSection(page, 'controls');
  expect(await ids(page)).toEqual(['autoRun', 'itemWheel', 'bindings']);
  await row(page, 'bindings').locator('.options-value').tap();
  await expect(row(page, 'bind/up')).toHaveClass(/is-cursor/);
  await expect(row(page, 'bindings')).toHaveCount(0);
});

test('a tap changes a value where it is: the list does not move under the finger', async ({ page }) => {
  await optionsFromTitle(page);
  await openSection(page, 'device');
  // Touch controls first on a touch screen: what a phone's player looks for.
  expect((await ids(page))[0]).toBe('controlSize');
  // The row in the list's middle: at its edge the cursor brings it in.
  await row(page, 'speed').evaluate((r) => r.scrollIntoView({ block: 'center' }));
  const value = row(page, 'speed').locator('.options-value').nth(1);
  const at = (await value.boundingBox())!;
  const point = [at.x + at.width / 2, at.y + at.height / 2] as const;
  const speed = () => page.evaluate(() => localStorage.getItem('lantern-nds:speed'));
  await page.touchscreen.tap(...point);
  await expect.poll(speed).toBe('3');
  await expect(value).toHaveAttribute('aria-pressed', 'true');
  expect((await value.boundingBox())!.y).toBeCloseTo(at.y, 0);
  await page.touchscreen.tap(at.x - at.width / 2, point[1]);
  await expect.poll(speed).toBe('2');
  await run(page, 100);
  expect((await value.boundingBox())!.y).toBeCloseTo(at.y, 0);
});
