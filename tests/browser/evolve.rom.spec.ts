/**
 * Evolution in the app on the real ROM (OPENSINNOH_NDS_ROM; skipped without it), desktop and phone: the
 * svc-rare-candy replay through the bridge, with a pixel check of the scene mid-swap (the white silhouettes
 * over the ROM background inside the clamped window, black outside it) and when the new Pokémon stands in
 * colour, and m2-evolve (the scene after a battle). Screenshots go to test-artifacts/evolve-rom (gitignored:
 * ROM content, never commit).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { ReplayLine } from '@opensinnoh/core';
import type { EvolutionView, Registries } from '@opensinnoh/contracts';
import { loadGamePacks } from '@opensinnoh/game';
import { romSlice } from '../rom.ts';
import { runReplay } from './replay.ts';
import { seedRomImport } from './seed.ts';
import { settle } from './settle.ts';
import { pageDriver, waitForScene } from '../../packages/cli/src/browser.ts';
import { plainText } from '../../packages/app/src/ui/strings.ts';
import { fixedPart } from './words.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;
const SHOTS = 'test-artifacts/evolve-rom';
const REPLAYS = join(import.meta.dirname, '../rom-replays');
const read = (file: string) => readFileSync(join(REPLAYS, file), 'utf8');

test.describe.configure({ mode: 'serial' });
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

let registries: Registries;
let context: BrowserContext;
let page: Page;
const errors: string[] = [];

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(420_000);
  const { pack } = romSlice();
  registries = loadGamePacks([pack]).registries;
  const use = info.project.use;
  context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, hasTouch: use.hasTouch, isMobile: use.isMobile, deviceScaleFactor: use.deviceScaleFactor });
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await seedRomImport(page);
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
});

test.afterAll(async () => {
  await context?.close();
});

/** Steps the game until the evolution scene swaps (B could stop it) or "Congratulations!" waits, then `extra` ticks more. */
async function stepUntil(phase: 'swap' | 'congratulations', extra: number): Promise<EvolutionView> {
  const congratulations = fixedPart((...slots) => plainText(registries.texts.get('platinum:BattleStrings_Text_CongratulationsYourPokemonEvolvedIntoPokemon' as never)!.text, slots));
  const view = await page.evaluate(
    ([p, n, done]) => {
      const g = window.openSinnohGame!;
      for (let i = 0; i < 1200; i++) {
        const v = g.snapshot().app;
        if (v?.app === 'evolution' && (p === 'swap' ? v.cancellable : v.message?.waiting && v.message.text.includes(done))) break;
        g.advance(1);
      }
      g.advance(n);
      return JSON.stringify(g.snapshot().app);
    },
    [phase, extra, congratulations] as const,
  );
  return JSON.parse(view) as EvolutionView;
}

/** Counts on the scene canvas (DS px): white silhouette pixels in the Pokémon's box, coloured background rows inside the window, black rows above it. */
async function scenePixels(): Promise<{ white: number; band: number; topBlack: number; colour: number; whites: [number, number][] }> {
  await settle(page);
  return page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => {
          const c = document.querySelector<HTMLCanvasElement>('.ds-scene-canvas')!;
          const px = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
          const at = (x: number, y: number) => [px[(y * c.width + x) * 4]!, px[(y * c.width + x) * 4 + 1]!, px[(y * c.width + x) * 4 + 2]!] as const;
          let white = 0;
          let colour = 0;
          for (let y = 40; y < 120; y++)
            for (let x = 88; x < 168; x++) {
              const [r, g, b] = at(x, y);
              if (r > 245 && g > 245 && b > 245) white++;
              if (Math.max(r, g, b) - Math.min(r, g, b) > 40) colour++;
            }
          let band = 0;
          for (let x = 0; x < 256; x += 4) {
            const [r, g, b] = at(x, 60);
            if (g > r + 20 || b > r + 20 || r + g + b > 600) band++;
          }
          let topBlack = 0;
          for (let x = 0; x < 256; x += 4) if (at(x, 10).every((v) => v < 16)) topBlack++;
          // Near-white pixels (every channel ≥ 235: the silhouettes, the white sparkles) by place, for the box check.
          const whites: [number, number][] = [];
          for (let y = 0; y < 144; y++) for (let x = 0; x < 256; x++) if (at(x, y).every((v) => v >= 235)) whites.push([x, y]);
          resolve({ white, band, topBlack, colour, whites });
        }),
      ),
  );
}

