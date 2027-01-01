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
import { readFileSync } from 'node:fs';
import { devices, expect, test, type Page } from '@playwright/test';
import { tabKey } from './engine.ts';
import { crashImport, fakeImports, fakeImportWorker, fakeRom, importDone, importProgress, sendImport } from './fake-import.ts';
import { IMPORTER_VERSION } from '../../packages/app/src/importer.ts';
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
    await expect(page.locator('#rom-need')).toContainText('English, French, German, Italian, Spanish, Japanese or Korean');
    await expect(page.locator('#picker .rom-private')).toContainText('They are never uploaded');
    const johto = page.locator('#johto');
    await expect(johto).toBeVisible();
    await expect(johto).toContainText('Optional');
    await expect(johto).toContainText('after the Hall of Fame');
    await expect(johto).toContainText('US, German, Italian or Spanish version');
    await expect(johto).toContainText('SoulSilver');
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
    await expect(page.locator('#picker-error')).toContainText('copy it again');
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
    await importProgress(page, 0, 'world', 6 / 16);
    await expect(page.locator('#import-progress')).toHaveAttribute('aria-valuenow', '38');
    await expect(page.locator('#import-stage')).toHaveText('Building the world');
    await expect(page.locator('#base-job .rom-keep')).toContainText('Keep this page open');
    // Johto's place is still under the game's; the setup asks about error reports first, with no answer marked. The
    // keyboard is on the question, not on an answer.
    await expect(johto).toContainText('Sail on to Johto');
    const wizard = page.locator('#wizard');
    await expect(wizard.locator('.fr-choices')).toHaveAttribute('data-question', 'reports');
    await expect(wizard).toContainText('counted either way');
    await expect(wizard.locator('.os-choice.is-cursor')).toHaveCount(0);
    await expect(wizard.getByRole('heading', { name: 'Send reports and link visits?' })).toBeFocused();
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

    // How the game should look is Professor Rowan's to ask (look-questions.rom.spec.ts): the page says so.
    await expect(wizard.getByRole('heading', { name: 'That is all for now' })).toBeFocused();
    await expect(wizard).toContainText('Professor Rowan asks');
    await expect(wizard.getByRole('button')).toHaveCount(0);
    // A press while it waits does nothing (aria-disabled: Playwright's click would wait for it to be enabled).
    await start(page).dispatchEvent('click');
    await expect(page.locator('#importing')).toBeVisible();
    await settle(page);
    await expectFits(page, false);
    await expectStartInView(page);
    await page.screenshot({ path: `${SHOTS}/${v.name}-setup-done.png` });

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
    await expect(page.locator('#start-why')).toHaveText('Your Johto ROM is still importing.');
    await importProgress(page, 1, 'pictures', 1 / 2);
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
    // What was on screen is answered; the rest is Rowan's.
    await start(page).click();
    await expect(page.locator('#picker')).toBeVisible();
    expect(await stored(page, 'lantern-nds:setup')).toBe('["reports","addon"]');

    expect(errors).toEqual([]);
    await context.close();
  });
}

test('Platinum only: the setup goes on after the import, Start playing takes the keyboard once nothing is asked, Johto stays off', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#wizard')).toBeVisible();
  await settle(page);
  const asked = await page.locator('#wizard .fr-choices').boundingBox();
  await importDone(page, 0);
  // The question stays; Start playing is ready (the title asks what is left), but has not taken the keyboard.
  await expect(page.locator('#wizard .fr-choices')).toHaveAttribute('data-question', 'reports');
  await expect(start(page)).not.toHaveAttribute('aria-disabled');
  await expect(start(page)).not.toBeFocused();
  // Nor has it moved: a finger on its way to an answer finds it.
  await settle(page);
  expect(await page.locator('#wizard .fr-choices').boundingBox()).toEqual(asked);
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
  await sendImport(page, 0, { type: 'error', reason: 'other', message: 'This is Pokémon Platinum, but not an exact copy.', details: '0'.repeat(40) });
  await expect(page.locator('#picker')).toBeVisible();
  await expect(page.locator('#picker-error')).toContainText('not an exact copy');
  // The hash is there for a bug report, folded away.
  await expect(page.locator('#picker-error')).not.toHaveText(/0{40}/, { useInnerText: true });
  await page.locator('#picker-error').getByText('Details').click();
  await expect(page.locator('#picker-error')).toHaveText(/0{40}/, { useInnerText: true });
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
  // It is part of the page, before the choice: nothing lies over anything.
  const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
  const [h, d, j] = [await box('#ios-hint'), await box('#drop'), await box('#johto')];
  expect(h.y + h.height).toBeLessThanOrEqual(d.y);
  expect(d.y + d.height).toBeLessThanOrEqual(j.y);
  expect(await awake()).toBe(0);
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#importing')).toBeVisible();
  await expect(hint).toBeHidden();
  await expect.poll(awake).toBe(1);
  await importDone(page, 0);
  await expect.poll(awake).toBe(0);
  // Put away, it stays away.
  await page.goto('/');
  await hint.getByRole('button', { name: 'Dismiss' }).click();
  await expect(hint).toBeHidden();
  await page.reload();
  await expect(page.locator('#picker')).toBeVisible();
  await expect(hint).toBeHidden();
  await context.close();
});

