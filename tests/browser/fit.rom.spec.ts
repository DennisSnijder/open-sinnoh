/**
 * Every menu app fits its screen (real ROM: OPENSINNOH_NDS_ROM; skipped without it). The svc-* replays
 * run through the bridge, once with a mouse and once by touch; at each screenshot beat with an app open, on each of
 * the desktop, phone and tablet sizes of viewports.ts:
 * - the app's screen lies inside the viewport, centred in the room (the field view less the landscape controls'
 *   columns and the portrait HUD row: layout.ts `room`), for sheets and scenes;
 * - it never covers an on-screen control or HUD button (they stay usable over every menu);
 * - its dot and unit are whole device pixels (the UI's fractional last resort never runs: `fractionalFits` 0);
 * - nothing in it is clipped or scrolled out: the screen and every panel in it have no overflow, except
 *   lists that scroll on purpose (`data-scrolls`), whose rows must then still fit their width;
 * - every pixel label lies inside its window (text never runs past a frame).
 * The svc-* replays that menus.rom.spec.ts plays run these checks there, at the same beats and sizes, so
 * each replay plays once per project; this file plays the rest.
 * Screenshots go to test-artifacts/fit-rom (gitignored: ROM content, never commit), or OPENSINNOH_FIT_SHOTS.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { ReplayLine } from '@opensinnoh/core';
import type { Registries } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { romSlice } from '../rom.ts';
import { runReplay } from './replay.ts';
import { replayPage, restReplayPage } from './rom-context.ts';
import { onEveryScreen } from './viewports.ts';
import { FIT_PROBE, screenProblems } from './fit.ts';
import { pageDriver } from '../../packages/cli/src/browser.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
const SHOTS = process.env.OPENSINNOH_FIT_SHOTS ?? 'test-artifacts/fit-rom';
const REPLAYS = join(import.meta.dirname, '../rom-replays');
const read = (file: string) => readFileSync(join(REPLAYS, file), 'utf8');

test.describe.configure({ mode: 'parallel' });
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

let registries: Registries;
let page: Page;
const errors: string[] = [];

const onPageError = (e: Error) => errors.push(e.message);

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(420_000);
  registries ??= loadGamePacks([romSlice().pack]).registries;
  page = await replayPage(browser, info.project.use, 'menus');
});

test.afterAll(restReplayPage);

// Each test starts its own game on the worker's shared page (rom-context.ts `replayPage`).
test.beforeEach(() => {
  errors.length = 0;
  page.on('pageerror', onPageError);
});

test.afterEach(() => {
  page.off('pageerror', onPageError);
});

/** The svc-* replays menus.rom.spec.ts does not play (it checks the fit of its own). */
const REPLAY_FILES = ['svc-dex', 'svc-mart', 'svc-dept-store', 'svc-dept-store-2f', 'svc-dept-store-3f', 'svc-dept-store-b1f'];

for (const name of REPLAY_FILES) {
  test(`${name}: every app fits, centred, nothing cut`, async () => {
    const project = test.info().project.name;
    test.setTimeout(300_000);
    const found: string[] = [];
    let beats = 0;
    await page.evaluate(() => window.openSinnohGame!.reset(1));
    const driver = pageDriver(page, SHOTS, `${project}-${name}`);
    const result = await runReplay(driver, read(`${name}.replay`), {
      registries,
      name: `${name}.replay`,
      resolve: (file) => ({ name: file, text: read(file) }),
      repeat: false,
      beforeLineAt: ['screenshot'],
      async beforeLine(line: ReplayLine) {
        if (line.action.type !== 'screenshot') return;
        const shot = line.action.name;
        await onEveryScreen(page, test.info(), async (screen) => {
          found.push(...(await screenProblems(page)).map((p) => `${shot} (${screen}): ${p}`));
        });
        beats++;
      },
    });
    expect(result.error).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(beats).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.openSinnohApp!.ui.state.fractionalFits)).toBe(0);
    if (FIT_PROBE) console.log(`${project} ${name}\n${found.join('\n')}`);
    else expect(found).toEqual([]);
    expect(errors).toEqual([]);
  });
}
