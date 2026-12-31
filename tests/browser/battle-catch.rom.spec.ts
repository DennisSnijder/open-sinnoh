/**
 * After a catch, on the real ROM (OPENSINNOH_NDS_ROM; skipped without it), desktop and phone: a new species' Pokédex entry
 * without tabs under its own banner line, its picture sliding to where the battle shows the caught Pokémon alone, the
 * nickname question over it; a species already owned (no entry) going to a box, in the Safari Game too; the same entry in
 * the Modern menus. Screenshots go to test-artifacts/battle-catch (gitignored: ROM content, never commit).
 */
import { expect, test, type Page } from '@playwright/test';
import type { Id } from '@opensinnoh/core';
import type { BattleRequest, BattleView, PokedexEntryView } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { pageDriver } from '../../packages/cli/src/browser.ts';
import { romSlice } from '../rom.ts';
import { resetRomDevice, romContext } from './rom-context.ts';
import { runReplay } from './replay.ts';
import { saveSlot } from './save.ts';
import { settle } from './settle.ts';

const SHOTS = process.env.OPENSINNOH_BATTLE_SHOTS ?? 'test-artifacts/battle-catch';
const id = (name: string) => `platinum:${name}` as Id;

test.describe.configure({ mode: 'serial' });
test.skip(!process.env.OPENSINNOH_NDS_ROM, 'OPENSINNOH_NDS_ROM is not set');

const setup = (party: number, owned: string | null) => `${Array.from({ length: party }, (_, i) => `party ${i} platinum:SPECIES_PIPLUP ${10 + i}`).join('\n')}
give item platinum:ITEM_MASTER_BALL 5
${owned ? `set state pokedex.caught ["platinum:${owned}"]\n` : ''}set var platinum:VAR_ROUTE_202_STATE 1
warp platinum:MAP_HEADER_ROUTE_202 178 827 up
until idle
`;