/** A DS ROM's header with this game code; and files that are none, each under the name of the right one. */
const dsRom = (code: string) => {
  const { name, mimeType, buffer } = fakeRom();
  buffer.write(code, 0x0c, 'latin1');
  buffer.writeUInt16LE(0xcf56, 0x15c);
  return { name, mimeType, buffer };
};
const file = (start: string, size: number) => ({ ...fakeRom(), buffer: Buffer.concat([Buffer.from(start, 'hex'), Buffer.alloc(size, 1)]) });

test('a wrong file is told by its content, with what to do next, before any import starts', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  const error = page.locator('#picker-error');
  for (const [wrong, says] of [
    [file('504b0304', 4096), 'Unpack it first, then choose the .nds file inside'],
    [file('', 512 * 1024), 'Options › Data › Import save'],
    [file('ffd8ffe0', 4096), 'not a Nintendo DS ROM'],
    [dsRom('CPUP'), 'This release of Pokémon Platinum is not supported yet'],
    [dsRom('ADAE'), 'This is Pokémon Diamond'],
  ] as const) {
    await page.locator('#rom-input').setInputFiles(wrong);
    await expect(error).toContainText(says);
    await expect(error).toContainText('That file could not be used.');
    await expect(page.locator('#rom-input')).toBeFocused();
    await expect(page.locator('#picker')).toBeVisible();
  }
  // In Johto's place too.
  await page.locator('#addon-input').setInputFiles(file('504b0304', 4096));
  await expect(page.locator('#addon-error')).toContainText('Unpack it first');
  expect(await fakeImports(page)).toEqual([]);
});

test('an import that fails says what failed: a full device, a worker that stopped, one that never came', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  const error = page.locator('#picker-error');
  const pick = () => page.locator('#rom-input').setInputFiles(fakeRom());
  await pick();
  await sendImport(page, 0, { type: 'error', reason: 'other', heading: 'Not enough storage.', message: 'Free some space on your device, then try again.' });
  await expect(error).toContainText('Not enough storage. Free some space');
  // The file was fine.
  await expect(error).not.toContainText('That file could not be used');
  await expect(error).not.toContainText('SHA-1');
  await pick();
  await importProgress(page, 1, 'world', 0.4);
  await crashImport(page, 1, '');
  await expect(error).toContainText('The import stopped. Your device may have run out of memory. Close other tabs and apps');
  // One that never came gets a second try, with the same file; it may come then.
  await pick();
  await crashImport(page, 2);
  await importProgress(page, 3, 'world', 0.4);
  await expect(page.locator('#importing')).toBeVisible();
  expect((await fakeImports(page)).slice(2)).toEqual([{ name: 'platinum.nds', addon: false }, { name: 'platinum.nds', addon: false }]);
  // It ran, so its end is no reason for another.
  await crashImport(page, 3, '');
  await expect(error).toContainText('Your device may have run out of memory');
  await pick();
  await crashImport(page, 4);
  await crashImport(page, 5);
  await expect(error).toContainText('The import stopped. Part of OpenSinnoh could not be loaded. Check your connection, reload the page');
});

test('leaving during an import asks first, and an import that was cut off is said on the next visit, once', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  /** Whether the page asks before it goes (the event a browser sends; without a real click it may not show its question). */
  const asks = () => page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })));
  expect(await asks()).toBe(false);
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await importProgress(page, 0, 'world', 0.4);
  expect(await asks()).toBe(true);
  await page.reload();
  const notice = page.locator('#rom-notice .os-banner.info');
  await expect(notice).toContainText('The import was interrupted. Choose the file again, and keep this page open');
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await importDone(page, 0);
  await expect(start(page)).not.toHaveAttribute('aria-disabled');
  expect(await asks()).toBe(false);
  await page.reload();
  await expect(page.locator('#picker')).toBeVisible();
  await expect(page.locator('#rom-notice')).toBeHidden();
});

