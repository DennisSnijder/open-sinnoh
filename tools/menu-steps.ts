/**
 * What one step of the cursor costs the main thread in the menus: script, style, layout and paint, by Chrome's own trace.
 * On the fixture pack and the bridge's clock, with a bag of 160 rows; `*-art` scenes have stand-ins for the ROM's menu art
 * (tests/browser/menu-art.ts). The Original menus only: the bridge keeps to them. Steps take turns with ticks that change nothing, and what such a tick costs comes off, so a
 * number is the step's own. Medians, in µs: compare builds only on the same quiet machine.
 *
 *   tsx tools/browser-server.ts 4500 (builds and serves), then: tsx tools/menu-steps.ts --url=http://127.0.0.1:4500
 *   --scenes=bag,start  only those    --steps=80  steps per scene (40)    --rate=4  the CPU slowed down
 *   --phone  a phone's screen          --parts  what each number is made of
 */
import { chromium, type Page } from '@playwright/test';
import { menuArt } from '../tests/browser/menu-art.ts';
import { SETUP_DONE } from '../tests/browser/intro.ts';
import { browserExecutable } from './browser.ts';

const args = process.argv.slice(2);
const option = (name: string, or: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? or;
const URL = option('url', 'http://127.0.0.1:4500');
const STEPS = Number(option('steps', '40'));
const RATE = Number(option('rate', '1'));
const only = option('scenes', '').split(',').filter(Boolean);

/** `open`: the buttons (one letter) and start menu entries that lead there. */
const SCENES: { name: string; open: string[]; art?: boolean }[] = [
  { name: 'start', open: ['x'] },
  { name: 'start-art', open: ['x'], art: true },
  { name: 'bag', open: ['x', 'bag'] },
  { name: 'bag-art', open: ['x', 'bag'], art: true },
  { name: 'action-menu', open: ['x', 'bag', 'a'], art: true },
];

/** The browser's work after the script: up to the layers it hands to the compositor. The hand-over (`Commit`) stands apart, since it also waits for the compositor's thread. */
const RENDERING = ['UpdateLayoutTree', 'Layout', 'PrePaint', 'Paint', 'Layerize'];

interface TraceEvent {
  name: string;
  cat: string;
  ph: string;
  pid: number;
  tid: number;
  ts: number;
  dur?: number;
  tdur?: number;
  args: { data?: { message?: string } };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2;
};

async function toScreen(page: Page, { open, art }: (typeof SCENES)[number]): Promise<void> {
  await page.goto(`${URL}/?replay&packs=fixture`);
  await page.waitForFunction(() => window.openSinnohGame?.ready === true, undefined, { timeout: 60_000 });
  if (art) await menuArt(page);
  await page.evaluate(() => {
    const [g, { game }] = [window.openSinnohGame!, window.openSinnohApp!];
    for (let i = 0; i < 2000 && !(game.canSave() && !game.scripts.running()); i++) {
      if (i % 8 === 0) g.press('a');
      g.advance(1);
      g.release('a');
    }
    const items = [...game.registries.items.values()].filter((i) => i.pocket === 'items');
    game.state.bag.items = Array.from({ length: 160 }, (_, i) => ({ item: items[i % items.length]!.id, count: i + 1 }));
  });
  for (const to of open) {
    await page.evaluate((to) => {
      const g = window.openSinnohGame!;
      if (to.length === 1) {
        g.press(to as 'x');
        g.advance(1);
        g.release(to as 'x');
      } else g.tap(`entry:${(window.openSinnohApp!.game.app() as { entries: { id: string }[] }).entries.findIndex((e) => e.id === to)}`);
      g.advance(3);
    }, to);
    await page.waitForTimeout(500);
  }
}

/** `n` steps, each followed by a tick without one; two frames for each. The console's marks say which is which in the trace. */
const takeSteps = (page: Page, n: number) =>
  page.evaluate(async (n) => {
    const g = window.openSinnohGame!;
    const { ui } = window.openSinnohApp!;
    const draw = ui.frame;
    ui.frame = () => {
      console.time('script');
      draw.call(ui);
      console.timeEnd('script');
    };
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    for (let i = 0; i < n * 2; i++) {
      const step = i % 2 === 0;
      console.timeStamp(step ? 'step' : 'idle');
      if (step) g.press(i % 40 < 32 ? 'down' : 'up');
      console.time('script');
      g.advance(1);
      console.timeEnd('script');
      g.release('down');
      g.release('up');
      await frame();
      await frame();
    }
    console.timeStamp('end');
    ui.frame = draw;
  }, n);

type Costs = Record<string, number>;

/** What happened between one mark and the next, in µs. Styles and layouts the script asked for are in its time already. */
function costs(events: TraceEvent[]): Costs {
  const row: Costs = { script: 0, Commit: 0, ...Object.fromEntries(RENDERING.map((k) => [k, 0])) };
  const spans: [number, number][] = [];
  let began = 0;
  for (const e of events.filter((e) => e.name === 'script')) {
    if (/[bSB]/.test(e.ph)) began = e.ts;
    else spans.push([began, e.ts]);
  }
  for (const [a, b] of spans) row.script! += b - a;
  for (const e of events) if (e.ph === 'X' && e.name in row && !spans.some(([a, b]) => e.ts >= a && e.ts <= b)) row[e.name]! += e.tdur ?? e.dur ?? 0;
  return { total: row.script! + RENDERING.reduce((n, k) => n + row[k]!, 0), ...row };
}

async function measure(page: Page): Promise<Costs> {
  const cdp = await page.context().newCDPSession(page);
  if (RATE > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
  await takeSteps(page, 12);
  const events: TraceEvent[] = [];
  cdp.on('Tracing.dataCollected', (d) => events.push(...(d.value as unknown as TraceEvent[])));
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'blink.console', 'disabled-by-default-devtools.timeline'], excludedCategories: ['*'] } });
  await takeSteps(page, STEPS);
  await cdp.send('Tracing.end');
  await done;
  await cdp.detach();
  const first = events.find((e) => e.args.data?.message === 'step')!;
  const main = events.filter((e) => e.pid === first.pid && e.tid === first.tid).sort((a, b) => a.ts - b.ts);
  const marks = main.filter((e) => e.name === 'TimeStamp');
  const rows: Record<string, Costs[]> = { step: [], idle: [] };
  marks.slice(0, -1).forEach((m, i) => rows[m.args.data!.message!]!.push(costs(main.filter((e) => e.ts >= m.ts && e.ts < marks[i + 1]!.ts))));
  return Object.fromEntries(Object.keys(rows.step![0]!).map((k) => [k, median(rows.step!.map((r) => r[k]!)) - median(rows.idle!.map((r) => r[k]!))]));
}

const browser = await chromium.launch({ executablePath: browserExecutable(), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const scene of SCENES.filter((s) => !only.length || only.includes(s.name))) {
  const context = await browser.newContext(args.includes('--phone') ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 } });
  await context.addInitScript('globalThis.__name = (f) => f'); // tsx names the functions this sends to the page
  await context.addInitScript((setup) => {
    // The field behind the menu draws nothing: software GL would hold every frame up for 100 ms.
    for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const) WebGL2RenderingContext.prototype[f] = () => {};
    for (const [k, v] of Object.entries(setup)) localStorage.setItem(k, v);
  }, SETUP_DONE);
  const page = await context.newPage();
  await toScreen(page, scene);
  const { total, Commit, ...parts } = await measure(page);
  const us = (n: number) => `${n.toFixed(0)} µs`;
  console.log(`${scene.name.padEnd(12)} ${us(total!).padStart(8)} a step, and ${us(Commit!)} to hand it over${args.includes('--parts') ? `   (${Object.entries(parts).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ')})` : ''}`);
  await context.close();
}
await browser.close();
