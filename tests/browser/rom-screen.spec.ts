/**
 * The ROM page, as a first-time visitor sees it (no import, no ROM): the landing page's brand (the Beta eyebrow,
 * the wordmark), the Platinum picker with the window's one primary, and under it Johto's optional place (HeartGold);
 * a drag over the page, a rejected drop with its error; then a picked file (the import worker stubbed, fake-import.ts):
 * the session with the first-run setup during the import, Start playing held until what was added is imported and never
 * pressed for the player. Then the ways the two ROMs come in: HeartGold first, together, in the wrong place, refused; and
 * that Johto is on for who adds it, and only for them. At phone portrait and landscape, a laptop at DPR 2 and full HD, in
 * both themes, nothing spills sideways and Start playing stays in view. Screenshots go to test-artifacts/rom-screen
 * (original art only: this screen shows before any ROM exists).
 */
import { devices, expect, test, type Page } from '@playwright/test';
import { tabKey } from './engine.ts';
import { fakeImports, fakeImportWorker, fakeRom, importDone, importProgress, sendImport } from './fake-import.ts';
import { settle } from './settle.ts';

const SHOTS = 'test-artifacts/rom-screen';

const VIEWPORTS = [
  { name: 'phone', width: 375, height: 812, scale: 3, mobile: true, theme: 'dark' },
  { name: 'phone-small', width: 360, height: 640, scale: 3, mobile: true, theme: 'light' },
  { name: 'phone-landscape', width: 844, height: 390, scale: 3, mobile: true, theme: 'light' },
  { name: 'tablet', width: 768, height: 1024, scale: 2, mobile: true, theme: 'dark' },
  { name: 'laptop', width: 1280, height: 800, scale: 2, mobile: false, theme: 'light' },
  { name: 'full-hd', width: 1920, height: 1080, scale: 1, mobile: false, theme: 'dark' },
] as const;

/** Nothing spills sideways; `still` (the picker on a screen it fits): the page does not scroll at all. */
async function expectFits(page: Page, still: boolean): Promise<void> {
  const m = await page.evaluate(() => {
    const screen = document.getElementById('rom')!;
    const doc = document.documentElement;
    return { x: [screen.scrollWidth, screen.clientWidth, doc.scrollWidth, doc.clientWidth], y: [screen.scrollHeight, screen.clientHeight] };
  });
  expect(m.x[0]).toBeLessThanOrEqual(m.x[1]!);
  expect(m.x[2]).toBeLessThanOrEqual(m.x[3]!);
  if (still) expect(m.y[0]).toBeLessThanOrEqual(m.y[1]!);
}

/** Start playing is on screen (sticky at the window's foot where the page scrolls). */
async function expectStartInView(page: Page): Promise<void> {
  const box = (await page.locator('#start-playing').boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height + 0.5);
  expect(box.height).toBeGreaterThanOrEqual(44);
}

const start = (page: Page) => page.locator('#start-playing');
const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);
const MODS = 'lantern-nds:mods';

/** Drops files on the page, or on the element `on` names. */
const dropOn = (page: Page, on: string, files: { name: string; buffer: Buffer }[]) =>
  page.evaluate(
    ([on, files]) => {
      const data = new DataTransfer();
      for (const f of files) data.items.add(new File([new Uint8Array(f.bytes)], f.name));
      document.querySelector(on)!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
    },
    [on, files.map((f) => ({ name: f.name, bytes: [...f.buffer] }))] as const,
  );