/** A stored import of this version and a save, as the browser keeps them (no game files: the ROM page asks for none). */
const keep = (page: Page, what: { game?: boolean; save?: boolean }) =>
  page.evaluate(
    async ({ game, save, version }) => {
      const put = (name: string, v: number, make: (db: IDBDatabase) => void, fill: (tx: IDBTransaction) => void) =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open(name, v);
          open.onupgradeneeded = () => make(open.result);
          open.onerror = () => reject(open.error!);
          open.onsuccess = () => {
            const tx = open.result.transaction([...open.result.objectStoreNames], 'readwrite');
            fill(tx);
            tx.oncomplete = () => (open.result.close(), resolve());
          };
        });
      const key = `${'d'.repeat(40)}:${version}`;
      if (game)
        await put('lantern-nds', 2, () => {}, (tx) => {
          tx.objectStore('files').put(new Uint8Array(4), [key, '@pack-data.json']);
          tx.objectStore('imports').put({ key, romSha1: 'd'.repeat(40), romName: 'Platinum', importerVersion: version, files: 1, bytes: 4, importedAt: new Date(0).toISOString() });
        });
      if (save) await put('lantern-nds-saves', 1, (db) => db.createObjectStore('saves'), (tx) => tx.objectStore('saves').put('{"a save":1}', 'main'));
    },
    { ...what, version: IMPORTER_VERSION },
  );

test('a player with a save and no game any more is welcomed back, at every visit, without the pitch', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  await expect(page.locator('.rom-pitch')).toBeVisible();
  // Looking for a save makes no database.
  expect(await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).not.toContain('lantern-nds-saves');
  await keep(page, { save: true });
  await page.evaluate(() => localStorage.setItem('lantern-nds:error-reports', 'true'));
  for (let visit = 0; visit < 2; visit++) {
    await page.reload();
    await expect(page.locator('#rom-notice .os-banner.info')).toContainText('Welcome back! Your save is safe. Add your ROM again to go on.');
    await expect(page.locator('#drop')).toContainText('Add your Pokémon Platinum ROM again');
    await expect(page.locator('.rom-pitch')).toBeHidden();
    await expect(page.locator('#johto')).toContainText('With your HeartGold or SoulSilver ROM');
    await expect(page.locator('#johto .johto-facts')).toBeHidden();
    await expect(page.locator('.rom-foot')).toContainText('Error reports are on.');
  }
});

test('a save without its game can be exported from the page', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  const exportSave = page.locator('#rom-notice').getByRole('button', { name: 'Export save' });
  await expect(page.locator('#picker')).toBeVisible();
  await expect(exportSave).toHaveCount(0);
  await keep(page, { save: true });
  await page.reload();
  await expectFits(page, false);
  const [download] = await Promise.all([page.waitForEvent('download'), exportSave.click()]);
  expect(download.suggestedFilename()).toMatch(/\.json$/);
  expect(readFileSync(await download.path(), 'utf8')).toBe('{"a save":1}');
});

test('Back to the game: while one is stored, and gone when an import that failed took it', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  const back = page.getByRole('button', { name: 'Back to the game' });
  await expect(page.locator('#picker')).toBeVisible();
  await expect(back).toBeHidden();
  await keep(page, { game: true });
  await page.goto('/?reimport');
  await expect(back).toBeVisible();
  await expect(page.locator('#rom-notice .os-banner.info')).toContainText('Add your ROM again.');
  await expect(page.locator('#rom-notice .os-banner.info')).toContainText('your save is safe');
  await page.locator('#rom-input').setInputFiles(file('504b0304', 4096));
  await expect(page.locator('#picker-error')).toContainText('Unpack it first');
  await expect(back).toBeVisible();
  // The new import had begun to take the old one's place.
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#importing')).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('lantern-nds');
        open.onsuccess = () => {
          const tx = open.result.transaction('imports', 'readwrite');
          tx.objectStore('imports').clear();
          tx.oncomplete = () => (open.result.close(), resolve());
        };
      }),
  );
  await sendImport(page, 0, { type: 'error', reason: 'other', heading: 'Not enough storage.', message: 'Free some space.' });
  await expect(page.locator('#picker-error')).toContainText('Not enough storage.');
  await expect(back).toBeHidden();
});

