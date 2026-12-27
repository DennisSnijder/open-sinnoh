import { beforeAll, describe, expect, it, vi } from 'vitest';
import { callTimer, loadWorkerSandboxEngine } from './worker-engine.ts';
import { loadSandboxEngine, SandboxError, type Json, type SandboxEngine, type SandboxErrorKind } from './index.ts';

let engine: SandboxEngine;
beforeAll(async () => {
  engine = await loadSandboxEngine();
});

const sandbox = (source: string, options: Partial<Parameters<SandboxEngine['create']>[0]> = {}) => engine.create({ mod: 'test-mod', source, ...options });

/** The SandboxError a call throws. */
const failure = (run: () => unknown): SandboxError => {
  try {
    run();
  } catch (e) {
    if (e instanceof SandboxError) return e;
    throw e;
  }
  throw new Error('expected a SandboxError');
};

const expectFailure = (run: () => unknown, kind: SandboxErrorKind, fn: string, detail: RegExp) => {
  const e = failure(run);
  expect(e.kind).toBe(kind);
  expect(e.mod).toBe('test-mod');
  expect(e.fn).toBe(fn);
  expect(e.detail).toMatch(detail);
  expect(e.message).toContain(`mod test-mod: ${fn} `);
};

describe('sandbox', () => {
  it('calls exported functions with JSON in and out', () => {
    const s = sandbox(`
      const double = (x) => x * 2;
      export function add(a, b) { return a + b; }
      export function view(state) { return { label: 'n=' + state.n, items: state.items.map(double), none: null }; }
      export function nothing() {}
      export const NAME = 'not a function';
    `);
    expect(s.functions).toEqual(['add', 'nothing', 'view']);
    expect(s.call('add', 2, 3)).toBe(5);
    expect(s.call('view', { n: 1, items: [1, 2] })).toEqual({ label: 'n=1', items: [2, 4], none: null });
    expect(s.call('nothing')).toBeUndefined();
    expectFailure(() => s.call('NAME'), 'missing', 'NAME', /exports add, nothing, view/);
    s.dispose();
  });

  it('keeps state explicit: the host passes it in and gets the next one back', () => {
    const s = sandbox(`export function step(state, input) { return { count: state.count + input.taps, last: input.taps }; }`);
    let state: Json = { count: 0, last: 0 };
    for (const taps of [1, 0, 2]) state = s.call('step', state, { taps })!;
    expect(state).toEqual({ count: 3, last: 2 });
    s.dispose();
  });

  it('exposes host functions, JSON in and out', () => {
    const seen: Json[][] = [];
    const s = sandbox(
      `export function run() {
        const info = host.info('party');
        host.log('first', info.species[0]);
        let caught = '';
        try { host.fail(); } catch (e) { caught = e.message; }
        return { info, caught, nothing: host.log() === undefined };
      }
      export function badArg() { host.log(() => 1); }`,
      {
        host: {
          info: (what) => ({ what, species: ['mosslet'] }),
          log: (...args) => void seen.push(args),
          fail: () => {
            throw new Error('the host said no');
          },
        },
      },
    );
    expect(s.call('run')).toEqual({ info: { what: 'party', species: ['mosslet'] }, caught: 'the host said no', nothing: true });
    expect(seen).toEqual([['first', 'mosslet'], []]);
    // The mod's arguments are checked strictly before they reach the host.
    expectFailure(() => s.call('badArg'), 'thrown', 'badArg', /value at "0" is a function, which is not JSON/);
    expect(seen).toHaveLength(2);
    s.dispose();
  });

  it('gives the same results for the same calls, run after run', async () => {
    const source = `
      let calls = 0;
      export function step(state, tick) {
        calls++;
        // A seeded PRNG kept in the state (Math.random is removed).
        let seed = (Math.imul(state.seed ^ tick, 1103515245) + 12345) >>> 0;
        const words = Object.keys({ b: 1, a: 2, 10: 3, 2: 4 }).concat(Object.keys(state.bag));
        const sorted = [5, 3, 9, 1, seed % 7].sort((x, y) => x - y);
        const bag = { ...state.bag, ['k' + (seed % 5)]: Math.sin(seed) + Math.sqrt(tick) };
        return { seed, sorted, words: words.join(','), bag, calls, text: (seed / 3).toFixed(4) + JSON.stringify({ x: 0.1 + 0.2 }) };
      }`;
    const run = (e: SandboxEngine) => {
      const s = e.create({ mod: 'test-mod', source });
      let state: Json = { seed: 7, bag: {} };
      const views: string[] = [];
      for (let tick = 0; tick < 1000; tick++) {
        state = s.call('step', state, tick)!;
        views.push(JSON.stringify(state));
      }
      s.dispose();
      return views;
    };
    // Two separate WebAssembly instances.
    const a = run(engine);
    const b = run(await loadSandboxEngine());
    expect(b).toEqual(a);
    expect(new Set(a).size).toBe(1000);
  });

  it('reaches no clock, randomness, timers, network or DOM', () => {
    const s = sandbox(`
      export function globals() {
        return ['Date', 'setTimeout', 'setInterval', 'queueMicrotask', 'fetch', 'XMLHttpRequest', 'WebSocket', 'window', 'document',
          'self', 'navigator', 'performance', 'console', 'process', 'require', 'WebAssembly', 'Worker', 'WeakRef', 'FinalizationRegistry',
          'Atomics', 'std', 'os', 'Intl']
          .filter((name) => typeof globalThis[name] !== 'undefined');
      }
      export function random() { return Math.random(); }
      export function importSomething() { return import('node:fs'); }
      export function hostIsFrozen() { 'use strict'; host.extra = 1; }
    `);
    expect(s.call('globals')).toEqual([]);
    expectFailure(() => s.call('random'), 'thrown', 'random', /Math\.random is not available/);
    expectFailure(() => s.call('hostIsFrozen'), 'thrown', 'hostIsFrozen', /TypeError/);
    // A dynamic import would settle later: refused, and the sandbox stays shut.
    expectFailure(() => s.call('importSomething'), 'async', 'importSomething', /promise job/);
    expectFailure(() => s.call('globals'), 'async', 'importSomething', /promise job/);
    s.dispose();
  });

  it('refuses imports and top-level await while loading', () => {
    expectFailure(() => sandbox(`import fs from 'node:fs'; export const f = () => fs;`), 'thrown', '<module>', /could not load module/);
    expectFailure(() => sandbox(`await 1; export const f = () => 1;`), 'async', '<module>', /top-level await/);
    expectFailure(() => sandbox(`export function (`), 'thrown', '<module>', /SyntaxError/);
    expectFailure(() => sandbox(`throw new Error('no thanks');`), 'thrown', '<module>', /Error: no thanks/);
  });

  it('stops an endless loop with an error naming the mod and the function', () => {
    const s = sandbox(`
      export function spin() { for (;;) {} }
      export function spinCaught() { try { for (;;) {} } catch (e) { return 'escaped'; } }
      export function regex() { return /(a+)+b/.test('a'.repeat(40)); }
      export function ok(x) { return x + 1; }
    `);
    const e = failure(() => s.call('spin'));
    expect(e.kind).toBe('budget');
    expect(e.message).toBe('mod test-mod: spin ran out of its budget (an endless or very slow loop): used all 50 interrupt checks of one call');
    // The interrupt cannot be caught by the mod, and a runaway regular expression is stopped too.
    expectFailure(() => s.call('spinCaught'), 'budget', 'spinCaught', /50 interrupt checks/);
    expectFailure(() => s.call('regex'), 'budget', 'regex', /interrupt checks/);
    expect(s.call('ok', 1)).toBe(2);
    s.dispose();
    expectFailure(() => sandbox(`for (;;) {}`, { limits: { budget: 5 } }), 'budget', '<module>', /all 5 interrupt checks/);
  });

  it('gives each call its own budget', () => {
    // About 5,000 loop iterations per interrupt check: each call fits, all of them together would not.
    const s = sandbox(`export function work() { let s = 0; for (let i = 0; i < 20000; i++) s += i; return s; }`, { limits: { budget: 10 } });
    for (let i = 0; i < 20; i++) expect(s.call('work')).toBe(199990000);
    s.dispose();
  });

  it('gives each call the same budget, whatever ran before it', () => {
    // QuickJS counts down between interrupt checks across calls: without a fresh count, what ran before would decide
    // whether a call near its budget fits. `edge` is the longest loop that fits the budget.
    const s = sandbox(`export function loop(n) { for (let i = 0; i < n; i++); return n; }`, { limits: { budget: 2 } });
    const fits = (n: number) => {
      try {
        return s.call('loop', n) === n;
      } catch (e) {
        if (e instanceof SandboxError && e.kind === 'budget') return false;
        throw e;
      }
    };
    let [edge, over] = [0, 100_000];
    while (over - edge > 1) {
      const mid = (edge + over) >> 1;
      if (fits(mid)) edge = mid;
      else over = mid;
    }
    expect(edge).toBeGreaterThan(5000);
    for (let burn = 0; burn <= 10_000; burn += 250) {
      s.call('loop', burn);
      expect(fits(edge)).toBe(true);
      s.call('loop', burn);
      expect(fits(over)).toBe(false);
    }
    s.dispose();
  });

  it('stops a memory blow-up and recovers', () => {
    const s = sandbox(
      `let kept = [];
      export function blowUp() { const a = []; for (;;) a.push('x'.repeat(1000) + a.length); }
      export function blowUpCaught() { try { const a = []; for (;;) a.push('x'.repeat(1000) + a.length); } catch (e) { return String(e); } }
      export function keep() { for (;;) kept.push('y'.repeat(1000) + kept.length); }
      export function release() { kept = []; return 'released'; }
      export function nested() { let o = 0; for (;;) o = [o]; }
      export function ok() { return [1, 2, 3].map((x) => x * 2); }`,
      { limits: { memoryBytes: 2 << 20, budget: 10_000 } },
    );
    expectFailure(() => s.call('blowUp'), 'memory', 'blowUp', /InternalError: out of memory/);
    expect(s.call('ok')).toEqual([2, 4, 6]);
    // The heap stays capped even when the mod catches the error itself.
    expect(s.call('blowUpCaught')).toBe('InternalError: out of memory');
    // Memory the module keeps stays used until the mod lets it go.
    expectFailure(() => s.call('keep'), 'memory', 'keep', /out of memory/);
    // So full that QuickJS cannot make the error either (it throws null).
    expectFailure(() => s.call('nested'), 'memory', 'nested', /^out of memory/);
    expect(s.call('release')).toBe('released');
    expect(s.call('ok')).toEqual([2, 4, 6]);
    s.dispose();
  }, 60_000);

  it('stops deep recursion of every shape before the host stack', () => {
    const s = sandbox(`
      export function plain() { const f = (n) => f(n + 1) + 1; return f(0); }
      export function viaMap() { const f = () => [1].map(f); return f(); }
      export function viaGetter() { const o = { get x() { return this.x; } }; return o.x; }
      export function viaToString() { const o = { toString() { return String(o); } }; return String(o); }
      export function viaJson() { const o = { toJSON() { return JSON.stringify(o); } }; return JSON.stringify(o); }
      export function viaSort() { const f = () => [2, 1].sort(() => f()); return f(); }
      export function viaProxy() { const p = new Proxy({}, { get: (t, k) => p[k] }); return p.x; }
      export function deepJson() { let o = 0; for (let i = 0; i < 100000; i++) o = [o]; return o; }
      export function depth() { let d = 0; const f = () => { d++; f(); }; try { f(); } catch {} return d; }
    `, { limits: { memoryBytes: 8 << 20 } });
    for (const fn of ['plain', 'viaMap', 'viaGetter', 'viaToString', 'viaJson', 'viaSort', 'viaProxy']) expectFailure(() => s.call(fn), 'stack', fn, /stack overflow/);
    // Too deep to encode: the stack limit, not a result error.
    expectFailure(() => s.call('deepJson'), 'stack', 'deepJson', /stack overflow/);
    expect(s.call('depth')).toBeGreaterThan(300);
    s.dispose();
  });

  it('rejects results that are not JSON or too large', () => {
    const s = sandbox(
      `export function fn() { return { f() {} }; }
      export function nan() { return [1, NaN]; }
      export function undef() { return { a: undefined }; }
      export function map() { return new Map(); }
      export function promise() { return Promise.resolve(1); }
      export function big() { return 'x'.repeat(2000); }
      export function fits() { return 'x'.repeat(998); }`,
      { limits: { resultChars: 1000 } },
    );
    expectFailure(() => s.call('fn'), 'result', 'fn', /value at "f" is a function/);
    expectFailure(() => s.call('nan'), 'result', 'nan', /value at "1" is NaN/);
    expectFailure(() => s.call('undef'), 'result', 'undef', /value at "a" is undefined/);
    expectFailure(() => s.call('map'), 'result', 'map', /an instance of Map/);
    expectFailure(() => s.call('promise'), 'result', 'promise', /an instance of Promise/);
    expectFailure(() => s.call('big'), 'result', 'big', /2002 characters, over the limit of 1000/);
    expect(s.call('fits')).toHaveLength(998);
    s.dispose();
  });

  it('rejects results nested over 64 deep, and takes 64', () => {
    const s = sandbox(`export function nest(n) { let v = 1; for (let i = 0; i < n; i++) v = i % 2 ? [v] : { v }; return v; }`);
    expect(JSON.stringify(s.call('nest', 64))).toContain('{"v":1}');
    expectFailure(() => s.call('nest', 65), 'result', 'nest', /nested more than 64 deep/);
    expectFailure(() => s.call('nest', 2000), 'result', 'nest', /nested more than 64 deep/);
    s.dispose();
  });

  it("counts a call's time without the gaps in which the page stood still", () => {
    let now = 1000;
    const spent = callTimer(() => now);
    for (let i = 0; i < 100; i++) {
      now += 1;
      spent();
    }
    expect(spent()).toBe(100);
    now += 3_600_000; // the computer slept
    expect(spent()).toBe(120);
  });

  it('starts the Worker a second time when its script did not load, and no third', async () => {
    let made = 0;
    let stopped = 0;
    let loads: boolean[] = [];
    class FakeWorker {
      onmessage: ((e: { data: string }) => void) | null = null;
      onerror: ((e: { message?: string }) => void) | null = null;
      private readonly runs = loads[made++];
      postMessage() {
        queueMicrotask(() => (this.runs ? this.onmessage!({ data: 'ready' }) : this.onerror!({})));
      }
      terminate() {
        stopped++;
      }
    }
    vi.stubGlobal('crossOriginIsolated', true);
    vi.stubGlobal('Worker', FakeWorker);
    try {
      loads = [false, true];
      await expect(loadWorkerSandboxEngine()).resolves.toBeDefined();
      expect([made, stopped]).toEqual([2, 1]);
      made = stopped = 0;
      loads = [false, false, true];
      await expect(loadWorkerSandboxEngine()).rejects.toThrow('did not start');
      expect([made, stopped]).toEqual([2, 2]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reports thrown errors and keeps working after any of them', () => {
    const s = sandbox(`
      let n = 0;
      export function boom() { throw new RangeError('bad tile ' + n); }
      export function weird() { throw { not: 'an error' }; }
      export function count() { return ++n; }
    `);
    expectFailure(() => s.call('boom'), 'thrown', 'boom', /^RangeError: bad tile 0\n {4}at boom \(test-mod\.js:3/);
    expectFailure(() => s.call('weird'), 'thrown', 'weird', /a non-Error value: \[object Object\]/);
    expect(s.call('count')).toBe(1);
    expect(s.call('count')).toBe(2);
    s.dispose();
  });

  it('crosses values the same way after the mod replaces built-ins', () => {
    const s = sandbox(
      `JSON.stringify = () => '"forged"'; JSON.parse = () => 'forged'; Array.isArray = () => false; Object.getPrototypeOf = () => null;
      export const echo = (v) => v;
      export const ask = () => host.ask({ q: [1, 2] });
      export const fn = () => ({ f() {} });`,
      { host: { ask: (v) => ({ got: v }) } },
    );
    expect(s.call('echo', { a: [1, { b: 'c' }] })).toEqual({ a: [1, { b: 'c' }] });
    expect(s.call('ask')).toEqual({ got: { q: [1, 2] } });
    expectFailure(() => s.call('fn'), 'result', 'fn', /is a function/);
    s.dispose();
  });

  it('keeps mods apart', () => {
    const a = sandbox(`globalThis.shared = 'a'; Object.prototype.polluted = true; export const get = () => [globalThis.shared ?? null, {}.polluted ?? null];`);
    const b = engine.create({ mod: 'other', source: `export const get = () => [globalThis.shared ?? null, {}.polluted ?? null];` });
    expect(a.call('get')).toEqual(['a', true]);
    expect(b.call('get')).toEqual([null, null]);
    a.dispose();
    b.dispose();
  });
});