test('svc-rare-candy: the evolution scene mid-swap and after, drawn whole-pixel', async () => {
  const project = test.info().project.name;
  test.setTimeout(300_000);
  const checks: string[] = [];
  const driver = pageDriver(page, SHOTS, `${project}-rare-candy`);
  const result = await runReplay(driver, read('svc-rare-candy.replay'), {
    registries,
    name: 'svc-rare-candy.replay',
    repeat: false,
    async beforeLine(line: ReplayLine) {
      // Before the wait that plays the scene out (`until app bag`).
      if (line.action.type !== 'until' || line.action.until.kind !== 'app' || line.action.until.app !== 'bag') return;
      // Mid-swap: the window is clamped (rows 40–120), both silhouettes are white.
      // Three swap frames: the white silhouettes (decomp: each form shrinking and growing about (128, 80))
      // stay inside the larger one's 80×80 picture at its scale, and fill a fair part of it. The swap's
      // DS frames 60, 90 and 120 (one a tick); the sprites' white fade is whole from frame 40.
      const waits = [60, 90, 120];
      for (const [i, wait] of waits.entries()) {
        const mid = await stepUntil('swap', i ? 0 : wait);
        if (i) await page.evaluate((n) => window.openSinnohGame!.advance(n), wait - waits[i - 1]!);
        const v = i ? (JSON.parse(await page.evaluate(() => JSON.stringify(window.openSinnohGame!.snapshot().app))) as EvolutionView) : mid;
        expect(v.window).toEqual({ top: 40, bottom: 120 });
        expect(v.sprites.map((s) => s.fade)).toEqual([{ level: 16, color: 'white' }, { level: 16, color: 'white' }]);
        await expect(page.locator('[data-screen="evolution"] .ds-scene-canvas')).toBeVisible();
        const swap = await scenePixels();
        await page.screenshot({ path: `${SHOTS}/${project}-evolve-swap-${i}.png` });
        // Inside the larger form's 80×80 picture at its scale about (128, 80) and outside it.
        const half = (40 * Math.max(...v.sprites.map((s) => s.scale))) / 256;
        const inBox = ([x, y]: [number, number]) => Math.abs(x + 0.5 - 128) <= half + 1 && Math.abs(y + 0.5 - 80) <= half + 1;
        const inside = swap.whites.filter(inBox).length;
        const outside = swap.whites.length - inside;
        writeFileSync(`${SHOTS}/${project}-evolve-swap-${i}.json`, JSON.stringify({ scales: v.sprites.map((s) => s.scale), half, inside, outside }));
        // The silhouettes are drawn at their size: most of the white is in the box, and a fair share of it is white.
        expect(inside).toBeGreaterThan(outside * 2);
        expect(inside).toBeGreaterThan(half * half * 0.2);
        expect(swap.band).toBeGreaterThan(40);
        expect(swap.topBlack).toBeGreaterThan(60);
      }
      // The new Pokémon in colour with the window open again ("Congratulations!").
      const after = await stepUntil('congratulations', 0);
      expect(after.sprites[1]!.scale).toBe(256);
      const done = await scenePixels();
      await page.screenshot({ path: `${SHOTS}/${project}-evolve-done.png` });
      expect(done.colour).toBeGreaterThan(200);
      // The scene is a capped window on the desktop, the whole view on the phone.
      const box = await page.locator('.ds-scene-stage').boundingBox();
      const viewport = page.viewportSize()!;
      // (whole device pixels per DS pixel: 390 CSS px at ×3 → 4 device px → 341 CSS px)
      if (project === 'phone') expect(box!.width).toBeGreaterThan(viewport.width * 0.85);
      else expect(box!.width).toBeLessThan(viewport.width * 0.8);
      expect(box!.width % 256 === 0 || project === 'phone').toBe(true);
      checks.push('scene');
    },
  });
  expect(result.error).toBeUndefined();
  expect(result.ok).toBe(true);
  expect(checks).toEqual(['scene']);
  expect(errors).toEqual([]);
});

test('m2-evolve: after a won battle Piplup evolves into Prinplup and learns Metal Claw, and the field fades in', async () => {
  const project = test.info().project.name;
  test.setTimeout(300_000);
  // A view the battle and the evolution fill (a bigger one shows them in a window over the field).
  await page.setViewportSize({ width: 960, height: 540 });
  const driver = pageDriver(page, SHOTS, `${project}-m2-evolve`);
  /** The black over the field, 0 to 255; null once it is gone. */
  const black = () =>
    page.evaluate(async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const c = document.getElementById('battle-canvas') as HTMLCanvasElement;
      return c.hidden ? null : c.getContext('2d')!.getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3]!;
    });
  const fade: (number | null)[] = [];
  const text = read('m2-evolve.replay');
  /** The line after the scene. */
  const back = text.split('\n').indexOf('until app none 3000') + 2;
  const result = await runReplay(driver, text, {
    registries,
    name: 'm2-evolve.replay',
    repeat: false,
    async beforeLine(line: ReplayLine) {
      // The replay runs without drawing: a frame in the battle and one in the scene.
      if (line.action.type === 'battle-auto' || line.line === back - 1) await black();
      if (line.line !== back) return;
      fade.push(await black());
      for (const n of [3, 8]) {
        await page.evaluate((t) => window.openSinnohGame!.advance(t), n);
        fade.push(await black());
      }
    },
  });
  const [first, later, last] = fade as [number, number, null];
  expect(first).toBeGreaterThan(200);
  expect(later).toBeLessThan(first);
  expect(last).toBeNull();
  expect(result.error).toBeUndefined();
  expect(result.ok).toBe(true);
  expect(errors).toEqual([]);
});

