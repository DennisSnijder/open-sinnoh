/**
 * Mod code in the browser (packages/sandbox worker-engine.ts), on the fixture: the page is cross-origin isolated, so
 * the sandbox runs in a Worker answered through a SharedArrayBuffer; a call stuck in a built-in function (a search in
 * a long string, which no interrupt check stops) is stopped at the time limit instead of freezing the page; and
 * demo-mod's Tally runs on the Pokétch through it, its state saved as headless.
 */
import { expect, test, type Page } from '@playwright/test';
import type { GameState } from '@opensinnoh/contracts';

type WorkerEngine = typeof import('../../packages/sandbox/src/worker-engine.ts');

async function open(page: Page, url: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  await page.waitForFunction(() => window.openSinnohGame?.ready === true);
  return errors;
}

test('the page is isolated and the Worker sandbox stops a call stuck in a built-in function', async ({ page }) => {
  await open(page, '/?packs=fixture&replay');
  const r = await page.evaluate(async () => {
    const m = (await new Function('return import("/__test/sandbox-worker.js")')()) as WorkerEngine;
    const engine = await m.loadWorkerSandboxEngine(300);
    // About 7 s in one lastIndexOf call: between two interrupt checks, so the budget never sees it.
    const s = engine.create({
      mod: 'stuck',
      source: `const s = 'ab'.repeat(1 << 17);
        export function slow() { return s.lastIndexOf('ba'.repeat(1 << 16) + 'x'); }
        export function add(a, b) { return a + b; }`,
      limits: { memoryBytes: 8 << 20 },
    });
    const sum = s.call('add', 2, 3);
    const failure = (f: () => unknown) => {
      try {
        f();
        return null;
      } catch (e) {
        return { name: (e as Error).name, kind: (e as { kind?: string }).kind, message: (e as Error).message };
      }
    };
    const start = performance.now();
    const slow = failure(() => s.call('slow'));
    const ms = performance.now() - start;
    const after = failure(() => s.call('add', 1, 1));
    // Another engine (another Worker) is unharmed.
    const fresh = (await m.loadWorkerSandboxEngine()).create({ mod: 'ok', source: 'export function f(x) { return { twice: x * 2 }; }' }).call('f', 21);
    return { isolated: crossOriginIsolated, sum, slow, ms, after, fresh };
  });
  expect(r.isolated).toBe(true);
  expect(r.sum).toBe(5);
  expect(r.slow).toEqual({ name: 'SandboxError', kind: 'timeout', message: 'mod stuck: slow ran too long and was stopped: still running after 300 ms (a built-in function on a very large input?)' });
  expect(r.ms).toBeGreaterThanOrEqual(300);
  expect(r.ms).toBeLessThan(1500);
  expect(r.after).toMatchObject({ kind: 'timeout', message: expect.stringContaining('its worker was stopped') });
  expect(r.fresh).toEqual({ twice: 42 });
});

test("demo-mod's Tally runs on the Pokétch through the Worker sandbox, its state in the save", async ({ page }) => {
  const errors = await open(page, '/?packs=fixture,demo-mod&replay');
  const state = await page.evaluate(async () => {
    const g = window.openSinnohGame!;
    // The first save the game can make: past the opening scene, whose message waits for A.
    let save: { state: GameState } | null = null;
    for (let i = 0; i < 600 && !save; i++) {
      try {
        save = JSON.parse(g.save()) as { state: GameState };
      } catch {
        g.press('a');
        g.advance(1);
        g.release('a');
        g.advance(1);
      }
    }
    if (!save) throw new Error('the game never got to a point where it can save');
    Object.assign(save.state.poketch, { enabled: true, apps: ['fixture:POKETCH_APPID_DIGITALWATCH', 'demo-mod:APP_TALLY'], current: 'demo-mod:APP_TALLY' });
    Object.assign(save.state.player, { zone: 'fixture:TOWN', x: 20, z: 25 });
    save.state.objects = [];
    g.load(JSON.stringify(save), 'arrival');
    g.advance(10);
    for (let i = 0; i < 2; i++) {
      g.touch(100, 120);
      g.advance(2);
      g.untouch();
      g.advance(2);
    }
    return { view: g.snapshot().poketch, saved: (JSON.parse(g.save()) as { state: GameState }).state.poketch };
  });
  expect(state.view?.info).toMatchObject({ taps: 2 });
  expect(state.saved.appState).toEqual({ 'demo-mod:APP_TALLY': { taps: 2, pressed: false, steps: 0, hp: '' } });
  expect(state.saved.appsOff).toBeUndefined();
  expect(errors).toEqual([]);
});