for (const v of VIEWPORTS) {
  test(`ROM page at ${v.name} (${v.width}×${v.height}, ${v.theme})`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'desktop', 'sets its own viewports');
    test.setTimeout(180_000);
    const context = await browser.newContext({ viewport: { width: v.width, height: v.height }, deviceScaleFactor: v.scale, isMobile: v.mobile, hasTouch: v.mobile, colorScheme: v.theme });
    const page = await context.newPage();
    await fakeImportWorker(page);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');

    // First visit: the landing page's hero (Beta, the wordmark, the pitch) and one window: Platinum's picker, with the
    // window's one primary, then Johto's place.
    await expect(page.locator('#picker')).toBeVisible();
    await expect(page.locator('.rom-kick')).toContainText('Beta');
    await expect(page.getByRole('heading', { level: 1, name: 'OpenSinnoh' })).toBeVisible();
    await expect(page.locator('#rom-wordmark .os-wordmark.anim')).toBeVisible();
    await expect(page.locator('.rom-win.os-win')).toBeVisible();
    await expect(page.locator('#rom-tab')).toHaveText('Your game');
    await expect(page.getByLabel(/Add your Pokémon Platinum ROM/)).toHaveAttribute('id', 'rom-input');
    await expect(page.locator('.rom-win .os-btn.primary:visible')).toHaveText(['Choose file']);
    await expect(page.locator('#rom-need')).toContainText('US, European English or German');
    await expect(page.locator('#picker .rom-private')).toContainText('Nothing is uploaded');
    const johto = page.locator('#johto');
    await expect(johto).toBeVisible();
    await expect(johto).toContainText('Optional');
    await expect(johto).toContainText('after the Hall of Fame');
    await expect(johto).toContainText('US version');
    await expect(johto).not.toContainText('SoulSilver');
    await expect(page.getByLabel(/Add HeartGold/)).toHaveAttribute('id', 'addon-input');
    // The question is the biggest line of the window, and comes first.
    const size = (sel: string) => page.locator(sel).evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    expect(await size('#drop .fl')).toBeGreaterThan(await size('#johto-title'));
    expect((await page.locator('#drop').boundingBox())!.y).toBeLessThan((await johto.boundingBox())!.y);
    await expect(page.locator('#rom-notice')).toBeHidden();
    await expect(page.locator('.rom-foot')).toContainText('not affiliated with Nintendo');
    await settle(page);
    await expectFits(page, !v.name.startsWith('phone'));
    await page.screenshot({ path: `${SHOTS}/${v.name}-picker.png` });

    // Keyboard: Tab reaches the file input and the drop box shows focus.
    await page.keyboard.press(tabKey(page));
    await expect(page.locator('#rom-input')).toBeFocused();
    expect(await page.locator('#drop').evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');
    await page.keyboard.press(tabKey(page));
    await expect(page.locator('#addon-input')).toBeFocused();
    expect(await page.locator('#johto-add').evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');

    // A file dragged over the page lights the drop box; dropping one that is not a DS ROM explains why.
    await page.evaluate(() => document.body.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })));
    await expect(page.locator('#drop')).toHaveClass(/over/);
    await page.screenshot({ path: `${SHOTS}/${v.name}-drag.png` });
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(16)], 'tiny.nds'));
      document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
    });
    await expect(page.locator('#drop')).not.toHaveClass(/over/);
    await expect(page.locator('#picker-error')).toContainText('That file could not be used');
    await expect(page.locator('#picker-error')).toContainText('too small');
    await expect(page.locator('#picker-error')).toContainText('Choose another file');
    await expect(page.locator('#picker-error .os-banner')).toHaveAttribute('role', 'alert');
    await expect(page.locator('#rom-input')).toBeFocused();
    await expectFits(page, false);
    await page.screenshot({ path: `${SHOTS}/${v.name}-error.png` });

    // A file is picked: the session. The import runs, the setup starts beside it, and Start playing waits.
    await page.locator('#rom-input').setInputFiles(fakeRom());
    await expect(page.locator('#importing')).toBeVisible();
    await expect(page.locator('#picker')).toBeHidden();
    await expect(page.locator('#picker-error')).toBeHidden();
    await expect(page.locator('#rom-tab')).toHaveText('Setting up your game');
    expect(await fakeImports(page)).toEqual([{ name: 'platinum.nds', addon: false }]);
    await importProgress(page, 0, 'Converting maps', 6, 16);
    await expect(page.locator('#import-progress')).toHaveAttribute('aria-valuenow', '38');
    await expect(page.locator('#import-stage')).toHaveText('Converting maps');
    // Johto's place is still under the game's; the setup asks about error reports first, with no answer marked. The
    // keyboard is on the question, not on an answer.
    await expect(johto).toContainText('Sail on to Johto');
    const wizard = page.locator('#wizard');
    await expect(wizard.locator('.fr-choices')).toHaveAttribute('data-question', 'reports');
    await expect(wizard).toContainText('without cookies');
    await expect(wizard.locator('.os-choice.is-cursor')).toHaveCount(0);
    await expect(wizard.getByRole('heading', { name: 'Send error reports?' })).toBeFocused();
    await expect(start(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#start-why')).toHaveText('Your game is still importing.');
    await settle(page);
    await expectFits(page, false);
    await expectStartInView(page);
    await page.screenshot({ path: `${SHOTS}/${v.name}-setup-reports.png` });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(wizard.locator('.os-choice').nth(1)).toBeFocused();
    await expect(wizard.locator('.os-choice').nth(1)).toHaveClass(/is-cursor/);
    await page.keyboard.press('Enter');
    expect(await stored(page, 'lantern-nds:error-reports')).toBe('false');

    // Then the choices with a usual answer, together, each on it; what one does is said under it.
    await expect(wizard.getByRole('heading', { name: 'Set it up your way' })).toBeFocused();
    await expect(wizard).toContainText('anytime in Options');
    const chosen = () => wizard.locator('.os-pick [aria-pressed="true"]').allInnerTexts();
    expect(await chosen()).toEqual(['Mid', 'DS', 'Original']);
    const choose = (name: string) => (v.mobile ? wizard.getByRole('button', { name }).tap() : wizard.getByRole('button', { name }).click());
    await choose('Fast');
    expect((JSON.parse((await stored(page, 'lantern-nds:options'))!) as { textSpeed: number }).textSpeed).toBe(2);
    await choose('Subtle');
    expect(await stored(page, 'lantern-nds:visual-style')).toBe('subtle');
    await expect(wizard.locator('[data-question="visualStyle"] .desc')).toContainText('lamps that light the street');
    await expect(wizard.locator('[data-question="visualStyle"] .desc')).toBeInViewport();
    expect(await chosen()).toEqual(['Fast', 'Subtle', 'Original']);
    if (v.mobile) for (const b of await wizard.locator('.os-pick button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // By key: one stop a row, on its chosen value; left and right pick.
    await wizard.getByRole('button', { name: 'Subtle' }).focus();
    await page.keyboard.press(tabKey(page));
    await expect(wizard.getByRole('button', { name: 'Original' })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    expect(await chosen()).toEqual(['Fast', 'Subtle', 'Modern']);
    await page.keyboard.press('ArrowLeft');
    expect(await stored(page, 'lantern-nds:menu-style')).toBe('original');
    // A press while it waits does nothing (aria-disabled: Playwright's click would wait for it to be enabled).
    await start(page).dispatchEvent('click');
    await expect(page.locator('#importing')).toBeVisible();
    await settle(page);
    await expectFits(page, false);
    await expectStartInView(page);
    await page.screenshot({ path: `${SHOTS}/${v.name}-setup-choices.png` });

    // HeartGold, from the same place as on the first screen: it waits until Platinum is done, and Start playing for both.
    await page.locator('#addon-input').setInputFiles(fakeRom('IPKE'));
    await expect(page.locator('#addon-stage')).toContainText('Waiting for Pokémon Platinum');
    expect(await fakeImports(page)).toHaveLength(1);
    await importDone(page, 0);
    await expect(page.locator('#base-job')).toContainText('Imported');
    await expect.poll(() => fakeImports(page)).toEqual([
      { name: 'platinum.nds', addon: false },
      { name: 'heartgold.nds', addon: true },
    ]);
    await expect(page.locator('#start-why')).toHaveText('HeartGold is still importing.');
    await importProgress(page, 1, 'Converting followers', 1, 2);
    await expect(page.locator('#addon-progress')).toHaveAttribute('aria-valuenow', '50');
    expect(await stored(page, MODS)).toBeNull();
    await importDone(page, 1, true);
    // Johto is on for who added it, and the page says so.
    await expect(johto).toContainText('Johto is on');
    expect(await stored(page, MODS)).toBe('["johto"]');
    // Ready: Start playing; nothing starts on its own.
    await expect(start(page)).not.toHaveAttribute('aria-disabled');
    await expect(page.locator('#rom-tab')).toHaveText('Ready to play');
    await page.waitForTimeout(500);
    await expect(page.locator('#importing')).toBeVisible();
    await settle(page);
    await expectFits(page, false);
    await expectStartInView(page);
    await page.screenshot({ path: `${SHOTS}/${v.name}-ready.png` });
    // What was on screen is answered: the title asks none of it again.
    await start(page).click();
    await expect(page.locator('#picker')).toBeVisible();
    expect(await stored(page, 'lantern-nds:setup')).toBe('["reports","addon","textSpeed","visualStyle","menuStyle"]');

    expect(errors).toEqual([]);
    await context.close();
  });
}

test('Platinum only: the setup goes on after the import, Start playing takes the keyboard once nothing is asked, Johto stays off', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#wizard')).toBeVisible();
  await importDone(page, 0);
  // The question stays; Start playing is ready (the title asks what is left), but has not taken the keyboard.
  await expect(page.locator('#wizard .fr-choices')).toHaveAttribute('data-question', 'reports');
  await expect(start(page)).not.toHaveAttribute('aria-disabled');
  await expect(start(page)).not.toBeFocused();
  await page.locator('#wizard .os-choice', { hasText: 'Allow' }).first().click();
  await expect(start(page)).toBeFocused();
  expect(await stored(page, 'lantern-nds:error-reports')).toBe('true');
  await start(page).click();
  await expect(page.locator('#picker')).toBeVisible();
  expect(await stored(page, MODS)).toBeNull();

  // Everything is answered: the next import asks nothing. A refused file: back to the picker with the reason.
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#importing')).toBeVisible();
  await expect(page.locator('#wizard')).toHaveCount(0);
  await sendImport(page, 0, { type: 'error', message: 'This ROM is not supported.', sha1: '0'.repeat(40) });
  await expect(page.locator('#picker')).toBeVisible();
  await expect(page.locator('#picker-error')).toContainText('not supported');
  await expect(page.locator('#picker-error')).toContainText('0'.repeat(40));
  await expect(page.locator('#rom-input')).toBeFocused();
  await expect(page.locator('#johto-add')).toBeVisible();
});

test('a file chosen with the page scrolled down (a phone held sideways): the import shows from its top', async ({ page }) => {
  await fakeImportWorker(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/');
  const screen = page.locator('#rom');
  await expect(page.locator('#picker')).toBeVisible();
  await screen.evaluate((e) => e.scrollTo(0, 150));
  expect(await screen.evaluate((e) => e.scrollTop)).toBe(150);
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#importing')).toBeInViewport();
  expect(await screen.evaluate((e) => e.scrollTop)).toBe(0);
});

test('on an iPhone: the page says to add it to the Home Screen first, until a ROM is picked, and the screen stays on while it is imported', async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'an iPhone');
  const context = await browser.newContext({ userAgent: devices['iPhone 14'].userAgent });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const w = window as unknown as { awake: number };
    w.awake = 0;
    const request = async () => (w.awake++, Object.assign(new EventTarget(), { release: async () => void w.awake-- }));
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  });
  const awake = () => page.evaluate(() => (window as unknown as { awake: number }).awake);
  await fakeImportWorker(page);
  await page.goto('/');
  const hint = page.locator('#ios-hint');
  await expect(hint).toContainText('Home Screen first');
  expect(await awake()).toBe(0);
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#importing')).toBeVisible();
  await expect(hint).toBeHidden();
  await expect.poll(awake).toBe(1);
  await importDone(page, 0);
  await expect.poll(awake).toBe(0);
  await context.close();
});

