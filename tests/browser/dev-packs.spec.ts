/**
 * The modder's dev loop on the fixture (no ROM): `?at=` starts the new game beside the demo mod's keeper in the town,
 * past the room's intro; a pack the dev server changed (`opensinnoh:packs-changed`, here through the app's
 * `packsChanged` hook, with packs.json answered by the test) reloads in place, the player where they stood; a change the
 * state does not fit (a new major version), or a script that does not build or names something that is not there, is refused
 * with the reason, and the old game goes on.
 */
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openSinnohPacksPlugin } from '../../packages/cli/src/plugin.ts';

type Packs = { packs: { manifest: { id: string; version: string }; registries: Record<string, { id: string; text?: string }[]> }[] };

/** Answers packs.json with the dev server's, changed by `edit`. */
async function editPacks(page: Page, edit: (body: Packs) => void): Promise<void> {
  await page.unroute('**/__opensinnoh/packs.json*');
  await page.route('**/__opensinnoh/packs.json*', async (route) => {
    const body = (await (await route.fetch()).json()) as Packs;
    edit(body);
    await route.fulfill({ json: body });
  });
}

const player = (page: Page) => page.evaluate(() => ({ ...window.openSinnohApp!.game.state.player }));
const keeperText = (page: Page) => page.evaluate(() => window.openSinnohApp!.game.registries.texts.get('demo-mod:Text_KeeperAsk' as never)!.text);

test('?at= starts beside the mod; an edited pack reloads where the player stands, or is refused with the reason', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?packs=fixture,demo-mod&at=fixture:TOWN,20,25,up');
  await page.waitForFunction(() => window.openSinnohApp?.game.canSave() === true, undefined, { timeout: 30_000 });
  expect(await player(page)).toMatchObject({ zone: 'fixture:TOWN', x: 20, z: 25, facing: 'up' });
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.vars['fixture:VAR_ROOM_INTRO'])).toBeUndefined();

  // An edited line: reloaded in place, the game going on from where it was.
  await editPacks(page, (body) => {
    const text = body.packs.find((p) => p.manifest.id === 'demo-mod')!.registries.texts!.find((t) => t.id === 'demo-mod:Text_KeeperAsk')!;
    text.text = 'An edited line.';
  });
  const tick = await page.evaluate(() => window.openSinnohApp!.game.state.tick);
  await page.evaluate(() => window.openSinnohApp!.packsChanged('demo-mod'));
  await expect(page.locator('.ui-toast')).toHaveText('Reloaded demo-mod');
  expect(await keeperText(page)).toBe('An edited line.');
  expect(await player(page)).toMatchObject({ zone: 'fixture:TOWN', x: 20, z: 25, facing: 'up' });
  expect(await page.evaluate(() => window.openSinnohApp!.game.state.tick)).toBeGreaterThanOrEqual(tick);

  // A script that does not build: the dev server refuses the packs with the reason, and the game shows it.
  await page.unroute('**/__opensinnoh/packs.json*');
  await page.route('**/__opensinnoh/packs.json*', (route) => route.fulfill({ status: 500, body: 'opensinnoh: build mods/x: scripts/a.ts: Expected ")"' }));
  await page.evaluate(() => window.openSinnohApp!.packsChanged('demo-mod'));
  await expect(page.locator('.ui-notice')).toHaveText(/demo-mod was not reloaded: opensinnoh: build mods\/x: scripts\/a\.ts: Expected "\)"\. The game goes on as it was\./);
  expect(await keeperText(page)).toBe('An edited line.');

  // A new major version is a different mod to the state: refused, and the game goes on as it was.
  await editPacks(page, (body) => {
    body.packs.find((p) => p.manifest.id === 'demo-mod')!.manifest.version = '1.0.0';
  });
  await page.evaluate(() => window.openSinnohApp!.packsChanged('demo-mod'));
  await expect(page.locator('.ui-notice').last()).toContainText('demo-mod was not reloaded: save was made with packs [fixture@0.1.0, demo-mod@0.1.0]');
  await expect(page.locator('.ui-notice').last()).toContainText('The game goes on as it was.');
  expect(await page.evaluate(() => window.openSinnohApp!.game.loadOrder.map((p) => `${p.id}@${p.version}`))).toEqual(['fixture@0.1.0', 'demo-mod@0.1.0']);
  expect(await keeperText(page)).toBe('An edited line.');
  expect(await player(page)).toMatchObject({ zone: 'fixture:TOWN', x: 20, z: 25 });
  expect(errors).toEqual([]);
});

/** The dev server's own answers about the packs in `dir`, for the page: the mod on disk is what the game reads. */
async function serveFrom(page: Page, dir: string): Promise<void> {
  type Middleware = (req: { url: string }, res: { statusCode: number; setHeader(name: string, value: string): void; end(body: string): void }, next: () => void) => void;
  let answer: Middleware | undefined;
  const server = { middlewares: { use: (fn: Middleware) => void (answer = fn) } };
  (openSinnohPacksPlugin([dir]).configurePreviewServer as unknown as (s: typeof server) => void)(server);
  await page.route(/\/__opensinnoh\/(packs\.json|check)/, async (route) => {
    const { pathname, search } = new URL(route.request().url());
    const headers: Record<string, string> = {};
    const res = { statusCode: 200, setHeader: (name: string, value: string) => void (headers[name] = value), end: (body: string) => void route.fulfill({ status: res.statusCode, headers, body }) };
    answer!({ url: pathname + search }, res, () => void route.continue());
  });
}

test('an edit that names a text that is not there is refused with the reason; mended, it reloads', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const dir = join(mkdtempSync(join(tmpdir(), 'opensinnoh-dev-')), 'demo-mod');
  cpSync(join(import.meta.dirname, '../../packs/demo-mod'), dir, { recursive: true });
  await serveFrom(page, dir);
  await page.goto('/?packs=fixture,demo-mod&at=fixture:TOWN,20,25,up');
  await page.waitForFunction(() => window.openSinnohApp?.game.canSave() === true, undefined, { timeout: 30_000 });

  const ir = join(dir, 'scripts.ir');
  const good = readFileSync(ir, 'utf8');
  writeFileSync(ir, good.replace('text(demo-mod:Text_KeeperNotYet)', 'text(demo-mod:Text_KeeperNotYte)'));
  await page.evaluate(() => window.openSinnohApp!.packsChanged('demo-mod'));
  await expect(page.locator('.ui-notice')).toHaveText(/demo-mod was not reloaded: label demo-mod:Town_Keeper\S* #\d+ message: unknown texts demo-mod:Text_KeeperNotYte\. The game goes on as it was\./);
  await expect(page.locator('.ui-toast', { hasText: 'Reloaded' })).toHaveCount(0);

  // The keeper still says his line: the game kept the script it had.
  await page.keyboard.press('z', { delay: 100 });
  await page.waitForFunction(() => window.openSinnohApp!.game.snapshot().view.message?.text.includes('The hollow is no place to go') === true, undefined, { timeout: 10_000 });
  await page.waitForFunction(() => window.openSinnohApp!.game.snapshot().view.message?.waitingForInput === true, undefined, { timeout: 10_000 });
  await page.keyboard.press('z', { delay: 100 });

  writeFileSync(ir, good);
  await page.evaluate(() => window.openSinnohApp!.packsChanged('demo-mod'));
  await expect(page.locator('.ui-toast', { hasText: 'Reloaded demo-mod' })).toBeVisible();
  expect(errors).toEqual([]);
});
