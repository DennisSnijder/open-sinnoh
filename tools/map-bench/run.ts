/**
 * `pnpm tsx tools/map-bench/run.ts [--runs=5] [--scenes=city,isle,demo] [--rate=1] [--out=file.json] [--check]`
 *
 * What loading a map costs the page: the main thread's CPU ms (and its longest task) to build a map's chunks on a first
 * visit (`load`), coming back to it (`revisit`) and walking across it (`walk`), then for each the first frame's index of
 * what is overhead (`-look`) and its drawing (`-draw`), with what the workers took. From Chromium's own trace of every
 * task, so nothing that runs on the main thread is left out. `--check` also writes a digest of every mesh and a picture,
 * to compare two builds. The maps are the repository's own and a made-up city (scenes.ts); no ROM.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { browserExecutable } from '../browser.ts';
import { build, preview, type Plugin } from 'vite';

const args = process.argv.slice(2);
const option = (name: string, or: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? or;
const ROOT = resolve(import.meta.dirname, '../..');
const RUNS = Number(option('runs', '5'));
const PORT = Number(option('port', '4397'));
const OUT = resolve(option('out', join(ROOT, 'test-artifacts/map-bench.json')));
const outDir = join(ROOT, 'test-artifacts/map-bench-build');

const PACKS = ['demo', 'aurora-isle'];
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const packs = PACKS.map((id) => {
  const dir = join(ROOT, 'packs', id);
  return { id, data: JSON.parse(readFileSync(join(dir, 'data.json'), 'utf8')) as object, files: walk(dir).map((f) => relative(dir, f)).filter((f) => /\.(gltf|bin|png)$/.test(f) && !f.startsWith('source')) };
});
/** Serves the packs' files. */
const files: Plugin = {
  name: 'bench-packs',
  configurePreviewServer(server) {
    server.middlewares.use('/packs', (req, res) => {
      res.end(readFileSync(join(ROOT, 'packs', decodeURIComponent(req.url!.split('?')[0]!))));
    });
  },
};
const config = { configFile: false as const, root: import.meta.dirname, plugins: [files], logLevel: 'warn' as const, define: { __PACKS__: JSON.stringify(packs) }, worker: { format: 'es' as const }, build: { outDir, emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 5000, minify: !args.includes('--cpu') } };
await build(config);
const server = await preview({ ...config, preview: { host: '127.0.0.1', port: PORT, strictPort: true } });

interface Event { name: string; cat: string; ph: string; ts: number; dur?: number; tdur?: number; pid: number; tid: number; args: { name?: string } }
export interface Step { main: number; longest: number; worker: number }

/** Every task of the page's threads between a step's marks. */
function steps(trace: Buffer): Record<string, Step> {
  const { traceEvents } = JSON.parse(trace.toString()) as { traceEvents: Event[] };
  const marks = traceEvents.filter((e) => e.name.startsWith('bench:') && e.name !== 'bench:frame');
  const page = marks[0]!;
  const threads = new Map(traceEvents.filter((e) => e.name === 'thread_name' && e.pid === page.pid).map((e) => [e.tid, e.args.name!]));
  const tasks = traceEvents.filter((e) => e.pid === page.pid && e.ph === 'X' && e.name === 'RunTask');
  const out: Record<string, Step> = {};
  for (const start of marks.filter((e) => e.name.endsWith(':start'))) {
    const name = start.name.split(':')[1]!;
    const end = marks.find((e) => e.name === `bench:${name}:end`)!;
    const inside = tasks.filter((t) => t.ts > start.ts && t.ts < end.ts);
    const ms = (list: Event[]) => list.reduce((n, t) => n + (t.tdur ?? t.dur ?? 0), 0) / 1000;
    const main = inside.filter((t) => t.tid === page.tid);
    out[name] = { main: ms(main), longest: Math.max(0, ...main.map((t) => ms([t]))), worker: ms(inside.filter((t) => /Worker/.test(threads.get(t.tid) ?? ''))) };
  }
  return out;
}

