/**
 * The battle on a phone in portrait (real ROM: OPENSINNOH_NDS_ROM; skipped without it): the stage over the command
 * deck (packages/app/src/battle/stage.ts) uses the whole view, with and without the touch controls, at 390×844 and
 * 375×667. Nothing overlaps (healthboxes, battlers, HUD, card), no part of the view is bare, every button is a
 * finger's size, a move's particles are drawn on the battler they are for, and the battle's bag and party fill the
 * view too. No screenshots are kept (ROM content).
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type { BattleView, Registries } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { loadGamePacks, runReplay } from '@opensinnoh/game';
import { romSlice } from '../rom.ts';
import { seedRomImport } from './seed.ts';
import { pageDriver, waitForScene } from '../../packages/cli/src/browser.ts';

const ROM = process.env.OPENSINNOH_NDS_ROM;

test.describe.configure({ mode: 'serial' });
test.skip(!ROM, 'OPENSINNOH_NDS_ROM is not set');

let registries: Registries;
let context: BrowserContext;
let page: Page;
const errors: string[] = [];

test.beforeAll(async ({ browser }, info) => {
  test.skip(info.project.name !== 'phone', 'the spec sets its own phone sizes');
  test.setTimeout(420_000);
  registries = loadGamePacks([romSlice().pack]).registries;
  context = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await seedRomImport(page);
});

test.afterAll(async () => {
  await context?.close();
});

const WILD = `party 0 platinum:SPECIES_CHIMCHAR 10 platinum:MOVE_EMBER platinum:MOVE_SCRATCH platinum:MOVE_LEER
party 1 platinum:SPECIES_STARLY 9
give item platinum:ITEM_POTION 4
set var platinum:VAR_ROUTE_202_STATE 1
warp platinum:MAP_HEADER_ROUTE_202 178 827 up
until idle
${'+0 press up\n+30 release up\n+0 press down\n+30 release down\n'.repeat(8)}until battle 900
`;
const TWINS = `party 0 platinum:SPECIES_STARAVIA 25
party 1 platinum:SPECIES_MONFERNO 25
warp platinum:MAP_HEADER_ROUTE_204_NORTH 176 685 up
until idle
+0 press up
until position 176 683
+0 release up
advance text 3000
until battle 3000
`;

const frames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

async function commandPrompt(replay: string, name: string): Promise<void> {
  await page.goto('/?replay');
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  const result = await runReplay(pageDriver(page, 'test-artifacts/battle-portrait', 'portrait'), replay, { registries, name, seed: 1, repeat: false });
  expect(result.error ?? null).toBeNull();
  const kind = await page.evaluate(() => {
    const g = window.openSinnohGame!;
    for (let i = 0; i < 3000 && g.battleView()?.prompt?.kind !== 'command'; i++) g.advance(1);
    return g.battleView()?.prompt?.kind;
  });
  expect(kind).toBe('command');
  await waitForScene(page);
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const overlaps = (a: Box, b: Box) => a.x + 0.5 < b.x + b.width && b.x + 0.5 < a.x + a.width && a.y + 0.5 < b.y + b.height && b.y + 0.5 < a.y + a.height;
const inside = (a: Box, b: Box) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.width <= b.x + b.width + 0.5 && a.y + a.height <= b.y + b.height + 0.5;

/** The battlers' centres on the DS (scene.ts POS, DOUBLES_POS), the foes first. */
const SPOTS = { single: [[192, 50], [64, 112]], double: [[216, 50], [176, 42], [40, 112], [80, 120]] };

