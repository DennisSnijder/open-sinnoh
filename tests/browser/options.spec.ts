/**
 * One OPTIONS screen, on the fixture pack at desktop (1280×720) and phone (390×844):
 * the same screen opens from the title's Options window and from the start menu in the game, with the four
 * sections (GAME, DEVICE, DATA, PRIVACY) and the same settings on each; what does not work where it is open is
 * listed muted with a reason. The settings button is gone. Structure only: no pixels (ui-gallery.spec.ts
 * checks the design system's contrast, touch targets and whole pixels).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ACTIONS } from '../../packages/app/src/controls.ts';
import { fileChooser, inWebKit } from './engine.ts';
import { fastOpening, fastTitle, skipSetup } from './intro.ts';
import { saveGame } from './save.ts';

const SECTIONS = ['game', 'device', 'controls', 'data', 'privacy'];
const board = (page: Page) => page.locator('[data-screen="options"]');
const row = (page: Page, id: string) => board(page).locator(`[data-setting="${id}"]`);

/** A page of the screen; the screen is drawn again after each change, so a click that lands mid-redraw is taken again. */
async function openSection(page: Page, id: string): Promise<void> {
  const tab = board(page).locator(`[role="tab"][data-section="${id}"]`);
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 1500 });
  }).toPass();
}

/** CONTROLS with its bindings listed: on a touch screen without a key or a pad one row stands for them. */
async function openControls(page: Page): Promise<void> {
  await openSection(page, 'controls');
  const show = row(page, 'bindings').locator('.options-value');
  if (await show.count()) await show.click();
  await expect(row(page, 'bind/a')).toBeVisible();
}

/** Each page's rows (setting id, muted), reading the pages in tab order. */
async function pages(page: Page): Promise<{ tabs: (string | null)[]; rows: Record<string, [string, boolean][]> }> {
  const tabs = await board(page).locator('[role="tab"]').evaluateAll((t) => t.map((e) => e.getAttribute('data-section')));
  const rows: Record<string, [string, boolean][]> = {};
  for (const id of tabs) {
    await openSection(page, id!);
    rows[id!] = await board(page).locator('[data-setting]').evaluateAll((r) => r.map((e) => [e.getAttribute('data-setting')!, e.getAttribute('aria-disabled') === 'true'] as [string, boolean]));
  }
  return { tabs, rows };
}

/** The title (already loading) to its main menu. */
async function toMenu(page: Page): Promise<void> {
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title');
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await page.locator('#title').click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'menu');
}

/** To the title's main menu, then its Options window. */
async function fromTitle(page: Page): Promise<void> {
  // The device has answered the first-run setup (onboarding.spec.ts tests it).
  await skipSetup(page);
  await fastTitle(page);
  await page.goto('/?packs=fixture&title');
  await toMenu(page);
  await page.locator('.tm-options').click();
  await expect(page.getByRole('dialog', { name: 'Options' })).toBeVisible();
  await expect(board(page)).toBeVisible();
}

/** The game on its idle field (wall clock). */
async function toField(page: Page): Promise<void> {
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 60_000 });
  await page.keyboard.press('KeyZ');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
}

/** The start menu's OPTIONS entry. */
async function openOptions(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Start menu', exact: true }).click();
  await page.locator('[data-screen="start-menu"] [data-entry="options"]').click();
  await expect(board(page)).toBeVisible();
}

/** Every row is the system's row size (40 px d-pad, 44 px on a phone) and spans its group (a column in a wide window). */
async function rowsFitTheList(page: Page): Promise<void> {
  // The window's opening animation moves it: measure once it has run.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
  // Measured until it holds: in some runs the list is still redrawing just after it opens (the error reports row measured
  // 0 px tall in 3 of 16), which settles on its own.
  const measure = () =>
    board(page).evaluate((root) => {
      const min = document.documentElement.dataset.density === 'touch' ? 44 : 40;
      return [...root.querySelectorAll('.options-row')].map((e) => {
        const b = e.getBoundingClientRect();
        const g = e.closest('.options-group')!.getBoundingClientRect();
        return { size: b.height >= min - 0.5, full: Math.abs(b.left - g.left) < 1 && Math.abs(b.right - g.right) < 1 };
      });
    });
  await expect.poll(async () => (await measure()).length).toBeGreaterThan(0);
  await expect.poll(async () => (await measure()).every((row) => row.size && row.full)).toBe(true);
}

