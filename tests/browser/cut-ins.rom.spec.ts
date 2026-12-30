/**
 * The encounter cut-ins on the real ROM (OPENSINNOH_NDS_ROM; skipped without it; packages/app/src/battle/cut-ins.ts): a
 * Gym Leader's battle runs through its own, over the whole view, and every kind of cut-in draws over the field at one of
 * its ticks. No ROM image goldens: colours and coverage only.
 */
import { expect, test, type Page } from '@playwright/test';
import { loadGamePacks } from '@opensinnoh/game';
import type { Id } from '@opensinnoh/core';
import { pageDriver } from '../../packages/cli/src/browser.ts';
import { romSlice } from '../rom.ts';
import { runReplay } from './replay.ts';
import { seedRomImport } from './seed.ts';

test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() => window.openSinnohApp?.sceneLoading() === false, undefined, { timeout: 120_000 });
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

/**
 * The battle canvas' place, and the page under the menu buttons as it is seen (a cut-in may leave the field's own canvas
 * to show through): how many colours it has, and its corner pixels.
 */
async function look(page: Page): Promise<{ rect: number[]; colours: number; corners: string[] }> {
  const { width, height } = page.viewportSize()!;
  const png = await page.screenshot({ clip: { x: 0, y: 60, width, height: height - 60 }, scale: 'css' });
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const [w, h] = [img.width, img.height];
    const copy = document.createElement('canvas');
    copy.width = w;
    copy.height = h;
    const g = copy.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, w, h).data;
    const at = (x: number, y: number) => [...px.slice((y * w + x) * 4, (y * w + x) * 4 + 4)].join();
    const colours = new Set<string>();
    for (let y = 0; y < h; y += 5) for (let x = 0; x < w; x += 5) colours.add(at(x, y));
    const r = document.querySelector('#battle-canvas')!.getBoundingClientRect();
    return { rect: [r.x, r.y, r.width, r.height], colours: colours.size, corners: [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)] };
  }, `data:image/png;base64,${png.toString('base64')}`);
}

test('the encounter cut-ins draw over the whole field', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seedRomImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true);
  // The replay is quicker than the splash's fade, and the pictures below are the page's.
  await expect(page.locator('#splash')).toBeHidden();
  const { registries } = loadGamePacks([romSlice().pack]);
  const r = await runReplay(pageDriver(page, 'test-artifacts/cut-ins', 'setup'), `
party 0 platinum:SPECIES_MONFERNO 50
set var platinum:VAR_PLAYER_HOUSE_SPECIAL_PROGRAM_STATE 1
warp platinum:MAP_HEADER_OREBURGH_CITY_GYM 5 4 up
until idle
`, { registries, repeat: false, seed: 1 });
  expect(r.error).toBeUndefined();
  await page.evaluate(async () => {
    const app = window.openSinnohApp!;
    await app.game.loadBattleEngine();
    // The warp's fade in: a battle stops the world.
    for (let i = 0; i < 200 && app.game.world.fadeState(); i++) window.openSinnohGame!.advance(1);
    app.game.world.startBattle({ kind: 'trainer', trainers: ['platinum:TRAINER_LEADER_ROARK'], wild: [] });
  });
  const until = (tick: number) => page.evaluate((t) => {
    const g = window.openSinnohGame!;
    for (let i = 0; i < 400 && g.battleView()?.transition?.tick !== t; i++) g.advance(1);
    return g.battleView()?.transition;
  }, tick);
  const full = [0, 0, 1280, 720];
  expect(await until(90)).toMatchObject({ cutIn: 'leader-roark', tick: 90, foe: registries.trainers.get('platinum:TRAINER_LEADER_ROARK' as Id)!.name });
  await settle(page);
  const leader = await look(page);
  expect(leader.rect).toEqual(full);
  expect(leader.colours).toBeGreaterThan(16);
  await until(116);
  await settle(page);
  expect(await look(page)).toMatchObject({ colours: 1, corners: Array(4).fill('255,255,255,255') });

  // The others at a tick each, by the view alone.
  for (const [cutIn, tick, end] of [
    ['water-lower', 24, 35], ['cave-higher', 26, 35], ['trainer-grass-lower', 37, 42], ['trainer-water-higher', 35, 43], ['trainer-cave-higher', 45, 82],
    ['league-cynthia', 60, 92], ['double', 31, 37], ['galactic-grunt', 32, 69], ['galactic-boss', 58, 72], ['mythical', 20, 82], ['legendary', 40, 131],
  ] as const) {
    const show = async (t: number) => {
      await page.evaluate(([cutIn, tick]) => {
        const battle = window.openSinnohApp!.game.battle as unknown as { view(): object; __view?: () => object };
        const view = (battle.__view ??= battle.view.bind(battle));
        battle.view = () => ({ ...view(), transition: { cutIn, tick, foe: 'Foe' } });
      }, [cutIn, t] as const);
      await settle(page);
      // Its pictures load as it is first drawn.
      await expect.poll(async () => (await look(page)).colours, { message: `${cutIn} at ${t}` })[t === end ? 'toBe' : 'toBeGreaterThan'](t === end ? 1 : 16);
      return look(page);
    };
    expect((await show(tick)).rect, cutIn).toEqual(full);
    const white = cutIn === 'mythical' || cutIn === 'legendary' || cutIn === 'league-cynthia';
    expect((await show(end)).corners, `${cutIn}'s end`).toEqual(Array(4).fill(white ? '255,255,255,255' : '0,0,0,255'));
  }
  expect(errors).toEqual([]);
});
