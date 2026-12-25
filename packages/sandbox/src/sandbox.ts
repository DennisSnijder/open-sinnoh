/**
 * The mod code sandbox: QuickJS compiled to WebAssembly, one runtime per mod, called synchronously.
 *
 * A mod is an ES module. The host calls its exported functions with JSON arguments and gets JSON back; the
 * mod reaches the host only through the functions the host lists (`host.<name>(...)`, JSON in and out).
 * There is no DOM, network, timer, `Date` or `Math.random`, and no async code runs, so the same calls give
 * the same results on every run, in the browser and in Node alike.
 *
 * Limits fail loudly as a `SandboxError` the caller decides on (the game turns the mod off with the reason):
 * a budget of interrupt checks per call, a memory limit per mod, a fixed stack limit and a cap on the result.
 * A failed call never breaks the host, and the sandbox stays usable unless the mod left async work behind.
 * The budget counts QuickJS's interrupt checks, which run between bytecode instructions: a built-in function working
 * on a huge input (a search in a long string) runs between two checks for as long as it takes. Only a sandbox in a
 * Worker (`loadWorkerSandboxEngine`, worker-engine.ts) bounds a call's wall time.
 *
 * State: module-level variables live as long as the sandbox and are never saved. Engine APIs built on this
 * pass state in and out explicitly as JSON (`step(state, input) → state`), so the host owns it: it can be
 * saved, replayed and restored into a fresh sandbox. See docs/decisions.md (Mods).
 */
