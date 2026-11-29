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
 *
 * State: module-level variables live as long as the sandbox and are never saved. Engine APIs built on this
 * pass state in and out explicitly as JSON (`step(state, input) → state`), so the host owns it: it can be
 * saved, replayed and restored into a fresh sandbox. See docs/decisions.md (Mods).
 */
import { newQuickJSWASMModuleFromVariant, DefaultIntrinsics, type QuickJSContext, type QuickJSHandle, type QuickJSRuntime, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
/** A function the host exposes to the mod as `host.<name>(...args)`. A throw reaches the mod as an Error. */
export type HostFunction = (...args: Json[]) => Json | undefined;

export interface SandboxLimits {
  /**
   * Interrupt checks per call. QuickJS checks about every 10,000 loop iterations or calls; one check is
   * roughly 0.4 ms of busy code on a 2022 laptop. The count is exact and the same on every run.
   */
  budget: number;
  /** The mod's QuickJS heap, in bytes. */
  memoryBytes: number;
  /** The longest result, in characters of its JSON. */
  resultChars: number;
}

export const DEFAULT_LIMITS: Readonly<SandboxLimits> = { budget: 50, memoryBytes: 8 << 20, resultChars: 256 * 1024 };

/**
 * QuickJS's own stack limit. Its frames run on the host's stack, which ends at about 1 MB in Node and
 * Chromium: 256 kB of QuickJS stack already uses most of it, and a host stack overflow mid-call leaves the
 * WebAssembly module in an unknown state. 64 kB allows about 370 nested calls.
 */
const STACK_BYTES = 64 * 1024;

export type SandboxErrorKind =
  /** The mod threw, or its source does not compile or load. */
  | 'thrown'
  /** The call used its whole budget of interrupt checks: an endless or very slow loop. */
  | 'budget'
  | 'memory'
  | 'stack'
  /** The result is not JSON or is over `resultChars`. */
  | 'result'
  /** The mod has no exported function of that name. */
  | 'missing'
  /** The mod left promise jobs behind; async code does not run in the sandbox. The sandbox stays broken. */
  | 'async';

const KIND_TEXT: Record<SandboxErrorKind, string> = {
  thrown: 'threw',
  budget: 'ran out of its budget (an endless or very slow loop)',
  memory: 'ran out of memory',
  stack: 'overflowed the stack (recursion too deep)',
  result: 'returned a bad result',
  missing: 'is not an exported function',
  async: 'left async work behind (async code does not run in the sandbox)',
};

export class SandboxError extends Error {
  override readonly name = 'SandboxError';
  constructor(
    readonly mod: string,
    /** The exported function, or `<module>` while the source loads. */
    readonly fn: string,
    readonly kind: SandboxErrorKind,
    readonly detail: string,
  ) {
    super(`mod ${mod}: ${fn} ${KIND_TEXT[kind]}: ${detail}`);
  }
}

export interface SandboxOptions {
  /** The mod's id, named in every error. */
  mod: string;
  /** The mod's code: one ES module, bundled (imports fail to load). */
  source: string;
  host?: Record<string, HostFunction>;
  limits?: Partial<SandboxLimits>;
}

export interface Sandbox {
  readonly mod: string;
  /** The module's exported functions, sorted. */
  readonly functions: readonly string[];
  /** Calls an exported function. Throws `SandboxError` when the mod fails or breaks a limit. */
  call(fn: string, ...args: Json[]): Json | undefined;
  dispose(): void;
}

export interface SandboxEngine {
  /** Compiles and runs the module's top level. Throws `SandboxError` (`fn` is `<module>`) when that fails. */
  create(options: SandboxOptions): Sandbox;
}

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
  private readonly entry: { call: QuickJSHandle; describe: QuickJSHandle };
  private readonly namespace: QuickJSHandle;
  /** Interrupt checks so far in this call. */
  private checks = 0;
  private broken: SandboxError | undefined;

  constructor(quickjs: QuickJSWASMModule, options: SandboxOptions) {
    this.mod = options.mod;
    this.limits = { ...DEFAULT_LIMITS, ...options.limits };
    this.runtime = quickjs.newRuntime();
    this.runtime.setMemoryLimit(this.limits.memoryBytes);
    this.runtime.setMaxStackSize(STACK_BYTES);
    this.runtime.setInterruptHandler(() => ++this.checks > this.limits.budget);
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
      this.entry = { call: this.keep(vm.getProp(entry, 'call')), describe: this.keep(vm.getProp(entry, 'describe')) };
      this.checks = 0;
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
    this.checks = 0;
    const name = vm.newString(fn);
    const argsJson = vm.newString(JSON.stringify(args));
    const result = vm.callFunction(this.entry.call, vm.undefined, this.namespace, name, argsJson);
    name.dispose();
    argsJson.dispose();
    try {
      const value = this.unwrap(fn, result);
      const json = vm.typeof(value) === 'string' ? vm.getString(value) : undefined;
      value.dispose();
      return json === undefined ? undefined : (JSON.parse(json) as Json);
    } finally {
      this.checkJobs(fn);
    }
  }

  dispose(): void {
    for (const h of this.handles.splice(0)) if (h.alive) h.dispose();
    if (this.vm.alive) this.vm.dispose();
    if (this.runtime.alive) this.runtime.dispose();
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
    this.checks = 0;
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