let page: Page;
const errors: string[] = [];
const phone = () => test.info().project.name === 'phone';
const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` });

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(420_000);
  page = await (await romContext(browser, info.project.use)).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await resetRomDevice(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
});
test.beforeEach(() => void (errors.length = 0));
test.afterAll(async () => {
  await page?.close();
});

async function start(party: number, owned: string | null): Promise<void> {
  const result = await runReplay(pageDriver(page, SHOTS, 'catch'), setup(party, owned), { registries: loadGamePacks([romSlice().pack]).registries, name: 'battle-catch setup', seed: 1, repeat: false });
  expect(result.error).toBeUndefined();
}

/** Starts the battle and throws `ball` until the Pokémon is caught; stops on the entry (`pokedex`) or the nickname question. */
async function catchOne(request: BattleRequest, ball: Id, stop: 'pokedex' | 'nickname'): Promise<void> {
  await page.evaluate(() => window.openSinnohApp!.game.loadBattleEngine());
  const at = await page.evaluate(
    ({ request, ball, stop }) => {
      const g = window.openSinnohGame!;
      window.openSinnohApp!.game.world.startBattle(request);
      for (let i = 0; i < 20_000; i++) {
        const prompt = g.battleView()?.prompt?.kind;
        if (prompt === stop) return prompt;
        if (prompt === 'command') g.battleChoose(request.kind === 'safari' ? { kind: 'safari', action: 'ball' } : { kind: 'item', item: ball });
        g.advance(1);
      }
      return g.battleView()?.prompt?.kind ?? null;
    },
    { request, ball, stop },
  );
  expect(at).toBe(stop);
}

const advance = (ticks: number) => page.evaluate((n) => window.openSinnohGame!.advance(n), ticks);
const battleView = () => page.evaluate(() => window.openSinnohGame!.battleView()) as Promise<BattleView | null>;
const entryView = () => page.evaluate(() => window.openSinnohGame!.snapshot().app) as Promise<PokedexEntryView | null>;
async function untilMessage(part: string): Promise<void> {
  const done = await page.evaluate((part) => {
    const g = window.openSinnohGame!;
    for (let i = 0; i < 2000; i++) {
      const m = g.battleView()?.message;
      if (m?.done && m.text.includes(part)) return true;
      g.advance(1);
    }
    return false;
  }, part);
  expect(done).toBe(true);
}
/** The art is there and the frame is drawn. */
async function drawn(): Promise<void> {
  await page.waitForFunction(() => window.openSinnohApp!.sceneLoading() === false, undefined, { timeout: 60_000 });
  await settle(page);
}

/** The scene: only the caught Pokémon, whole within the view, and its picture painted where `caught` says. */
async function sceneChecks(): Promise<void> {
  await drawn();
  const s = await page.evaluate(() => {
    const info = window.openSinnohApp!.battleScene();
    const src = document.getElementById('battle-canvas') as HTMLCanvasElement;
    const box = src.getBoundingClientRect();
    const dpr = src.width / box.width;
    const { x, y, width, height } = info.caught;
    const read = (x: number) => src.getContext('2d')!.getImageData(Math.round((x - box.x) * dpr), Math.round((y - box.y) * dpr), Math.round(width * dpr), Math.round(height * dpr)).data;
    const colours = (px: Uint8ClampedArray) => {
      const c = new Set<number>();
      for (let i = 0; i < px.length; i += 4) c.add((px[i]! << 16) | (px[i + 1]! << 8) | px[i + 2]!);
      return c.size;
    };
    return { caught: info.caught, colours: colours(read(x)), healthboxes: info.healthboxes.length, placeholders: info.placeholders, scene: info.rect, width: innerWidth };
  });
  expect(s.healthboxes).toBe(0);
  expect(s.placeholders).toBe(0);
  expect(s.colours).toBeGreaterThan(8);
  expect(s.caught.x).toBeGreaterThanOrEqual(0);
  expect(s.caught.x + s.caught.width / 2).toBeCloseTo(s.scene.x + s.scene.width / 2, -0.5);
}

const entry = () => page.locator('[data-screen="pokedex"]');
/** The entry's checks and the way out of it: `go` closes it, and the picture ends where the battle shows it. */
async function entryChecks(name: string): Promise<void> {
  await expect(entry()).toBeVisible();
  await expect(entry().locator('[role="tab"]')).toHaveCount(0);
  await expect(entry().locator('[data-tap="back"]')).toHaveCount(0);
  await expect.poll(() => entry().locator('[data-caught] canvas').evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v) => v > 0))).toBe(true);
  await shot(name);
}

test('a new species: its entry without tabs, the slide, and the nickname question over the Pokémon alone', async () => {
  test.setTimeout(300_000);
  await start(1, null);
  await catchOne({ kind: 'wild', trainers: [], wild: [{ species: id('SPECIES_SHINX'), level: 4 }] }, id('ITEM_MASTER_BALL'), 'pokedex');
  await advance(90);
  await drawn();
  expect((await entryView())!.registered).toMatchObject({ black: 0, slide: 0, shiny: false });
  expect((await entryView())!.registered!.label).toBeTruthy();
  await entryChecks('entry');
  await (phone() ? entry().tap() : entry().click());
  await advance(9);
  await settle(page);
  const lifted = page.locator('.dex-lifted');
  await expect(lifted).toBeVisible();
  await shot('slide');
  // The tap's own tick, then the 20 of the slide.
  await advance(12);
  await settle(page);
  expect((await entryView())!.registered).toMatchObject({ black: 1, slide: 1 });
  const to = await page.evaluate(() => window.openSinnohApp!.battleScene().caught);
  const at = (await lifted.boundingBox())!;
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(at[k] - to[k]), k).toBeLessThan(1);
  await advance(6);
  await settle(page);
  expect((await battleView())!.caught!.black).toBeGreaterThan(0);
  await shot('scene-in');
  await catchQuestion();
  await sceneChecks();
  await shot('question');
  await page.evaluate(() => window.openSinnohGame!.battleChoose({ kind: 'nickname', give: true }));
  await advance(40);
  await drawn();
  await expect(page.locator('[data-screen="naming"]')).toBeVisible();
  await shot('naming');
  expect(errors).toEqual([]);
});

/** On to the nickname question. */
async function catchQuestion(): Promise<void> {
  const kind = await page.evaluate(() => {
    const g = window.openSinnohGame!;
    for (let i = 0; i < 2000 && g.battleView()?.prompt?.kind !== 'nickname'; i++) g.advance(1);
    return g.battleView()?.prompt?.kind;
  });
  expect(kind).toBe('nickname');
}

test('a species already owned: the question without the entry; with a full party the box\'s message is over the Pokémon', async () => {
  test.setTimeout(300_000);
  // "… was transferred to BOX 1 in Someone's PC!": the longest part that is the message's own.
  const toBox = loadGamePacks([romSlice().pack]).registries.texts.get(id('BattleStrings_Text_PokemonWasTransferredToBoxInSomeonesPC'))!
    .text.split(/\{var [\d ]+\}|\n/).reduce((a, b) => (b.length > a.length ? b : a));
  await start(6, 'SPECIES_BIDOOF');
  await catchOne({ kind: 'wild', trainers: [], wild: [{ species: id('SPECIES_BIDOOF'), level: 4 }] }, id('ITEM_MASTER_BALL'), 'nickname');
  await sceneChecks();
  await shot('owned-question');
  await page.evaluate(() => window.openSinnohGame!.battleChoose({ kind: 'nickname', give: false }));
  await advance(1);
  await untilMessage(toBox);
  await sceneChecks();
  await shot('owned-box');
  expect(errors).toEqual([]);
});

test('the Safari Game: the same scene, without the Safari healthbox', async () => {
  test.setTimeout(300_000);
  await start(1, 'SPECIES_MAGIKARP');
  await catchOne({ kind: 'safari', trainers: [], wild: [{ species: id('SPECIES_MAGIKARP'), level: 10 }], safariBalls: 30 }, id('ITEM_SAFARI_BALL'), 'nickname');
  await sceneChecks();
  expect((await battleView())!.safari!.healthbox.visible).toBe(false);
  await shot('safari-question');
  expect(errors).toEqual([]);
});

test('the Modern menus: the same entry in their layout, in normal play', async () => {
  test.setTimeout(300_000);
  await start(1, null);
  await page.evaluate(() => {
    for (let i = 0; i < 600 && !window.openSinnohApp!.game.canSave(); i++) window.openSinnohGame!.advance(1);
  });
  await saveSlot(page);
  await page.evaluate(() => localStorage.setItem('lantern-nds:menu-style', 'modern'));
  await page.goto('/');
  await page.waitForFunction(() => window.openSinnohTitle?.phase === 'title' && !window.openSinnohTitle.inputBlocked, undefined, { timeout: 60_000 });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.openSinnohTitle?.focused === 'continue', undefined, { timeout: 60_000 });
  await page.keyboard.press('Enter');
  await expect(page.locator('#title')).toHaveCount(0, { timeout: 30_000 });
  await page.waitForFunction(() => (window.openSinnohApp?.ticks ?? 0) > 30 && !window.openSinnohApp!.sceneLoading(), undefined, { timeout: 60_000 });
  await page.evaluate(() => window.openSinnohApp!.game.loadBattleEngine());
  await page.evaluate((species) => window.openSinnohApp!.game.world.startBattle({ kind: 'wild', trainers: [], wild: [{ species, level: 4 }] }), id('SPECIES_SHINX'));
  const prompt = (kind: string) => page.waitForFunction((k) => window.openSinnohApp!.game.battle?.view().prompt?.kind === k, kind, { timeout: 120_000 });
  await prompt('command');
  await page.evaluate((item) => window.openSinnohApp!.game.battle!.choose({ kind: 'item', item }), id('ITEM_MASTER_BALL'));
  await prompt('pokedex');
  await page.waitForFunction(() => (window.openSinnohApp!.game.app() as PokedexEntryView | null)?.registered?.black === 0, undefined, { timeout: 60_000 });
  await expect(entry()).toHaveClass(/mm-dex-entry/);
  await expect(entry().locator('.os-foot [data-tap]')).toHaveCount(0);
  await entryChecks('modern-entry');
  // A tap counts once the cry has ended.
  await expect(async () => {
    if (await entry().count()) await (phone() ? entry().tap({ timeout: 1000 }) : entry().click({ timeout: 1000 }));
    expect(await page.evaluate(() => window.openSinnohApp!.game.battle!.view().prompt?.kind)).not.toBe('pokedex');
  }).toPass({ timeout: 60_000 });
  await prompt('nickname');
  await sceneChecks();
  await shot('modern-question');
  expect(errors).toEqual([]);
});