test('the title and the game open the same Options screen: five sections, the same settings', async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  // From the title.
  await fromTitle(page);
  const title = await pages(page);
  expect(title.tabs).toEqual(SECTIONS);
  // Kept-in-the-save options and the mods are listed, muted, with the reason as the description.
  const muted = (p: typeof title) => Object.values(p.rows).flatMap((r) => r.filter(([, off]) => off).map(([id]) => id));
  expect(muted(title)).toEqual(['sound', 'battleScene', 'battleStyle', 'buttonMode', 'frame', 'followerTalk', 'cheats', 'photo', 'character', 'mod/demo-mod']);
  await board(page).locator('[role="tab"][data-section="game"]').click();
  await expect(board(page).locator('[data-setting="textSpeed"] .options-label')).toHaveText('Text pace');
  await expect(board(page).locator('[data-setting="battleScene"] .options-label')).toHaveText('Effects');
  await board(page).locator('[data-setting="frame"] .options-label').click();
  await expect(board(page).locator('.options-desc')).toContainText('Kept in your save');
  // No save: there is no value to show.
  await expect(row(page, 'frame').locator('.options-none')).toHaveText('–');
  // What needs HeartGold says so.
  await row(page, 'followerTalk').locator('.options-label').click();
  await expect(board(page).locator('.options-desc')).toContainText('SoulSilver ROM');
  // Text speed is a device option: it works at the title (and is kept for the game).
  await board(page).locator('[data-setting="textSpeed"] .options-value').nth(2).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lantern-nds:options') ?? '{}').textSpeed)).toBe(2);
  await rowsFitTheList(page);
  // The DEVICE list scrolls inside the window; Back closes.
  await board(page).locator('[role="tab"][data-section="device"]').click();
  await expect(board(page).locator('.options-rows')).toHaveAttribute('data-scrolls', '');
  await board(page).locator('.options-close').click();
  await expect(page.getByRole('dialog', { name: 'Options' })).toHaveCount(0);
  await expect(page.locator('.tm-window')).toHaveCount(2);

  // From the game: the same sections and rows, nothing muted but the title-only reasons.
  await toField(page);
  await openOptions(page);
  const game = await pages(page);
  expect(game.tabs).toEqual(SECTIONS);
  const phone = info.project.name === 'phone';
  const listed = (p: typeof title, id: string) => p.rows[id]!.map(([row]) => row);
  for (const id of SECTIONS.filter((id) => id !== 'controls' || !phone)) expect(listed(game, id), id).toEqual(listed(title, id));
  // A phone's bindings are one row until a key is pressed, as `toField` did.
  if (phone) expect(listed(title, 'controls')).toEqual(['autoRun', 'itemWheel', 'bindings']);
  expect(listed(game, 'controls')).toEqual(['autoRun', 'itemWheel', ...ACTIONS.map((a) => `bind/${a.id}`), 'padLayout', 'deadZone', 'resetControls']);
  expect(muted(game)).toEqual(['followerTalk', 'character']);
  // The phone rows are listed where the device has the feature: haptics (not in Safari), fullscreen (not on an iPhone) and keep-screen-on, haptics and the touch controls' size and opacity on a touch screen, where the group comes first.
  const touch = ['controlSize', 'controlOpacity'];
  const missing = inWebKit(page) ? ['haptics', ...(phone ? ['fullscreen'] : [])] : [];
  expect(title.rows.device!.map(([id]) => id)).toEqual([...(phone ? [...touch, 'haptics'] : []), 'zoom', ...(phone ? ['renderScale'] : []), 'visualStyle', 'menuStyle', 'angledCamera', 'roomCamera', 'reduceMotion', 'reduceFlashing', 'fullscreen', 'keepAwake', 'photo', 'volume', 'mute', 'speed', 'character', 'theme', 'uiFrame'].filter((id) => !missing.includes(id)));
  // Installing a mod from a folder is offered where the browser picks folders (not on a phone).
  expect(title.rows.data!.map(([id]) => id)).toEqual(['exportSave', 'importSave', 'suspend', 'installMod', ...(info.project.name === 'phone' ? [] : ['installModFolder']), 'mod/demo-mod']);
  // The QoL additions (OpenSinnoh): GAME after the DS's six, CONTROLS before the bindings.
  expect(title.rows.game!.map(([id]) => id)).toEqual(['textSpeed', 'sound', 'battleScene', 'battleStyle', 'buttonMode', 'frame', 'followers', 'followerStyle', 'followerTalk', 'repelPrompt', 'statView', 'summaryRename', 'dexNameSearch', 'spiritombVendors', 'objective', 'tradeEvolution', 'fieldHms', 'forgetHms', 'catchExp', 'expAll', 'levelCap', 'autoLowercase', 'introSkip', 'cheats']);
  expect(title.rows.controls!.slice(0, 2).map(([id]) => id)).toEqual(['autoRun', 'itemWheel']);
  await board(page).locator('[role="tab"][data-section="game"]').click();
  await rowsFitTheList(page);
  // Export without a save says so in the description window.
  await board(page).locator('[role="tab"][data-section="data"]').click();
  await board(page).locator('[data-setting="exportSave"] .options-value').click();
  await expect(board(page).locator('.options-desc')).toContainText('Save first');
  // The settings button is gone: Options is the start menu's entry.
  await expect(page.locator('#menu-button, dialog#menu')).toHaveCount(0);
  await board(page).locator('.options-close').click();
  await expect(board(page)).toBeHidden();
  expect(errors, info.project.name).toEqual([]);
});

