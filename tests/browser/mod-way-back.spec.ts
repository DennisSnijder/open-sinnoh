/**
 * The way back from a mod (no ROM: the demo, whose mods are remembered as the imported game's are): a mod that does not
 * load beside a good one, what a mod kept coming back with it, CONTINUE's question before a save loses some of it, the copy from before, and
 * "Start without mods" when a mod stops the start, the title or the field. The save is read back from the browser's
 * storage at each step.
 */
import { expect, test, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { readPackFolder, type PackData } from '@opensinnoh/core';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { ENGINE_VERSION } from '@opensinnoh/game';
import { DEMO, newSave } from './demo-save.ts';
import { fileChooser } from './engine.ts';
import { fastTitle, press, skipSetup } from './intro.ts';
import { openOptionsData, saveGame, sheetIn } from './save.ts';

const SHOTS = process.env.OPENSINNOH_WAY_BACK_SHOTS ?? 'test-artifacts/mod-way-back';
const demo = DEMO.registries as Record<string, { id: string }[]>;

/** A mod for the demo from its files. */
/** A mod's files as text, by path. */
function texts(id: string, name: string, files: Record<string, unknown> = {}, version = '1.0.0'): Record<string, string> {
  const manifest = { id, name, version, engine: '^1.0.0', base: 'demo', dependencies: { demo: '^0.1.0' }, loadAfter: ['demo'] };
  const out: Record<string, string> = { 'pack.json': JSON.stringify(manifest) };
  for (const [path, v] of Object.entries(files)) out[path] = typeof v === 'string' ? v : JSON.stringify(v);
  return out;
}
const mod = (id: string, name: string, files?: Record<string, unknown>, version?: string): PackData => {
  const all = texts(id, name, files, version);
  return readPackFolder((p) => all[p], id);
};
/** A mod whose one flag is saved. */
const flagMod = (id: string, name: string, version?: string) => mod(id, name, { 'data.json': { flags: [{ id: `${id}:FLAG_LIT`, initial: false, scope: 'saved' }] } }, version);

/** With these mods in it, and what they kept. */
function withMods(save: SaveEnvelope, mods: PackData[], flags: string[]): SaveEnvelope {
  const s = structuredClone(save);
  s.state.packs.push(...mods.map((m) => ({ id: m.manifest.id, version: m.manifest.version })));
  for (const f of flags) s.state.flags[f as never] = true as never;
  return s;
}

/** The browser as a player has it: the save, the mods installed and those that are on. Leaves it on the demo's title. */
async function open(page: Page, o: { save: SaveEnvelope; mods?: PackData[]; files?: Record<string, string>; on?: string[] }): Promise<void> {
  await skipSetup(page);
  await fastTitle(page);
  await page.goto('/');
  await install(page, o.mods ?? [], o.files);
  await page.evaluate(
    ([json, on]) =>
      new Promise<void>((resolve, reject) => {
        localStorage.setItem('lantern-nds:mods:demo', on);
        const db = indexedDB.open('lantern-nds-saves', 1);
        db.onupgradeneeded = () => db.result.createObjectStore('saves');
        db.onerror = () => reject(db.error);
        db.onsuccess = () => {
          const tx = db.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(json, 'main:demo');
          tx.oncomplete = () => (db.result.close(), resolve());
        };
      }),
    [JSON.stringify(o.save), JSON.stringify(o.on ?? [])] as const,
  );
  await page.goto('/?demo');
}
/** Installed as an older OpenSinnoh took it: put in the mods' database with no check. */
const install = (page: Page, mods: PackData[], files: Record<string, string> = {}) =>
  page.evaluate(
    async ([json, files]) => {
      const source = (await new Function('return import("/__test/pack-source.js")')()) as typeof import('../../packages/app/src/pack-source.ts');
      const installed = await source.installedMods(async () => [], []);
      for (const pack of JSON.parse(json) as PackData[]) await installed.installs.put({ pack, assets: new Map(Object.entries(files).map(([path, bytes]) => [path, new Uint8Array(bytes)])) });
    },
    [JSON.stringify(mods), Object.fromEntries(Object.entries(files).map(([path, text]) => [path, [...strToU8(text)]]))] as const,
  );
const slot = (page: Page, name: string): Promise<SaveEnvelope | null> =>
  page.evaluate(
    (name) =>
      new Promise((resolve, reject) => {
        const db = indexedDB.open('lantern-nds-saves', 1);
        db.onerror = () => reject(db.error);
        db.onsuccess = () => {
          const get = db.result.transaction('saves').objectStore('saves').get(name);
          get.onsuccess = () => (db.result.close(), resolve(get.result === undefined ? null : (JSON.parse(get.result as string) as SaveEnvelope)));
        };
      }),
    name,
  );
const on = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('lantern-nds:mods:demo') ?? '[]') as string[]);
async function menu(page: Page): Promise<void> {
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 30_000 });
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
  await press(page, 'Enter');
  await expect.poll(() => page.evaluate(() => window.openSinnohTitle?.phase)).toBe('menu');
  await expect(page.locator('.title-fade')).toHaveCSS('opacity', '0', { timeout: 30_000 });
}
const inField = (page: Page) => page.waitForFunction(() => !window.openSinnohTitle && window.openSinnohApp?.game.canSave() === true, undefined, { timeout: 30_000 });
const flags = (page: Page) => page.evaluate(() => Object.keys(window.openSinnohApp!.game.state.flags).filter((f) => f.endsWith(':FLAG_LIT')));
const question = (page: Page) => page.locator('.save-retry');
const options = (page: Page) => page.locator('[data-screen="options"]');
async function titleData(page: Page): Promise<void> {
  await page.locator('.tm-options').click();
  const tab = options(page).locator('[data-section="data"]');
  await expect(async () => {
    await tab.click({ timeout: 3000 });
    await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 1500 });
  }).toPass();
}
/** Runs a row's button, then answers YES. */
async function run(page: Page, setting: string, action?: string): Promise<void> {
  await options(page).locator(`[data-setting="${setting}"] .options-value`).click();
  if (action) {
    await sheetIn(page);
    await options(page).locator('.options-sheet-action', { hasText: action }).click();
  }
  await options(page).locator('[data-tap="settings:answer:yes"]').click();
}
/** Waits until what `act` does has opened the page again. */
async function reloads(page: Page, act: () => Promise<void>): Promise<void> {
  await Promise.all([page.waitForEvent('load'), act()]);
}
/** The dialog that just opened has come in. */
const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
async function shot(page: Page, name: string): Promise<void> {
  await expect(page.locator('#splash')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` });
}

test.describe.configure({ timeout: 180_000 });
let SAVE: SaveEnvelope;
test.beforeAll(async () => {
  SAVE = await newSave();
});

test('a broken mod beside a good one: the good one stays on, what the other kept waits in the save and is back once it is fixed, and the earlier save is kept', async ({ page }) => {
  const good = flagMod('good-quest', 'Good quest');
  const old = flagMod('old-quest', 'Old quest');
  const save = withMods(SAVE, [good, old], ['good-quest:FLAG_LIT', 'old-quest:FLAG_LIT']);
  const broken = structuredClone(old);
  broken.manifest.engine = '^0.1.0';
  await open(page, { save, mods: [good, broken], on: ['good-quest', 'old-quest'] });
  await menu(page);
  await expect(page.locator('.tm-status')).toHaveText(`The game opened without Old quest: it does not load (old-quest needs engine ^0.1.0, have ${ENGINE_VERSION}). Turn it on again in Options › Data once that is fixed. Still on: Good quest.`);
  expect(await on(page)).toEqual(['good-quest']);
  await shot(page, 'title-notice');

  // CONTINUE: nothing is lost, so nothing is asked. The next SAVE keeps the save as it was too.
  await press(page, 'Enter');
  await inField(page);
  expect(await flags(page)).toEqual(['good-quest:FLAG_LIT']);
  await saveGame(page, 'main:demo');
  await expect.poll(async () => (await slot(page, 'main:demo'))!.state.packs.map((p) => p.id)).toEqual(['demo', 'good-quest']);
  expect((await slot(page, 'main:demo'))!.state.modsOff).toMatchObject([{ id: 'old-quest', version: '1.0.0', flags: { 'old-quest:FLAG_LIT': true } }]);
  expect(await slot(page, 'before-mods:demo')).toEqual(save);

  // The mod is fixed and turned on again at the title: that changes the list only.
  const saved = await slot(page, 'main:demo');
  await page.goto('/');
  await install(page, [old]);
  await page.goto('/?demo');
  await menu(page);
  await titleData(page);
  await expect(options(page).locator('[data-setting="mod/old-quest"]')).toContainText('OFF');
  await shot(page, 'title-mods');
  await reloads(page, () => run(page, 'mod/old-quest', 'TURN ON'));
  await menu(page);
  expect(await on(page)).toEqual(['good-quest', 'old-quest']);
  expect(await slot(page, 'main:demo')).toEqual(saved);
  await press(page, 'Enter');
  await inField(page);
  expect((await flags(page)).sort()).toEqual(['good-quest:FLAG_LIT', 'old-quest:FLAG_LIT']);
  await page.goto('/?demo');
  await menu(page);

  // The earlier save: back as it was, and where the player was since (the place the tab kept, both flags) is the copy now.
  await titleData(page);
  const row = options(page).locator('[data-setting="earlierSave"]');
  await expect(row).toContainText('Earlier save');
  await expect(row.locator('.desc')).toContainText('With Good quest and Old quest.');
  await row.locator('.options-label').click();
  await shot(page, 'earlier-save');
  await reloads(page, () => run(page, 'earlierSave'));
  await menu(page);
  expect(await slot(page, 'main:demo')).toEqual(save);
  expect(Object.keys((await slot(page, 'before-mods:demo'))!.state.flags).sort()).toEqual(['good-quest:FLAG_LIT', 'old-quest:FLAG_LIT']);
  expect(await slot(page, 'suspend:demo')).toBeNull();
  await press(page, 'Enter');
  await inField(page);
  expect((await flags(page)).sort()).toEqual(['good-quest:FLAG_LIT', 'old-quest:FLAG_LIT']);
});

test('a version that lacks what the save has: CONTINUE asks, on its safe answer, and keeps the save as it was before it goes on', async ({ page }) => {
  const old = flagMod('old-quest', 'Old quest');
  const save = withMods(SAVE, [old], ['old-quest:FLAG_LIT']);
  await open(page, { save, mods: [mod('old-quest', 'Old quest', {}, '1.1.0')], on: ['old-quest'] });
  await menu(page);
  await press(page, 'Enter');
  await expect(question(page)).toContainText('Go on with this version of Old quest?');
  await expect(question(page)).toContainText('Your save holds 1 thing that has no place in this game now');
  await expect(question(page).getByRole('button', { name: 'Go back' })).toBeFocused();
  // A press beside the answers leaves the keys with them.
  await page.mouse.click(5, 5);
  await question(page).locator('h3').click();
  await expect(question(page).getByRole('button', { name: 'Go back' })).toBeFocused();
  await shot(page, 'continue-question');
  await page.keyboard.press('Enter');
  await expect(question(page)).toHaveCount(0);
  await expect(page.locator('.tm-status .os-banner.info')).toHaveText('Nothing was changed. Your save is as it was.');
  expect(await slot(page, 'main:demo')).toEqual(save);
  expect(await slot(page, 'before-mods:demo')).toBeNull();

  // Yes: the copy is there before the game goes on.
  await press(page, 'Enter');
  // The save is read before the question opens; an arrow pressed sooner reaches nothing.
  await expect(question(page).getByRole('button', { name: 'Go back' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(question(page).getByRole('button', { name: 'Go on' })).toBeFocused();
  await page.keyboard.press('Enter');
  await inField(page);
  expect(await slot(page, 'before-mods:demo')).toEqual(save);
  expect(await flags(page)).toEqual([]);
});

test('turning a mod off in the game and on again: what it kept is back, and the save from before stays as the copy', async ({ page }) => {
  const quest = flagMod('good-quest', 'Good quest');
  const save = withMods(SAVE, [quest], ['good-quest:FLAG_LIT']);
  await open(page, { save, mods: [quest], on: ['good-quest'] });
  await menu(page);
  await press(page, 'Enter');
  await inField(page);
  await openOptionsData(page);
  await run(page, 'mod/good-quest', 'TURN OFF');
  await expect(page.locator('.ui-notice')).toContainText('Good quest is off. Back at your last save.');
  await inField(page);
  // The save itself is still the old one.
  expect(await slot(page, 'main:demo')).toEqual(save);
  expect(await flags(page)).toEqual([]);
  await saveGame(page, 'main:demo');
  await expect.poll(() => slot(page, 'before-mods:demo')).toEqual(save);
  await openOptionsData(page);
  await run(page, 'mod/good-quest', 'TURN ON');
  await expect(page.locator('.ui-notice').filter({ hasText: 'is on.' })).toContainText('Good quest is on. Back at your last save, with what you did in the mod before.');
  await inField(page);
  expect(await flags(page)).toEqual(['good-quest:FLAG_LIT']);
  await saveGame(page, 'main:demo');
  expect((await slot(page, 'main:demo'))!.state.modsOff).toBeUndefined();
});

/** A script of the mod that jumps into itself without end: the VM stops the game with an error naming it. */
const badScript = mod('bad-script', 'Bad script', {
  'data.json': { vars: [{ id: 'bad-script:VAR_ON', initial: 0, scope: 'saved' }] },
  'patches.json': demo.zones!.map((z) => ({ registry: 'zones', id: z.id, operations: [{ op: 'replace', path: '/mapScripts/onFrame', value: [{ var: 'bad-script:VAR_ON', value: 0, label: 'bad-script:LOOP' }] }] })),
  'scripts.ir': 'bad-script:LOOP::\n  set_var_from_value var(bad-script:VAR_ON), 0\n',
});

test('a mod that stops the field: the crash screen names it and starts the game without mods; the save is not touched', async ({ page }) => {
  const save = withMods(SAVE, [badScript], []);
  await open(page, { save, mods: [badScript], on: ['bad-script'] });
  await menu(page);
  await press(page, 'Enter');
  const crash = page.locator('.crash');
  await expect(crash).toBeVisible({ timeout: 30_000 });
  await expect(crash.locator('.crash-mods')).toHaveText('The error came from the mod Bad script.');
  // The details a player copies name no mod that is not OpenSinnoh's own.
  const report = await crash.locator('.crash-report').textContent();
  expect(report).toContain('mods: yes');
  expect(report).toContain('mods.bundled: none');
  expect(report).not.toMatch(/bad.script/i);
  await shot(page, 'crash');
  await crash.getByRole('button', { name: 'Start without mods' }).click();
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 30_000 });
  expect(await on(page)).toEqual([]);
  expect(await slot(page, 'main:demo')).toEqual(save);
  await menu(page);
  await press(page, 'Enter');
  await inField(page);
  await expect(crash).toHaveCount(0);
  // The game stops again with no mod on: nothing to start without.
  await page.evaluate(() => {
    window.openSinnohApp!.game.step = () => {
      throw new Error('test crash');
    };
  });
  await expect(crash).toBeVisible();
  await expect(crash.getByRole('button', { name: 'Start without mods' })).toHaveCount(0);
  await expect(crash.locator('.crash-mods')).toHaveCount(0);
});

const hero = demo.sprites!.find((s) => s.id === 'demo:SPRITE_HERO')!;
const font = demo.fonts![0]!;
for (const [what, bad, files] of [
  ['a picture of the field', mod('bad-hero', 'Bad mod', { 'patches.json': [{ registry: 'sprites', id: hero.id, operations: [{ op: 'replace', path: '/atlas', value: 'bad-hero:a.png' }] }] }), { 'a.png': 'nope' }],
  ['the font', mod('bad-font', 'Bad mod', { 'patches.json': [{ registry: 'fonts', id: font.id, operations: [{ op: 'replace', path: '/atlas', value: 'bad-font:a.png' }] }] }), { 'a.png': 'nope' }],
  ["the title's model", mod('bad-title', 'Bad mod', { 'data.json': { models: [{ id: 'bad-title:MODEL', gltf: 'bad-title:m.gltf' }] }, 'patches.json': [{ registry: 'titleScreens', id: demo.titleScreens![0]!.id, operations: [{ op: 'replace', path: '/model/model', value: 'bad-title:MODEL' }] }] }), { 'm.gltf': '{}' }],
] as const)
  test(`a mod that breaks ${what}: the way on is to start without mods, and the save is not touched`, async ({ page }) => {
    const save = withMods(SAVE, [bad], []);
    await open(page, { save, mods: [bad], files, on: [bad.manifest.id] });
    const without = page.getByRole('button', { name: 'Start without mods' });
    if (what === 'a picture of the field') {
      await menu(page);
      await press(page, 'Enter');
    }
    await expect(without).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('body')).toContainText('Bad mod');
    if (what !== 'a picture of the field') await expect(page.locator('#dpad')).toBeHidden();
    await shot(page, `broken-${bad.manifest.id}`);
    await without.click();
    await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 30_000 });
    expect(await on(page)).toEqual([]);
    expect(await slot(page, 'main:demo')).toEqual(save);
    await menu(page);
    await press(page, 'Enter');
    await inField(page);
  });

test('two mods that change the same text: their rows say the order, the sheet what both change, and MOVE UP changes who wins; a new version goes in place, asked when it drops something', async ({ page }) => {
  const line = demo.texts![0]!.id;
  const words = (id: string, to: string) => ({ 'data.json': { flags: [{ id: `${id}:FLAG_LIT`, initial: false, scope: 'saved' }] }, 'patches.json': [{ registry: 'texts', id: line, operations: [{ op: 'replace', path: '/text', value: to }] }] });
  const blue = mod('blue-words', 'Blue words', words('blue-words', 'Blue'));
  const red = mod('red-words', 'Red words', words('red-words', 'Red'));
  const said = () => page.evaluate((id) => window.openSinnohApp!.game.registries.texts.get(id as never)!.text, line);
  const install = async (files: Record<string, string>) => {
    const [chooser] = await Promise.all([fileChooser(page), options(page).locator('[data-setting="installMod"] .options-value').click()]);
    await chooser.setFiles({ name: 'mod.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])))) });
  };
  const notice = (text: string) => expect(page.locator('.ui-notice').filter({ hasText: text })).toBeVisible({ timeout: 30_000 });

  await open(page, { save: withMods(SAVE, [blue, red], ['blue-words:FLAG_LIT', 'red-words:FLAG_LIT']), mods: [blue, red], on: ['blue-words', 'red-words'] });
  await menu(page);
  await press(page, 'Enter');
  await inField(page);
  expect(await said()).toBe('Red');
  await openOptionsData(page);
  const row = options(page).locator('[data-setting="mod/blue-words"]');
  await expect(row).toContainText('ON, 1 OF 2');
  await row.scrollIntoViewIfNeeded();
  await shot(page, 'mods-order');
  await row.locator('.options-value').click();
  await sheetIn(page);
  await expect(options(page).locator('.options-sheet-text')).toContainText('It changes some of the same things as Red words: 1 text. Where they differ, Red words wins.');
  await expect(options(page).locator('.options-sheet-action')).toHaveText(['TURN OFF', 'MOVE DOWN', 'REMOVE']);
  await shot(page, 'mod-order-sheet');
  await options(page).locator('.options-sheet-action', { hasText: 'MOVE DOWN' }).click();
  await options(page).locator('[data-tap="settings:answer:yes"]').click();
  await notice('Blue words now loads 2 of 2. Back at your last save.');
  await inField(page);
  expect([await said(), await on(page), (await flags(page)).length]).toEqual(['Blue', ['red-words', 'blue-words'], 2]);

  // A new version of one that is on: no turning it off first.
  await openOptionsData(page);
  await install(texts('blue-words', 'Blue words', words('blue-words', 'Bluer'), '1.1.0'));
  await expect(options(page).locator('.options-question')).toContainText('Update Blue words from 1.0.0 to 1.1.0?');
  await expect(options(page).locator('.options-question .loss')).toHaveText('Progress since your last save is lost.');
  await settled(page);
  await shot(page, 'mod-update');
  await options(page).locator('[data-tap="settings:answer:yes"]').click();
  await notice('Updated Blue words from 1.0.0 to 1.1.0.');
  await inField(page);
  expect([await said(), (await flags(page)).length]).toEqual(['Bluer', 2]);

  // One that no longer has the flag: No leaves the version that has it.
  const less = texts('blue-words', 'Blue words', { 'patches.json': words('', 'Bluest')['patches.json'] }, '1.2.0');
  await openOptionsData(page);
  await install(less);
  await expect(options(page).locator('.options-question')).toContainText('Your save holds 1 thing that has no place in this game now');
  await options(page).locator('[data-tap="settings:answer:no"]').click();
  await expect(options(page).locator('.options-question')).toHaveCount(0);
  expect([await said(), (await flags(page)).length]).toEqual(['Bluer', 2]);
  // Another major is refused, with the version the save needs.
  await install(texts('blue-words', 'Blue words', words('blue-words', 'New'), '2.0.0'));
  await expect(options(page)).toContainText('Blue words stays at 1.1.0. Your save was made with version 1.0.0 and cannot go on with 2.0.0.');
  expect(await said()).toBe('Bluer');
});

test('removing a mod that is off says when the save was made with it, and CONTINUE names it as the save does', async ({ page }) => {
  const quest = mod('good-quest', 'Good quest', { 'data.json': { flags: [{ id: 'good-quest:FLAG_LIT', initial: false, scope: 'saved' }] } }, '2.0.0');
  const save = withMods(SAVE, [flagMod('good-quest', 'Good quest')], ['good-quest:FLAG_LIT']);
  save.state.packs[1]!.name = 'Good quest';
  await open(page, { save, mods: [quest], on: [] });
  await menu(page);
  await titleData(page);
  await options(page).locator('[data-setting="mod/good-quest"] .options-value').click();
  await sheetIn(page);
  await options(page).locator('.options-sheet-action', { hasText: 'REMOVE' }).click();
  await expect(options(page).locator('.options-question')).toContainText('Your save was made with it');
  await settled(page);
  await shot(page, 'mod-remove-saved');
  await options(page).locator('[data-tap="settings:answer:no"]').click();
  // The version that is there is another major: CONTINUE says which one the save needs.
  await reloads(page, () => run(page, 'mod/good-quest', 'TURN ON'));
  await menu(page);
  await press(page, 'Enter');
  await expect(page.locator('.tm-status')).toHaveText('This save was made with a different set of packs. It was made with another version of Good quest (the save has Good quest 1.0.0).');
  expect(await slot(page, 'main:demo')).toEqual(save);
});

test('a save made with a mod that is off, though the player did not turn it off: CONTINUE asks once, and turning it on goes on with the save', async ({ page }) => {
  const [good, old] = [flagMod('good-quest', 'Good quest'), flagMod('old-quest', 'Old quest')];
  const save = withMods(SAVE, [good, old], ['good-quest:FLAG_LIT', 'old-quest:FLAG_LIT']);
  const settledAt = async (list: string[]) => {
    expect(await on(page)).toEqual(list);
    expect(await slot(page, 'main:demo')).toEqual(save);
  };
  await open(page, { save, mods: [good, old], on: ['old-quest'] });
  await menu(page);
  await press(page, 'Enter');
  await expect(question(page)).toContainText('Turn on Good quest?');
  await expect(question(page).getByRole('button', { name: 'Turn on' })).toBeFocused();
  await settled(page);
  await shot(page, 'turn-on');
  // Back without an answer: asked again the next time.
  await page.keyboard.press('Escape');
  await expect(question(page)).toHaveCount(0);
  await expect(page.locator('.tm-status .os-banner.info')).toHaveText('Nothing was changed. Your save is as it was.');
  await settledAt(['old-quest']);
  await press(page, 'Enter');
  await expect(question(page).getByRole('button', { name: 'Turn on' })).toBeFocused();
  await reloads(page, () => page.keyboard.press('Enter'));
  await inField(page);
  expect((await flags(page)).sort()).toEqual(['good-quest:FLAG_LIT', 'old-quest:FLAG_LIT']);
  await settledAt(['good-quest', 'old-quest']);
  // Only that start goes on by itself.
  await page.goto('/?demo');
  await menu(page);
});

test('a mod left off when asked, or turned off at the title: CONTINUE goes on without it and does not ask again', async ({ page }) => {
  const [good, old] = [flagMod('good-quest', 'Good quest'), flagMod('old-quest', 'Old quest')];
  const save = withMods(SAVE, [good, old], ['good-quest:FLAG_LIT', 'old-quest:FLAG_LIT']);
  await open(page, { save, mods: [good, old], on: ['old-quest'] });
  await menu(page);
  await titleData(page);
  await reloads(page, () => run(page, 'mod/old-quest', 'TURN OFF'));
  await menu(page);
  await press(page, 'Enter');
  await expect(question(page)).toContainText('Turn on Good quest?');
  await question(page).getByRole('button', { name: 'Leave off' }).click();
  await inField(page);
  expect(await on(page)).toEqual([]);
  await page.goto('/?demo');
  await menu(page);
  await press(page, 'Enter');
  await inField(page);
  expect(await flags(page)).toEqual([]);
});

test('a mod that waited comes back with a new build, and says so; one that stops the game then is off for good after "Start without mods"', async ({ page }) => {
  const save = withMods(SAVE, [badScript], []);
  await open(page, { save, mods: [badScript], on: [] });
  // As a start of an older build left it: it did not load there.
  await page.evaluate(() => {
    localStorage.setItem('lantern-nds:mods-aside:demo', '["bad-script"]');
    localStorage.setItem('lantern-nds:mods-tried:demo', 'v0.0.1');
  });
  await page.goto('/?demo');
  await menu(page);
  await expect(page.locator('.tm-status .os-banner.info')).toHaveText('Bad script is on again.');
  await shot(page, 'on-again');
  await press(page, 'Enter');
  await page.locator('.crash').getByRole('button', { name: 'Start without mods' }).click({ timeout: 30_000 });
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title', undefined, { timeout: 30_000 });
  // Another new build.
  await page.evaluate(() => localStorage.setItem('lantern-nds:mods-tried:demo', 'v0.0.1'));
  await page.goto('/?demo');
  await menu(page);
  expect(await on(page)).toEqual([]);
  await press(page, 'Enter');
  await inField(page);
  await expect(question(page)).toHaveCount(0);
});