test('started with the question open: only that one is left for the title', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await importDone(page, 0);
  await start(page).click();
  await expect(page.locator('#picker')).toBeVisible();
  expect(await stored(page, 'lantern-nds:setup')).toBe('["addon"]');
  expect(await stored(page, 'lantern-nds:error-reports')).toBeNull();
});

test('HeartGold first: it imports on the first screen, Platinum stays the way on, and its file waits its turn', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  await page.locator('#addon-input').setInputFiles(fakeRom('IPKE'));
  await expect.poll(() => fakeImports(page)).toEqual([{ name: 'heartgold.nds', addon: true }]);
  await importProgress(page, 0, 'Converting followers', 1, 2);
  await expect(page.locator('#picker')).toBeVisible();
  await expect(page.locator('#johto #addon-progress')).toHaveAttribute('aria-valuenow', '50');
  await expect(page.locator('#rom-input')).toBeFocused();
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#importing')).toBeVisible();
  await expect(page.locator('#import-stage')).toHaveText('Waiting for Pokémon HeartGold to finish.');
  await expect(page.locator('#johto #addon-progress')).toHaveAttribute('aria-valuenow', '50');
  expect(await fakeImports(page)).toHaveLength(1);
  await importDone(page, 0, true);
  await expect(page.locator('#johto')).toContainText('Johto is on');
  expect(await stored(page, MODS)).toBe('["johto"]');
  await expect.poll(() => fakeImports(page)).toHaveLength(2);
  await expect(start(page)).toHaveAttribute('aria-disabled', 'true');
  await importDone(page, 1);
  await expect(start(page)).not.toHaveAttribute('aria-disabled');
});