function measure(doubles: boolean) {
  return page.evaluate((spots) => {
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const info = window.openSinnohApp!.battleScene();
    const canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
    const at = box(canvas);
    const dpr = canvas.width / at.width;
    const g = canvas.getContext('2d')!;
    const card = document.querySelector('.battle-card')!;
    // The stage's rows and columns by their edges and middle: bare where nothing or only black is drawn.
    const stage = info.rect;
    const bare: string[] = [];
    const px = g.getImageData(0, 0, canvas.width, Math.floor(stage.height * dpr)).data;
    const W = canvas.width;
    const lit = (x: number, y: number) => {
      const i = (y * W + x) * 4;
      return px[i + 3] === 255 && px[i]! + px[i + 1]! + px[i + 2]! > 60;
    };
    for (let y = 0; y < Math.floor(stage.height * dpr); y += 4) if (![1, W >> 2, W >> 1, W - 2].some((x) => lit(x, y))) bare.push(`row ${y}`);
    // A flat band: this many device rows in one colour over the whole width.
    let flat = 0;
    let run = 0;
    for (let y = 0; y < Math.floor(stage.height * dpr); y++) {
      const c = (x: number) => px[(y * W + x) * 4]! * 65536 + px[(y * W + x) * 4 + 1]! * 256 + px[(y * W + x) * 4 + 2]!;
      const prev = (x: number) => px[((y - 1) * W + x) * 4]! * 65536 + px[((y - 1) * W + x) * 4 + 1]! * 256 + px[((y - 1) * W + x) * 4 + 2]!;
      const one = [1, W >> 2, W >> 1, W - 2].every((x) => c(x) === c(1)) && y > 0 && c(1) === prev(1);
      run = one ? run + 1 : 0;
      flat = Math.max(flat, run);
    }
    const strip = [...document.querySelectorAll<HTMLElement>('.controls button')].filter((b) => b.getClientRects().length).map((b) => b.getBoundingClientRect().top);
    return {
      view: { x: 0, y: 0, width: innerWidth, height: innerHeight },
      canvas: at,
      stage,
      dpr,
      scale: info.scale,
      card: box(card),
      buttons: [...card.querySelectorAll('.bc-button')].map((b) => ({ name: b.className, rect: box(b) })),
      hud: [...document.querySelectorAll<HTMLElement>('.hud-button')].filter((b) => b.getClientRects().length).map(box),
      healthboxes: info.healthboxes.map((h) => ({ battler: h.battler, rect: h.rect })),
      battlers: spots.map(([x, y]) => info.drawnAt(x!, y!)),
      controlsTop: strip.length ? Math.min(...strip) : null,
      bare,
      flat: flat / dpr,
    };
  }, SPOTS[doubles ? 'double' : 'single']);
}

const VIEWS = [
  { width: 390, height: 844 },
  { width: 375, height: 667 },
];

async function checkLayout(doubles: boolean, label: string, controls: boolean): Promise<void> {
  const m = await measure(doubles);
  const count = doubles ? 4 : 2;
  expect(m.controlsTop !== null, `${label}: touch controls`).toBe(controls);
  // The composition: the stage from the view's top to the card, the card down to the controls or the view's bottom.
  expect.soft(m.stage.y, `${label}: the stage starts at the top`).toBeLessThanOrEqual(0.5);
  expect.soft(m.stage.width, `${label}: the stage spans the view`).toBeCloseTo(m.view.width, 0);
  expect.soft(Math.abs(m.card.y - (m.stage.y + m.stage.height)), `${label}: the card rests on the stage`).toBeLessThan(1);
  expect.soft(m.canvas.y + m.canvas.height - (m.card.y + m.card.height), `${label}: the card ends the view`).toBeLessThan(2);
  if (m.controlsTop !== null) expect.soft(m.card.y + m.card.height, `${label}: the card clear of the controls`).toBeLessThanOrEqual(m.controlsTop);
  expect.soft(m.bare, `${label}: bare rows`).toEqual([]);
  expect.soft(m.flat, `${label}: the tallest flat band of the stage`).toBeLessThan(24);
  // The healthboxes: whole, apart, clear of the HUD's buttons and the card.
  expect.soft(m.healthboxes, `${label}: healthboxes`).toHaveLength(count);
  const stage = { ...m.stage, width: m.view.width };
  m.healthboxes.forEach((h, i) => {
    expect.soft(inside(h.rect, stage), `${label}: healthbox ${h.battler} ${JSON.stringify(h.rect)} in the stage`).toBe(true);
    for (const b of m.hud) expect.soft(overlaps(h.rect, b), `${label}: healthbox ${h.battler} under a HUD button`).toBe(false);
    // The boxes of one side overlap by their thin edges on the DS too: their name rows must not.
    for (const o of m.healthboxes.slice(i + 1)) expect.soft(Math.abs(o.rect.y - h.rect.y), `${label}: healthboxes ${h.battler} and ${o.battler}`).toBeGreaterThan(16);
  });
  // The battlers: inside the stage, at least the DS's height apart, the foes' centres clear of the HUD.
  const k = m.scale / m.dpr;
  for (const b of m.battlers) {
    expect.soft(b.x, `${label}: battler`).toBeGreaterThan(24 * k);
    expect.soft(b.x, `${label}: battler`).toBeLessThan(m.view.width - 24 * k);
    for (const h of m.hud) expect.soft(overlaps({ x: b.x - 16 * k, y: b.y - 16 * k, width: 32 * k, height: 32 * k }, h), `${label}: battler under the HUD`).toBe(false);
  }
  expect.soft(m.battlers.at(-1)!.y - m.battlers[0]!.y, `${label}: the two sides apart`).toBeGreaterThanOrEqual(62 * k);
  // Targets.
  for (const b of m.buttons) {
    expect.soft(inside(b.rect, m.card), `${label}: ${b.name} in the card`).toBe(true);
    expect.soft(Math.min(b.rect.width, b.rect.height), `${label}: ${b.name} is a finger's size`).toBeGreaterThanOrEqual(43.5);
  }
}