test('a very wide screen shows the page at one and a half', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'a wide screen');
  await page.goto('/');
  await expect(page.locator('#picker')).toBeVisible();
  const width = async () => (await page.locator('.rom-win').boundingBox())!.width;
  await page.setViewportSize({ width: 1920, height: 1080 });
  const usual = await width();
  await page.setViewportSize({ width: 3440, height: 1440 });
  await expect.poll(width).toBeCloseTo(usual * 1.5, 0);
  await expectFits(page, true);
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
  await importProgress(page, 0, 'pictures', 1 / 2);
  await expect(page.locator('#picker')).toBeVisible();
  await expect(page.locator('#johto #addon-progress')).toHaveAttribute('aria-valuenow', '50');
  await expect(page.locator('#rom-input')).toBeFocused();
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await expect(page.locator('#importing')).toBeVisible();
  await expect(page.locator('#import-stage')).toHaveText('Waiting for your Johto ROM to finish.');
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

test('a HeartGold or SoulSilver we do not support is refused in both places, without an import', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  await page.locator('#rom-input').setInputFiles(fakeRom('IPGJ'));
  await expect(page.locator('#picker-error')).toContainText('SoulSilver is not supported yet');
  await page.locator('#addon-input').setInputFiles(fakeRom('IPKF'));
  await expect(page.locator('#addon-error')).toContainText('US, German, Italian or Spanish');
  await expect(page.locator('#addon-error')).toBeInViewport();
  await expect(page.locator('#picker-error')).toBeHidden();
  expect(await fakeImports(page)).toEqual([]);
  // One that Johto takes, given as the game: it goes to its place, as a HeartGold does.
  await page.locator('#rom-input').setInputFiles(fakeRom('IPGE'));
  await expect(page.locator('#picker-note')).toContainText('goes to Johto. Now add Pokémon Platinum');
  await expect.poll(() => fakeImports(page)).toEqual([{ name: 'soulsilver.nds', addon: true }]);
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
  const lit = () =>
    page.evaluate(() => {
      document.body.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
      return document.querySelector('#johto-add')!.classList.contains('over');
    });
  await expect.poll(lit).toBe(true);
  await dropOn(page, 'body', [fakeRom('IPKE')]);
  await expect(page.locator('#addon-stage')).toContainText('Waiting for Pokémon Platinum');
});

test('the drop light goes out when a drag ends or leaves the page, also after a part of the page was drawn anew under it', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  /** One drag event; whether the light is on right after it. */
  const drag = (type: string, on: string, to: string | null = null) =>
    page.evaluate(
      ([type, on, to]) => {
        document.querySelector(on)!.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: new DataTransfer(), relatedTarget: to === null ? null : document.querySelector(to) }));
        return document.querySelector('#drop')!.classList.contains('over');
      },
      [type, on, to] as const,
    );
  const drop = page.locator('#drop');
  await expect(drop).toBeVisible();
  await drag('dragenter', 'body');
  // Asked with each event: the light goes out by itself 800 ms after the last one, and a busy machine looks later than that.
  await expect.poll(() => drag('dragover', 'body')).toBe(true);
  // Onto a part that is gone when the file leaves: it gets a dragenter and no dragleave.
  await drag('dragenter', '#drop', 'body');
  await drag('dragleave', 'body', '#drop');
  expect(await drag('dragover', '#drop')).toBe(true);
  await drag('dragenter', 'body');
  await drag('dragleave', 'body');
  await expect(drop).not.toHaveClass(/over/);
  // Ended without a word (Escape, another window).
  expect(await drag('dragenter', 'body')).toBe(true);
  await expect(drop).not.toHaveClass(/over/);
});

test('a refused HeartGold ROM: the reason in Johto\'s place, the game is ready all the same, and another file can be tried', async ({ page }) => {
  await fakeImportWorker(page);
  await page.goto('/');
  await page.locator('#rom-input').setInputFiles(fakeRom());
  await importDone(page, 0);
  await page.locator('#addon-input').setInputFiles(fakeRom('IPKE'));
  await expect(start(page)).toHaveAttribute('aria-disabled', 'true');
  await sendImport(page, 1, { type: 'error', reason: 'other', message: 'This is not an untouched dump.', details: '1'.repeat(40) });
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

test('in German: both places, and which versions Johto takes', async ({ browser }, info) => {
  const context = await browser.newContext({ locale: 'de-DE', viewport: info.project.use.viewport ?? { width: 360, height: 740 } });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('#drop')).toContainText('Füge dein Pokémon-Platin-ROM hinzu');
  await expect(page.locator('#johto')).toContainText('Weiter nach Johto');
  await expect(page.locator('#johto')).toContainText('SoulSilver');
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