import { deeperThan } from '@opensinnoh/core';
import { newQuickJSWASMModuleFromVariant, DefaultIntrinsics, type QuickJSContext, type QuickJSHandle, type QuickJSRuntime, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import { DEFAULT_LIMITS, SandboxError, type Json, type Sandbox, type SandboxEngine, type SandboxErrorKind, type SandboxLimits, type SandboxOptions } from './api.ts';

/**
 * QuickJS's own stack limit. Its frames run on the host's stack, which ends at about 1 MB in Node and
 * Chromium: 256 kB of QuickJS stack already uses most of it, and a host stack overflow mid-call leaves the
 * WebAssembly module in an unknown state. 64 kB allows about 370 nested calls.
 */
const STACK_BYTES = 64 * 1024;

/** Loads the WebAssembly engine (the one asynchronous step); sandboxes are then created and called synchronously. */
export async function loadSandboxEngine(): Promise<SandboxEngine> {
  const quickjs = await newQuickJSWASMModuleFromVariant(releaseSync);
  return { create: (options) => new QuickJsSandbox(quickjs, options) };
}

const MODULE = '<module>';

/**
 * Evaluated in the fresh context before the mod's code: it captures the built-ins it needs (the mod may
 * replace the globals later), installs `host`, removes `Math.random` and returns the host's entry points.
 * Values cross only as JSON strings, checked strictly: no `undefined`, functions, non-finite numbers or
 * class instances that `JSON.stringify` would silently drop or flatten.
 */
const BOOTSTRAP = `(function (hostCall, hostNamesJson, resultChars) {
  'use strict';
  const { parse, stringify } = JSON;
  const { getPrototypeOf, keys, freeze, defineProperty } = Object;
  const ObjectProto = Object.prototype, isArray = Array.isArray, isFinite = Number.isFinite, String_ = String;
  const Error_ = Error, InternalError_ = InternalError, TypeError_ = TypeError;
  class ResultError extends Error_ {}
  const what = (v) => {
    switch (typeof v) {
      case 'undefined': return 'undefined';
      case 'function': return 'a function';
      case 'symbol': return 'a symbol';
      case 'bigint': return 'a bigint';
      case 'number': return isFinite(v) ? '' : String_(v);
      case 'object': {
        if (v === null || isArray(v)) return '';
        const proto = getPrototypeOf(v);
        if (proto === ObjectProto || proto === null) return '';
        const name = proto.constructor && proto.constructor.name;
        return 'an instance of ' + (typeof name === 'string' && name ? name : 'a class');
      }
      default: return '';
    }
  };
  const replacer = function (key, value) {
    const bad = what(value);
    if (bad) throw new TypeError_((key === '' ? 'the value' : 'the value at "' + key + '"') + ' is ' + bad + ', which is not JSON');
    return value;
  };
  const encode = (v) => stringify(v, replacer);
  const host = {};
  for (const name of parse(hostNamesJson)) {
    host[name] = (...args) => {
      const r = hostCall(name, encode(args));
      return r === undefined ? undefined : parse(r);
    };
  }
  defineProperty(globalThis, 'host', { value: freeze(host) });
  defineProperty(Math, 'random', { value: () => { throw new Error_('Math.random is not available in the sandbox: keep a seed in your state'); } });
  return {
    // Runs until QuickJS's next interrupt check, which then counts a full 10,000 again (see QuickJsSandbox.restart).
    drain: () => { for (;;) {} },
    functions: (ns) => stringify(keys(ns).filter((k) => typeof ns[k] === 'function')),
    call: (ns, name, argsJson) => {
      const r = ns[name](...parse(argsJson));
      if (r === undefined) return undefined;
      let json;
      try {
        json = encode(r);
      } catch (e) {
        if (e instanceof InternalError_) throw e;
        throw new ResultError(e instanceof Error_ ? e.message : String_(e));
      }
      if (json.length > resultChars) throw new ResultError('the result is ' + json.length + ' characters, over the limit of ' + resultChars);
      return json;
    },
    describe: (e) => {
      // QuickJS throws null when it runs out of memory while making the out-of-memory error itself.
      if (e === null) return stringify(['memory', 'out of memory (or the mod threw null)']);
      if (!(e instanceof Error_)) return stringify(['thrown', 'a non-Error value: ' + String_(e)]);
      const kind = e instanceof ResultError ? 'result'
        : e instanceof InternalError_ && e.message === 'out of memory' ? 'memory'
        : e instanceof InternalError_ && e.message === 'stack overflow' ? 'stack'
        : 'thrown';
      const where = String_(e.stack || '').split('\\n').slice(0, 3).join('\\n').trimEnd();
      return stringify([kind, (kind === 'result' ? '' : e.name + ': ') + e.message + (where && kind !== 'result' ? '\\n' + where : '')]);
    },
  };
})`;

const DETAIL_CHARS = 2000;

class QuickJsSandbox implements Sandbox {
  readonly mod: string;
  readonly functions: readonly string[];
  private readonly limits: SandboxLimits;
  private readonly runtime: QuickJSRuntime;
  private readonly vm: QuickJSContext;
  private readonly handles: QuickJSHandle[] = [];
  private readonly entry: { call: QuickJSHandle; describe: QuickJSHandle; drain: QuickJSHandle };
  private readonly namespace: QuickJSHandle;
  /** Interrupt checks so far in this call. */
  private checks = 0;
  /** `restart` runs: the next interrupt check stops the drain. */
  private draining = false;
  private broken: SandboxError | undefined;

  constructor(quickjs: QuickJSWASMModule, options: SandboxOptions) {
    this.mod = options.mod;
    this.limits = { ...DEFAULT_LIMITS, ...options.limits };
    this.runtime = quickjs.newRuntime();
    this.runtime.setMemoryLimit(this.limits.memoryBytes);
    this.runtime.setMaxStackSize(STACK_BYTES);
    this.runtime.setInterruptHandler(() => this.draining || ++this.checks > this.limits.budget);
    // Date is left out (no clock); Promise stays because QuickJS evaluates modules through it.
    this.vm = this.runtime.newContext({ intrinsics: { ...DefaultIntrinsics, Date: false } });
    try {
      const vm = this.vm;
      const host = options.host ?? {};
      const hostCall = this.keep(
        vm.newFunction('hostCall', (nameHandle, argsHandle) => {
          const name = vm.getString(nameHandle);
          const result = host[name]!(...(JSON.parse(vm.getString(argsHandle)) as Json[]));
          return result === undefined ? vm.undefined : vm.newString(JSON.stringify(result));
        }),
      );
      const bootstrap = this.keep(this.internal(vm.evalCode(BOOTSTRAP, '<sandbox>')));
      const names = this.keep(vm.newString(JSON.stringify(Object.keys(host))));
      const entry = this.keep(this.internal(vm.callFunction(bootstrap, vm.undefined, hostCall, names, this.keep(vm.newNumber(this.limits.resultChars)))));
      this.entry = { call: this.keep(vm.getProp(entry, 'call')), describe: this.keep(vm.getProp(entry, 'describe')), drain: this.keep(vm.getProp(entry, 'drain')) };
      this.restart();
      this.namespace = this.keep(this.unwrap(MODULE, vm.evalCode(options.source, `${options.mod}.js`, { type: 'module' })));
      const state = vm.getPromiseState(this.namespace);
      if (!(state.type === 'fulfilled' && state.notAPromise)) {
        if (state.type === 'fulfilled') state.value.dispose();
        if (state.type === 'rejected') state.error.dispose();
        throw new SandboxError(this.mod, MODULE, 'async', 'top-level await');
      }
      const functions = this.keep(this.unwrap(MODULE, vm.callFunction(this.keep(vm.getProp(entry, 'functions')), vm.undefined, this.namespace)));
      this.functions = JSON.parse(vm.getString(functions)) as string[];
      this.checkJobs(MODULE);
    } catch (e) {
      this.dispose();
      throw e;
    }
  }

  call(fn: string, ...args: Json[]): Json | undefined {
    if (this.broken) throw this.broken;
    if (!this.functions.includes(fn)) throw new SandboxError(this.mod, fn, 'missing', `the module exports ${this.functions.length ? this.functions.join(', ') : 'no functions'}`);
    const vm = this.vm;
    this.restart();
    const name = vm.newString(fn);
    const argsJson = vm.newString(JSON.stringify(args));
    const result = vm.callFunction(this.entry.call, vm.undefined, this.namespace, name, argsJson);
    name.dispose();
    argsJson.dispose();
    try {
      const value = this.unwrap(fn, result);
      const json = vm.typeof(value) === 'string' ? vm.getString(value) : undefined;
      value.dispose();
      if (json === undefined) return undefined;
      const parsed = JSON.parse(json) as Json;
      const { resultDepth } = this.limits;
      if (deeperThan(parsed, resultDepth)) throw new SandboxError(this.mod, fn, 'result', `the result's lists and objects are nested more than ${resultDepth} deep`);
      return parsed;
    } finally {
      this.checkJobs(fn);
    }
  }

  dispose(): void {
    for (const h of this.handles.splice(0)) if (h.alive) h.dispose();
    if (this.vm.alive) this.vm.dispose();
    if (this.runtime.alive) this.runtime.dispose();
  }

  /**
   * A fresh budget. QuickJS counts down 10,000 instructions between interrupt checks, across calls, and offers no
   * way to reset the count: running the drain loop until the next check restarts it at a full 10,000, so a call's
   * budget never depends on the calls before it. Costs at most 10,000 empty loop iterations (tens of µs).
   */
  private restart(): void {
    this.draining = true;
    const r = this.vm.callFunction(this.entry.drain, this.vm.undefined);
    this.draining = false;
    if (r.error) r.error.dispose();
    else r.value.dispose();
    this.checks = 0;
  }

  private keep(handle: QuickJSHandle): QuickJSHandle {
    this.handles.push(handle);
    return handle;
  }

  /** The bootstrap is our own code: its failure is a bug or limits too small to start QuickJS at all. */
  private internal(result: ReturnType<QuickJSContext['evalCode']>): QuickJSHandle {
    if (!result.error) return result.value;
    const error = JSON.stringify(this.vm.dump(result.error));
    result.error.dispose();
    throw new Error(`mod ${this.mod}: the sandbox did not start: ${error}`);
  }

  /** The call's value, or the `SandboxError` its failure stands for. */
  private unwrap(fn: string, result: ReturnType<QuickJSContext['evalCode']>): QuickJSHandle {
    if (!result.error) return result.value;
    const interrupted = this.checks > this.limits.budget;
    const error = result.error;
    let kind: SandboxErrorKind = 'thrown';
    let detail = 'the error could not be read';
    // A fresh budget for reading the error: a getter on it is mod code too.
    this.restart();
    const described = this.vm.callFunction(this.entry.describe, this.vm.undefined, error);
    if (!described.error) {
      [kind, detail] = JSON.parse(this.vm.getString(described.value)) as [SandboxErrorKind, string];
      described.value.dispose();
    } else described.error.dispose();
    error.dispose();
    if (interrupted) [kind, detail] = ['budget', `used all ${this.limits.budget} interrupt checks of one call`];
    throw new SandboxError(this.mod, fn, kind, detail.length > DETAIL_CHARS ? `${detail.slice(0, DETAIL_CHARS)}…` : detail);
  }

  /** Promise jobs left behind would run at no defined time: the sandbox refuses all further calls. */
  private checkJobs(fn: string): void {
    if (!this.broken && this.runtime.hasPendingJob()) {
      this.broken = new SandboxError(this.mod, fn, 'async', 'a promise job is pending (await, then or an async function)');
      throw this.broken;
    }
  }
}