interface Profile { nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number } }[]; samples?: number[]; timeDeltas?: number[]; startTime: number }
/** `--cpu`: the main thread's self time by function in each step (its numbers run high: sampling costs time too). */
function printCpu(profile: Profile, trace: Buffer): void {
  const marks = (JSON.parse(trace.toString()) as { traceEvents: Event[] }).traceEvents.filter((e) => e.name.startsWith('bench:') && e.name !== 'bench:frame');
  const names = new Map(profile.nodes.map((n) => [n.id, `${n.callFrame.functionName || '(anonymous)'}:${n.callFrame.lineNumber}`]));
  for (const start of marks.filter((e) => e.name.endsWith(':start'))) {
    const end = marks.find((e) => e.name === start.name.replace(':start', ':end'))!;
    const self = new Map<string, number>();
    let ts = profile.startTime;
    profile.samples!.forEach((id, i) => {
      ts += profile.timeDeltas![i]!;
      const name = names.get(id)!;
      if (ts > start.ts && ts < end.ts && !/^\((idle|program|root)\)/.test(name)) self.set(name, (self.get(name) ?? 0) + profile.timeDeltas![i]! / 1000);
    });
    console.log(`  ${start.name.split(':')[1]}: ${[...self].sort((a, b) => b[1] - a[1]).slice(0, 26).map(([n, v]) => `${n} ${v.toFixed(1)}`).join(', ')}`);
  }
}