test('a ROM in the other one\'s place goes to its own, and says so', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  // HeartGold given as the game.
  await page.locator('#rom-input').setInputFiles(fakeRom('IPKE'));
  await expect(page.locator('#picker-note')).toContainText('goes to Johto. Now add Pokémon Platinum');
  await expect.poll(() => fakeImports(page)).toEqual([{ name: 'heartgold.nds', addon: true }]);
  await expect(page.locator('#picker')).toBeVisible();

  // Platinum given for Johto: it is the game, and HeartGold can still be added.
  await page.goto('/');
  await page.locator('#addon-input').setInputFiles(fakeRom());
  await expect(page.locator('#importing')).toBeVisible();
  await expect.poll(() => fakeImports(page)).toEqual([{ name: 'platinum.nds', addon: false }]);
  await expect(page.locator('#johto-note')).toContainText('imported as your game');
  await expect(page.locator('#johto-add')).toBeVisible();
  // Again, with the game there already.
  await page.locator('#addon-input').setInputFiles(fakeRom());
  await expect(page.locator('#addon-error')).toContainText('Johto needs Pokémon HeartGold');
  expect(await fakeImports(page)).toHaveLength(1);
});

test('SoulSilver is refused in both places, without an import', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  await page.locator('#rom-input').setInputFiles(fakeRom('IPGE'));
  await expect(page.locator('#picker-error')).toContainText('SoulSilver, which is not supported');
  await page.locator('#addon-input').setInputFiles(fakeRom('IPGE'));
  await expect(page.locator('#addon-error')).toContainText('SoulSilver, which is not supported');
  await expect(page.locator('#addon-error')).toBeInViewport();
  await expect(page.locator('#picker-error')).toBeHidden();
  expect(await fakeImports(page)).toEqual([]);
});