/** A wild battle on Route 202 in the window a big view gives it. */
const windowBattle = (party: string) => `${party}
set var platinum:VAR_ROUTE_202_STATE 1
warp platinum:MAP_HEADER_ROUTE_202 178 827 up
until idle
+0 evolve auto
+0 wild battle
${'+0 press up\n+30 release up\n+0 press down\n+30 release down\n'.repeat(4)}until battle 900
`;

test('a battle in its window that ends in an evolution or a blackout: the screen goes black for it and the field is not bared', async () => {
  const project = test.info().project.name;
  test.skip(project !== 'desktop', 'a phone shows no window');
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  /** From the exit's first tick on, each tick drawn: the battle canvas's opacity in its middle (the window) and its corner (the dim), and what is on screen. */
  const end = async (party: string) => {
    const result = await runReplay(pageDriver(page, SHOTS, `${project}-window`), windowBattle(party), { registries, name: 'window.replay', repeat: false });
    expect(result.error).toBeUndefined();
    // The replay ran without drawing: the battle's art, and a frame of it, before its end.
    await waitForScene(page);
    return page.evaluate(async () => {
      const g = window.openSinnohGame!;
      const { game } = window.openSinnohApp!;
      const c = document.getElementById('battle-canvas') as HTMLCanvasElement;
      const drawn = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const step = (i: number) => {
        if (i % 4 === 0) g.press('a');
        else if (i % 4 === 2) g.release('a');
        g.advance(1);
      };
      let i = 0;
      while (!game.afterBattle() && i < 9000) step(i++);
      const seen: { middle: number; corner: number; on: string }[] = [];
      for (let n = 0; n < 3000 && !(seen.length && c.hidden); n++) {
        const on = game.inBattle() ? 'battle' : game.app() ? 'evolution' : game.blackOutScreen() ? 'blackout' : 'field';
        // The scene itself is not sampled.
        if (on !== 'evolution' || seen.at(-1)?.on !== 'evolution') {
          await drawn();
          const alpha = (x: number, y: number) => (c.hidden ? 0 : c.getContext('2d')!.getImageData(x, y, 1, 1).data[3]!);
          seen.push({ middle: alpha(c.width >> 1, c.height >> 1), corner: alpha(2, 2), on });
        }
        step(i++);
      }
      return seen;
    });
  };

  const dim = Math.round(0.55 * 255);
  const evolution = await end('party 0 platinum:SPECIES_PIPLUP 15 platinum:MOVE_POUND platinum:MOVE_BUBBLE platinum:MOVE_PECK\nset state party[0].exp 2534');
  const exit = evolution.filter((s) => s.on === 'battle');
  expect(exit.length).toBeGreaterThan(8);
  for (const s of exit) {
    expect(s.middle).toBe(255);
    expect(Math.abs(s.corner - dim)).toBeLessThanOrEqual(1);
  }
  // Under the scene only the window's black stands (the scene dims the field itself); then both lift from the field.
  expect(evolution.find((s) => s.on === 'evolution')).toMatchObject({ middle: 255, corner: 0 });
  const back = evolution.filter((s) => s.on === 'field').map((s) => s.middle);
  expect(back.length).toBeGreaterThan(5);
  expect(back).toEqual([...back].sort((a, b) => b - a));
  expect(back[0]).toBeGreaterThan(200);

  const blackout = await end('party 0 platinum:SPECIES_PIPLUP 5\nset state party[0].hp 1');
  const lost = blackout.filter((s) => s.on === 'battle');
  expect(lost.length).toBeGreaterThan(8);
  for (const s of blackout.filter((s) => s.on !== 'blackout')) expect(s.middle).toBe(255);
  expect(lost.at(-1)!.corner).toBeGreaterThan(230);
  // The blackout's own black takes over with no field between.
  expect(blackout.filter((s) => s.on === 'field').every((s) => s.corner === 255)).toBe(true);
  expect(blackout.at(-1)!.on).toBe('blackout');
  expect(errors).toEqual([]);
});