for (const doubles of [false, true])
  test(`${doubles ? 'doubles' : 'singles'}: the stage and the deck fill the view, with and without the touch controls`, async () => {
    test.setTimeout(300_000);
    errors.length = 0;
    await page.setViewportSize(VIEWS[0]!);
    await commandPrompt(doubles ? TWINS : WILD, doubles ? 'portrait-doubles' : 'portrait-singles');
    for (const controls of [true, false]) {
      // A physical key puts the touch controls away.
      if (!controls) await page.keyboard.press('ArrowUp');
      for (const view of VIEWS) {
        await page.setViewportSize(view);
        await frames();
        await waitForScene(page);
        const label = `${view.width}×${view.height}${controls ? '' : ' without controls'}`;
        await checkLayout(doubles, `${label}, commands`, controls);
        await page.locator('.bc-fight').click();
        await expect(page.locator('.bc-back')).toBeVisible();
        await frames();
        await checkLayout(doubles, `${label}, moves`, controls);
        await page.locator('.bc-back').click();
        // The replay page's game only moves when told.
        await page.evaluate(() => window.openSinnohGame!.advance(3));
        await expect(page.locator('.bc-fight')).toBeVisible();
      }
    }
    expect(errors).toEqual([]);
  });

test("Ember's flames are drawn on the foe", async () => {
  test.setTimeout(300_000);
  await page.setViewportSize(VIEWS[0]!);
  await commandPrompt(WILD, 'portrait-ember');
  // The game holds between the steps: the canvas with the animation's particles, and the same view without them.
  const hit = await page.evaluate(async (chimchar) => {
    const g = window.openSinnohGame!;
    g.battleChoose({ kind: 'move', slot: 0 });
    const battle = window.openSinnohApp!.game.battle as unknown as { view(): BattleView };
    const canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const read = () => canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < 1500; i++) {
      g.advance(1);
      const v = g.battleView();
      if (!v?.anim || !v.message?.text.includes(chimchar) || v.anim.particles.length < 6) continue;
      // The particles' centre in the DS's own coordinates, by how much of the screen each covers (m: a unit quad's matrix).
      const parts = v.anim.particles.map(({ m, alpha }) => ({ x: m[4] + (m[0] + m[2]) / 2, y: m[5] + (m[1] + m[3]) / 2, w: alpha * Math.abs(m[0] * m[3] - m[1] * m[2]) }));
      const all = parts.reduce((n, p) => n + p.w, 0);
      const ds = { x: parts.reduce((n, p) => n + p.x * p.w, 0) / all, y: parts.reduce((n, p) => n + p.y * p.w, 0) / all };
      // Once the flames have reached the foe.
      if (Math.abs(ds.x - 192) > 16) continue;
      await frame();
      // Drawing them is what loads their pictures.
      while (window.openSinnohApp!.sceneLoading()) await frame();
      await frame();
      const shown = read();
      const view = battle.view.bind(battle);
      battle.view = () => ({ ...view(), anim: { ...view().anim!, particles: [] } }) as BattleView;
      await frame();
      const plain = read();
      battle.view = view;
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (let p = 0; p < shown.length; p += 4)
        if (shown[p] !== plain[p] || shown[p + 1] !== plain[p + 1] || shown[p + 2] !== plain[p + 2]) {
          sx += (p / 4) % canvas.width;
          sy += Math.floor(p / 4 / canvas.width);
          n++;
        }
      const box = canvas.getBoundingClientRect();
      const dpr = canvas.width / box.width;
      const info = window.openSinnohApp!.battleScene();
      return { ds, n, drawn: { x: box.x + sx / n / dpr, y: box.y + sy / n / dpr }, foe: info.drawnAt(192, 50), expected: info.drawnAt(ds.x, ds.y), k: info.scale / dpr };
    }
    return null;
  }, registries.species.get('platinum:SPECIES_CHIMCHAR' as Id)!.name);
  expect(hit, 'Ember reached the foe').not.toBeNull();
  expect(hit!.n).toBeGreaterThan(200);
  // Where the DS has them about the foe, within a few DS px.
  expect(Math.abs(hit!.drawn.x - hit!.foe.x) / hit!.k, JSON.stringify(hit)).toBeLessThan(28);
  expect(Math.abs(hit!.drawn.y - hit!.foe.y) / hit!.k, JSON.stringify(hit)).toBeLessThan(36);
  expect(Math.abs(hit!.drawn.y - hit!.expected.y) / hit!.k, JSON.stringify(hit)).toBeLessThan(16);
});