test('drops: both ROMs at once, one on Johto\'s place, and anything else refused', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  await expect(page.locator('#picker')).toBeVisible();
  await dropOn(page, 'body', [fakeRom(), fakeRom()]);
  await expect(page.locator('#picker-error')).toContainText('Drop one Platinum ROM');
  await dropOn(page, 'body', [fakeRom('IPKE'), fakeRom()]);
  await expect(page.locator('#importing')).toBeVisible();
  await expect(page.locator('#addon-stage')).toContainText('Waiting for Pokémon Platinum');
  await importDone(page, 0);
  await expect.poll(() => fakeImports(page)).toEqual([
    { name: 'platinum.nds', addon: false },
    { name: 'heartgold.nds', addon: true },
  ]);
  await importDone(page, 1, true);
  await expect(start(page)).not.toHaveAttribute('aria-disabled');
  expect(await stored(page, MODS)).toBe('["johto"]');

  // During the session a drop anywhere is Johto's.
  await page.goto('/');
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#importing')).toBeVisible();
  await page.evaluate(() => document.body.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })));
  await expect(page.locator('#johto-add')).toHaveClass(/over/);
  await dropOn(page, 'body', [fakeRom('IPKE')]);
  await expect(page.locator('#addon-stage')).toContainText('Waiting for Pokémon Platinum');
});