const at = (xs: readonly number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? 0;
export interface Frames { frames: number; p50: number; p95: number; p99: number; max: number; slow: Record<string, number>; gc: number }

/** The stroll's frames: all of the main thread's CPU ms from one frame to the next, and what the slowest 5% of them were made of. */
function strollFrames(trace: Buffer): Frames {
  const { traceEvents } = JSON.parse(trace.toString()) as { traceEvents: Event[] };
  const marks = traceEvents.filter((e) => e.name === 'bench:frame').sort((a, b) => a.ts - b.ts);
  const page = marks[0]!;
  const mine = traceEvents.filter((e) => e.pid === page.pid && e.tid === page.tid);
  const cpu = (e: Event) => (e.tdur ?? e.dur ?? 0) / 1000;
  const tasks = mine.filter((e) => e.ph === 'X' && e.name === 'RunTask');
  const gcs = mine.filter((e) => e.ph === 'X' && (e.name === 'MinorGC' || e.name === 'MajorGC'));
  // performance.measure is an async pair (b, e).
  const parts = mine.filter((e) => e.name.startsWith('part:') && e.ph === 'b').map((b) => ({ name: b.name.slice(5), ts: b.ts, ms: (mine.find((e) => e.name === b.name && e.ph === 'e' && e.ts >= b.ts)!.ts - b.ts) / 1000 }));
  // A frame's tasks: from the task its mark is in to the one the next mark is in.
  const starts = marks.map((m) => tasks.filter((t) => t.ts <= m.ts).at(-1)?.ts ?? m.ts);
  const frames = starts.slice(0, -1).map((from, i) => {
    const to = starts[i + 1]!;
    const inside = <E extends { ts: number }>(list: E[]) => list.filter((e) => e.ts >= from && e.ts < to);
    const total = inside(tasks).reduce((n, t) => n + cpu(t), 0);
    const part = Object.fromEntries(['update', 'look', 'draw'].map((name) => [name, inside(parts).filter((p) => p.name === name).reduce((n, p) => n + p.ms, 0)]));
    const gc = inside(gcs).reduce((n, t) => n + cpu(t), 0);
    return { total, gc, ...part, between: Math.max(0, total - Object.values(part).reduce((n, v) => n + v, 0)) } as Record<string, number>;
  });
  const totals = frames.map((f) => f.total!);
  const slow = [...frames].sort((a, b) => b.total! - a.total!).slice(0, Math.ceil(frames.length / 20));
  return { frames: frames.length, p50: at(totals, 0.5), p95: at(totals, 0.95), p99: at(totals, 0.99), max: Math.max(...totals), gc: frames.reduce((n, f) => n + f.gc!, 0), slow: Object.fromEntries(Object.keys(frames[0]!).map((k) => [k, slow.reduce((n, f) => n + f[k]!, 0) / slow.length])) };
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const results: Record<string, unknown> = {};
for (const scene of option('scenes', 'city,isle,demo').split(',')) {
  const all: Record<string, Step>[] = [];
  let last: { times: Record<string, { view: number; all: number }>; checks: Record<string, unknown>; builds: { load: number; walk: number }; stubs: string[] } | null = null;
  const strolls: Frames[] = [];
  const waits: Record<string, { view: number; all: number }>[] = [];
  for (let r = 0; r < RUNS; r++) {
    const browser = await chromium.launch({ executablePath: browserExecutable(), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--expose-gc'] });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      page.on('pageerror', (e) => console.log(`  pageerror: ${e.stack}`));
      page.on('console', (m) => (m.type() === 'error' || m.type() === 'info') && console.log(`  console: ${m.text()}`));
      await page.goto(`http://127.0.0.1:${PORT}/`);
      type Bench = { ready: Promise<void>; run(scene: string, check: boolean): Promise<NonNullable<typeof last>> };
      const check = args.includes('--check') && r === RUNS - 1;
      await page.evaluate(() => (window as unknown as { bench: Bench }).bench.ready);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(option('rate', '1')) });
      await browser.startTracing(page, { categories: ['disabled-by-default-devtools.timeline', 'devtools.timeline', 'blink.user_timing', '__metadata', 'toplevel'] });
      const cpu = args.includes('--cpu');
      if (cpu) {
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
        await cdp.send('Profiler.start');
      }
      last = await page.evaluate(([scene, check]) => (window as unknown as { bench: Bench }).bench.run(scene, check), [scene, check] as const);
      const profile = cpu ? (await cdp.send('Profiler.stop')).profile : null;
      const trace = await browser.stopTracing();
      if (profile) printCpu(profile, trace);
      if (args.includes('--trace')) writeFileSync(OUT.replace(/\.json$/, `.${scene}.trace.json`), trace);
      all.push(steps(trace));
      strolls.push(strollFrames(trace));
      waits.push(last.times);
    } finally {
      await browser.close();
    }
  }
  const row = Object.fromEntries(Object.keys(all[0]!).map((k) => [k, { main: median(all.map((a) => a[k]!.main)), longest: median(all.map((a) => a[k]!.longest)), worker: median(all.map((a) => a[k]!.worker)) }]));
  const mid = (of: (f: Frames) => number) => median(strolls.map(of));
  const stroll = { p50: mid((f) => f.p50), p95: mid((f) => f.p95), p99: mid((f) => f.p99), max: mid((f) => f.max), gc: mid((f) => f.gc), slow: Object.fromEntries(Object.keys(strolls[0]!.slow).map((k) => [k, mid((f) => f.slow[k]!)])) };
  results[scene] = { stroll, steps: row, waits: Object.fromEntries(Object.keys(waits[0]!).map((k) => [k, { view: median(waits.map((w) => w[k]!.view)), all: median(waits.map((w) => w[k]!.all)) }])), builds: last!.builds, stubs: last!.stubs, checks: last!.checks };
  console.log(`\n${scene} (${last!.builds.load} chunks on a load, ${last!.builds.walk} on the walk)`);
  for (const [k, v] of Object.entries(row)) console.log(`  ${k.padEnd(14)} main ${v.main.toFixed(2).padStart(8)} ms   longest task ${v.longest.toFixed(2).padStart(7)}   workers ${v.worker.toFixed(1).padStart(7)}${waits[0]![k] ? `   ready in ${median(waits.map((w) => w[k]!.view)).toFixed(0)} ms (view), ${median(waits.map((w) => w[k]!.all)).toFixed(0)} ms (all)` : ''}`);
  const f = (v: number) => v.toFixed(2);
  console.log(`  stroll, ms a frame: p50 ${f(stroll.p50)}  p95 ${f(stroll.p95)}  p99 ${f(stroll.p99)}  worst ${f(stroll.max)}   (GC in all ${f(stroll.gc)})\n    the slowest 5%: ${Object.entries(stroll.slow).map(([k, v]) => `${k} ${f(v)}`).join('  ')}`);
}
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(results, null, 1));
await server.close();
process.exit(0);