test('a save file imported at the title is what CONTINUE loads', async ({ page }, info) => {
  test.setTimeout(120_000);
  // Save in the game and export the file; rename the player in it.
  await toField(page);
  await saveGame(page);
  await openOptions(page);
  await board(page).locator('[role="tab"][data-section="data"]').click();
  const [download] = await Promise.all([page.waitForEvent('download'), board(page).locator('[data-setting="exportSave"] .options-value').click()]);
  const file = info.outputPath('save.json');
  await download.saveAs(file);
  const save = JSON.parse(readFileSync(file, 'utf8')) as { state: { names: { player: string } } };
  save.state.names.player = 'Zed';
  writeFileSync(file, JSON.stringify(save));

  // At the title: DATA > IMPORT SAVE opens the file dialog; the page restarts and CONTINUE shows the file's player.
  await fromTitle(page);
  await board(page).locator('[role="tab"][data-section="data"]').click();
  // The question is the system's confirm dialog (it opens on the safe answer), never a browser dialog.
  page.on('dialog', (d) => {
    throw new Error(`a browser dialog: ${d.message()}`);
  });
  const [chooser] = await Promise.all([fileChooser(page), board(page).locator('[data-setting="importSave"] .options-value').click()]);
  await chooser.setFiles(file);
  await expect(board(page).locator('.options-question [role="alertdialog"]')).toContainText('Replace your saved game');
  await expect(board(page).locator('.options-question [aria-current="true"]')).toHaveText('Keep it');
  await board(page).locator('[data-tap="settings:answer:yes"]').click();
  await toMenu(page);
  await expect(page.locator('.tm-continue')).toContainText('Zed');
});

// ---- Options › Controls: keyboard and gamepad bindings (packages/app/src/controls.ts) ----

const bindButton = (page: Page, action: string) => board(page).locator(`[data-setting="bind/${action}"] .options-value`);
/** A on the row, and the binding waits for a key (a key pressed before it is the game's). */
async function arm(page: Page, action: string): Promise<void> {
  await bindButton(page, action).click();
  await expect(bindButton(page, action)).toHaveText('PRESS A KEY OR BUTTON');
}
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('lantern-nds:controls') ?? 'null') as { keys: Record<string, string[]>; pad: Record<string, string | null>; raw: Record<string, string | null>; layout: string; deadZone: number } | null);

/** A gamepad the page can press: `window.__pad`. Without a mapping it is a pad with no standard layout; 'standard' has one. */
async function fakePad(page: Page, mapping = '', id = 'Test pad'): Promise<void> {
  await page.addInitScript(({ m, id }) => {
    const pad = { id, index: 0, connected: true, mapping: m, buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })), axes: [0, 0, 0, 0] };
    (window as unknown as { __pad: unknown }).__pad = pad;
    navigator.getGamepads = () => [(window as unknown as { __pad: Gamepad | null }).__pad] as unknown as Gamepad[];
  }, { m: mapping, id });
}
const padButton = (page: Page, button: number, down: boolean) => page.evaluate(({ b, d }) => void ((window as unknown as { __pad: { buttons: { pressed: boolean }[] } }).__pad.buttons[b]!.pressed = d), { b: button, d: down });