test('a refused HeartGold ROM: the reason in Johto\'s place, the game is ready all the same, and another file can be tried', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await importDone(page, 0);
  await page.locator('#addon-input').setInputFiles(fakeRom('IPKE'));
  await expect(start(page)).toHaveAttribute('aria-disabled', 'true');
  await sendImport(page, 1, { type: 'error', message: 'This is not a supported HeartGold ROM.', sha1: '1'.repeat(40) });
  await expect(page.locator('#addon-error .os-banner')).toHaveAttribute('role', 'alert');
  await expect(page.locator('#addon-error')).toContainText('You can still play');
  await expect(page.locator('#addon-error')).toContainText('1'.repeat(40));
  await expect(start(page)).not.toHaveAttribute('aria-disabled');
  expect(await stored(page, MODS)).toBeNull();
  await page.locator('#addon-input').setInputFiles(fakeRom('IPKE'));
  await expect(page.locator('#addon-error')).toBeHidden();
  await importDone(page, 2, true);
  await expect(page.locator('#johto')).toContainText('Johto is on');
  expect(await stored(page, MODS)).toBe('["johto"]');
});

test('Johto off on a device that had HeartGold before: adding it again leaves it off, and offers it', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('lantern-nds:johto', 'off'));
  await page.reload();
  await page.locator('#addon-input').setInputFiles(fakeRom('IPKE'));
  await importDone(page, 0, true);
  await expect(page.locator('#johto')).toContainText('Johto is off');
  expect(await stored(page, MODS)).toBeNull();
  await page.getByRole('button', { name: 'Turn on Johto' }).click();
  await expect(page.locator('#johto')).toContainText('Johto is on');
  await expect(page.locator('#rom-input')).toBeFocused();
  expect(await stored(page, MODS)).toBe('["johto"]');
});

test('in German: both places, and HeartGold still the US version', async ({ browser }, info) => {
  const context = await browser.newContext({ locale: 'de-DE', viewport: info.project.use.viewport ?? { width: 360, height: 740 } });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('#drop')).toContainText('Füge dein Pokémon-Platin-ROM hinzu');
  await expect(page.locator('#johto')).toContainText('Weiter nach Johto');
  await expect(page.locator('#johto')).toContainText('US-Version');
  await expectFits(page, false);
  await context.close();
});

test('the icons named by the page and the manifest are served, a maskable one among them', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one check is enough');
  await page.goto('/');
  const head = await page.evaluate(() => [...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]')].map((l) => l.getAttribute('href')!));
  const manifest = (await (await page.request.get('/manifest.webmanifest')).json()) as { icons: { src: string; purpose?: string }[] };
  expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  for (const src of new Set([...head, ...manifest.icons.map((i) => i.src)])) expect((await page.request.get(src)).status(), src).toBe(200);
});