test('a trainer who comes back to speak stands whole in the view', async () => {
  test.setTimeout(300_000);
  await commandPrompt(WILD, 'portrait-trainer');
  for (const view of VIEWS) {
    await page.setViewportSize(view);
    // The battle as it stands, but for the trainer where the controller has it speak (32 px right of the foe's place), and without it.
    const edges = await page.evaluate(async () => {
      const battle = window.openSinnohApp!.game.battle as unknown as { view(): BattleView };
      const own = battle.view.bind(battle);
      const canvas = document.getElementById('battle-canvas') as HTMLCanvasElement;
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const read = async (speaker: BattleView['enemyTrainer'], foe = false) => {
        battle.view = () => {
          const v = own();
          return { ...v, battlers: v.battlers.filter((b) => foe || b.side !== 'enemy'), enemyTrainer: speaker };
        };
        await frame();
        while (window.openSinnohApp!.sceneLoading()) await frame();
        await frame();
        return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      const drawn = async (foe: boolean) => {
        const shown = await read({ class: 'platinum:TRAINER_CLASS_LEADER_ROARK' as Id, dx: 32 }, foe);
        const plain = await read(null, foe);
        let [left, right] = [Infinity, -1];
        for (let p = 0; p < shown.length; p += 4)
          if (shown[p] !== plain[p] || shown[p + 1] !== plain[p + 1] || shown[p + 2] !== plain[p + 2]) {
            left = Math.min(left, (p / 4) % canvas.width);
            right = Math.max(right, (p / 4) % canvas.width);
          }
        return { left, right };
      };
      const [alone, beside] = [await drawn(false), await drawn(true)];
      battle.view = own;
      return { ...alone, beside, width: canvas.width, k: window.openSinnohApp!.battleScene().scale };
    });
    expect(edges.right - edges.left, `${view.width}×${view.height}: ${JSON.stringify(edges)}`).toBeGreaterThan(24 * edges.k);
    // The picture's own margin is left between it and the edge.
    expect(edges.right, `${view.width}×${view.height}: ${JSON.stringify(edges)}`).toBeLessThan(edges.width - edges.k);
    // With its Pokémon out it stays beside it, where the DS has it.
    if (view === VIEWS[0]) expect(edges.beside.left, JSON.stringify(edges)).toBeGreaterThan(edges.left + 16 * edges.k);
  }
  await page.setViewportSize(VIEWS[0]!);
  expect(errors).toEqual([]);
});

test("the battle's bag and party fill the view", async () => {
  test.setTimeout(300_000);
  await page.setViewportSize(VIEWS[0]!);
  await commandPrompt(WILD, 'portrait-sheets');
  const open = async (kind: 'bag' | 'party') => {
    await page.evaluate((k) => window.openSinnohGame!.battleChoose({ kind: k }), kind);
    await page.evaluate(() => window.openSinnohGame!.advance(20));
    await expect(page.locator(`[data-screen="${kind}"]`)).toBeVisible();
    await waitForScene(page);
  };
  const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!;
  await open('bag');
  const main = await box('#battle-canvas');
  const bag = await box('[data-screen="bag"]');
  const list = await box('[data-screen="bag"] .item-list');
  expect(bag.width).toBeGreaterThan(main.width - 2);
  expect(main.y + main.height - (bag.y + bag.height)).toBeLessThan(2);
  expect(list.height).toBeGreaterThan(main.height / 2);
  expect((await box('[data-screen="bag"] .item-row')).height).toBeGreaterThanOrEqual(32);
  await page.evaluate(() => {
    const g = window.openSinnohGame!;
    g.press('b');
    g.advance(2);
    g.release('b');
    for (let i = 0; i < 300 && g.battleView()?.prompt?.kind !== 'command'; i++) g.advance(1);
  });
  await open('party');
  const last = page.locator('[data-screen="party"] .party-slot').last();
  const first = await box('[data-screen="party"] .party-slot');
  const bottom = (await last.boundingBox())!;
  expect(first.width).toBeGreaterThan(main.width / 2);
  expect(bottom.y + bottom.height - first.y).toBeGreaterThan(main.height / 2);
});