test('Controls: keys are bound by pressing them, a taken key swaps, it persists and resets', async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fromTitle(page);
  await openControls(page);
  await expect(bindButton(page, 'a')).toHaveText('Z, J, Space · Bottom button');
  await expect(bindButton(page, 'fast')).toHaveText('Tab · Right trigger');

  // A, then the key: the key is A's only key.
  await arm(page, 'a');
  await expect(bindButton(page, 'a')).toHaveText('PRESS A KEY OR BUTTON');
  await expect(board(page).locator('.options-desc')).toContainText('Escape, or its own button, keeps it');
  await page.screenshot({ path: `test-artifacts/a11y/controls-binding-${info.project.name}.png` });
  await page.keyboard.press('KeyG');
  await expect(bindButton(page, 'a')).toHaveText('G · Bottom button');
  await expect(board(page).locator('.options-desc')).toContainText('A is now G.');
  expect((await stored(page))!.keys.a).toEqual(['KeyG']);

  // Escape cancels and binds nothing; a key the game uses (the fast-forward toggle) is refused with the reason.
  await arm(page, 'b');
  await page.keyboard.press('Escape');
  await expect(bindButton(page, 'b')).toHaveText('X, K · Right button');
  await arm(page, 'b');
  await page.keyboard.press('Backquote');
  await expect(board(page).locator('.options-desc')).toContainText('cannot be bound');
  await expect(bindButton(page, 'b')).toHaveText('X, K · Right button');

  // START takes G, which A has: they swap, and the strip says so.
  await arm(page, 'start');
  await page.keyboard.press('KeyG');
  await expect(board(page).locator('.options-desc')).toContainText('Swapped with A: it now uses Enter');
  await expect(bindButton(page, 'start')).toHaveText('G · Start');
  await expect(bindButton(page, 'a')).toHaveText('Enter · Bottom button');

  // Kept on this device across a reload, and reset to the defaults.
  await page.reload();
  await toMenu(page);
  await page.locator('.tm-options').click();
  await openControls(page);
  await expect(bindButton(page, 'start')).toHaveText('G · Start');
  await row(page, 'resetControls').locator('.options-value').click();
  await expect(board(page).locator('.options-question [aria-current="true"]')).toHaveText('Keep mine');
  // What is lost is a line of its own, and part of what the dialog is described by.
  const loss = board(page).locator('.options-question .loss');
  await expect(loss).toHaveText('Your own are lost.');
  expect((await board(page).locator('.options-question [role="alertdialog"]').getAttribute('aria-describedby'))!.split(' ')).toContain(await loss.getAttribute('id'));
  await board(page).locator('[data-tap="settings:answer:yes"]').click();
  await expect(bindButton(page, 'start')).toHaveText('Enter · Start');
  await expect(bindButton(page, 'a')).toHaveText('Z, J, Space · Bottom button');
  expect((await stored(page))!.keys.start).toEqual(['Enter']);
  expect(errors).toEqual([]);
});

test('Reduce flashing follows the system until chosen, then keeps the choice on this device', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fromTitle(page);
  await board(page).locator('[role="tab"][data-section="device"]').click();
  const row = board(page).locator('[data-setting="reduceFlashing"]');
  await expect(row.locator('[role="switch"]')).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => localStorage.getItem('lantern-nds:reduce-flashing'))).toBeNull();
  await row.locator('[role="switch"]').click();
  await expect(row.locator('[role="switch"]')).toHaveAttribute('aria-checked', 'false');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lantern-nds:reduce-flashing'))).toBe('false');
  // The choice stays, whatever the system says.
  await page.reload();
  await toMenu(page);
  await page.locator('.tm-options').click();
  await board(page).locator('[role="tab"][data-section="device"]').click();
  await expect(board(page).locator('[data-setting="reduceFlashing"] [role="switch"]')).toHaveAttribute('aria-checked', 'false');
});

test('Reduce motion: the player can ask for it where the system does not, kept on this device', async ({ page }) => {
  await fromTitle(page);
  await openSection(page, 'device');
  const asked = () => page.evaluate(() => document.documentElement.dataset.motion ?? null);
  expect(await asked()).toBeNull();
  await row(page, 'reduceMotion').locator('.options-value').nth(1).click();
  await expect.poll(asked).toBe('reduce');
  // The menu's pointer rests, as it does when the system asks.
  await page.reload();
  await toMenu(page);
  expect(await asked()).toBe('reduce');
  await page.locator('.tm-options').click();
  await openSection(page, 'device');
  await expect(row(page, 'reduceMotion').locator('.options-value').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await row(page, 'reduceMotion').locator('.options-value').nth(0).click();
  await expect.poll(asked).toBeNull();
});

test('Options comes back to the page and row it was left on, and each page to its own row', async ({ page }) => {
  await fromTitle(page);
  await openSection(page, 'device');
  await row(page, 'theme').locator('.options-label').click();
  await expect(row(page, 'theme')).toHaveClass(/is-cursor/);
  await openSection(page, 'game');
  await row(page, 'objective').locator('.options-label').click();
  await page.keyboard.press('KeyE');
  await expect(row(page, 'theme')).toHaveClass(/is-cursor/);
  await expect(row(page, 'theme')).toBeInViewport({ ratio: 1 });
  await board(page).locator('.options-close').click();
  await expect(board(page)).toHaveCount(0);
  await page.locator('.tm-options').click();
  await expect(row(page, 'theme')).toHaveClass(/is-cursor/);
  await expect(row(page, 'theme')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('KeyQ');
  await expect(row(page, 'objective')).toHaveClass(/is-cursor/);
});

test('the title shows the options kept in the save behind CONTINUE', async ({ page }) => {
  test.setTimeout(120_000);
  await toField(page);
  await page.evaluate(() => Object.assign(window.openSinnohApp!.game.state.options, { battleStyle: 1, frame: 2 }));
  await saveGame(page);
  await fromTitle(page);
  await openSection(page, 'game');
  await expect(row(page, 'battleStyle').locator('[aria-pressed="true"]')).toHaveText(await row(page, 'battleStyle').locator('.options-value').nth(1).innerText());
  await expect(row(page, 'frame').locator('.options-value')).toHaveText(/3$/);
  await expect(row(page, 'frame')).toHaveAttribute('aria-disabled', 'true');
});

test('a slider follows the finger or the mouse along its cells', async ({ page }, info) => {
  await fromTitle(page);
  await openSection(page, 'device');
  const cells = row(page, 'volume').locator('.os-sld .cells');
  await cells.scrollIntoViewIfNeeded();
  const volume = () => row(page, 'volume').getByRole('slider').getAttribute('aria-valuenow');
  const at = (await cells.boundingBox())!;
  const y = at.y + at.height / 2;
  const x = (share: number) => at.x + at.width * share;
  if (info.project.name === 'phone' && !inWebKit(page)) {
    const touch = await page.context().newCDPSession(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', share?: number) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: share === undefined ? [] : [{ x: x(share), y }] });
    await send('touchStart', 0.75);
    for (const share of [0.65, 0.5, 0.35]) await send('touchMove', share);
    await expect.poll(volume).toBe('40');
    await send('touchMove', 0.95);
    await expect.poll(volume).toBe('100');
    await send('touchEnd');
  } else {
    await page.mouse.move(x(0.75), y);
    await page.mouse.down();
    await page.mouse.move(x(0.35), y, { steps: 6 });
    await expect.poll(volume).toBe('40');
    await page.mouse.move(x(0.95), y, { steps: 6 });
    await expect.poll(volume).toBe('100');
    await page.mouse.up();
  }
  // Let go: it stays, and the pointer moves nothing more.
  await page.mouse.move(x(0.2), y);
  await page.waitForTimeout(200);
  expect(await volume()).toBe('100');
});

test('Controls: a bad stored entry falls back to its default with a warning', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()));
  await page.addInitScript(() => localStorage.setItem('lantern-nds:controls', JSON.stringify({ keys: { a: ['KeyG'], b: 'nope' }, deadZone: 3 })));
  await fromTitle(page);
  await openControls(page);
  await expect(bindButton(page, 'a')).toHaveText('G · Bottom button');
  await expect(bindButton(page, 'b')).toHaveText('X, K · Right button');
  expect(warnings.filter((w) => w.startsWith('controls:')).length).toBe(2);
});

test('Controls: the CONTROLLER row forces a layout, and it persists until DEFAULT CONTROLS', async ({ page }) => {
  test.setTimeout(120_000);
  await fakePad(page, 'standard', 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)');
  await fromTitle(page);
  await openControls(page);
  await expect(bindButton(page, 'a')).toHaveText('Z, J, Space · A');
  const layout = board(page).locator('[data-setting="padLayout"]');
  await expect(layout.locator('.options-value')).toHaveText('AUTO');
  await layout.locator('.options-step').last().click(); // XBOX
  await layout.locator('.options-step').last().click(); // PLAYSTATION
  await expect(layout.locator('.options-value')).toHaveText('PLAYSTATION');
  await expect(bindButton(page, 'a')).toHaveText('Z, J, Space · Cross');
  await layout.locator('.options-step').last().click(); // NINTENDO
  await expect(layout.locator('.options-value')).toHaveText('NINTENDO');
  await expect(bindButton(page, 'b')).toHaveText('X, K · B');
  await expect.poll(async () => (await stored(page))?.layout).toBe('nintendo');
  expect((await stored(page))!.pad.a).toBeNull();

  await page.reload();
  await fromTitle(page);
  await openControls(page);
  await expect(board(page).locator('[data-setting="padLayout"] .options-value')).toHaveText('NINTENDO');
  await row(page, 'resetControls').locator('.options-value').click();
  await expect(board(page).locator('.options-question [aria-current="true"]')).toHaveText('Keep mine');
  await board(page).locator('[data-tap="settings:answer:yes"]').click();
  await expect(board(page).locator('[data-setting="padLayout"] .options-value')).toHaveText('AUTO');
});

test('Controls: a stored positional table from before layouts is the pad\'s own defaults', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lantern-nds:controls', JSON.stringify({ pad: { up: 'b12', down: 'b13', left: 'b14', right: 'b15', a: 'b1', b: 'b0', x: 'b3', y: 'b2', l: 'b4', r: 'b5', start: 'b9', select: 'b8', fast: 'b7', poketch: 'b6' } })));
  await fakePad(page, 'standard');
  await fromTitle(page);
  await openControls(page);
  await expect(bindButton(page, 'a')).toHaveText('Z, J, Space · Bottom button');
});

test('Controls: a pad without a standard layout is bound by its raw buttons, and the game reads them', async ({ page }) => {
  test.setTimeout(120_000);
  await fakePad(page);
  await fromTitle(page);
  await openControls(page);
  // Such a pad runs on a guess, shown as its raw buttons, so a player with only the pad gets this far.
  await expect(bindButton(page, 'a')).toHaveText('Z, J, Space · Button 0');
  await arm(page, 'a');
  await padButton(page, 10, true);
  await expect(bindButton(page, 'a')).toHaveText('Z, J, Space · Button 10');
  await padButton(page, 10, false);
  // A taken button swaps, also by index.
  await arm(page, 'b');
  await padButton(page, 10, true);
  await expect(board(page).locator('.options-desc')).toContainText('Swapped with A: it now uses Button 1');
  await padButton(page, 10, false);
  const s = (await stored(page))!;
  expect([s.raw.a, s.raw.b, s.raw.up]).toEqual(['b1', 'b10', 'a1-']);
  // The standard table is untouched.
  expect(s.pad.a).toBeNull();

  // Bind A to raw button 11, then in the game that button advances the message (Z does too).
  await arm(page, 'a');
  await padButton(page, 11, true);
  await expect(bindButton(page, 'a')).toHaveText('Z, J, Space · Button 11');
  await padButton(page, 11, false);
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await padButton(page, 11, true);
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
  await padButton(page, 11, false);
});

test('Controls: a pad with a layout binds by standard index, and the stick dead zone is a setting', async ({ page }) => {
  await fakePad(page, 'standard');
  await fromTitle(page);
  await openControls(page);
  await arm(page, 'a');
  await padButton(page, 3, true);
  await expect(bindButton(page, 'a')).toHaveText('Z, J, Space · Top button');
  await padButton(page, 3, false);
  // Y had the top button: they swapped.
  await expect(bindButton(page, 'y')).toHaveText('V · Bottom button');
  expect((await stored(page))!.pad.a).toBe('b3');
  // Eight cells for the steps from 10 to 90: the seventh is 80.
  await expect(row(page, 'deadZone').locator('.cell')).toHaveCount(8);
  await row(page, 'deadZone').locator('.cell').nth(6).click();
  await expect.poll(async () => (await stored(page))?.deadZone).toBe(80);
});

test('Controls: a rebound key plays the game, and the old keys do not', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    if (!localStorage.getItem('lantern-nds:controls')) localStorage.setItem('lantern-nds:controls', JSON.stringify({ keys: { a: ['KeyG'] } }));
  });
  await fastOpening(page);
  await page.goto('/?packs=fixture');
  await page.waitForFunction(() => window.openSinnohApp?.game.scripts.view().message?.waitingForInput === true, undefined, { timeout: 20_000 });
  await page.keyboard.press('KeyZ');
  await page.keyboard.press('KeyJ');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.openSinnohApp!.game.scripts.view().message?.waitingForInput)).toBe(true);
  await page.keyboard.press('KeyG');
  await page.waitForFunction(() => window.openSinnohApp!.game.canSave() && !window.openSinnohApp!.game.scripts.running());
});
