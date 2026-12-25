/**
 * The sandbox's API, the same for both engines: in-process (sandbox.ts, QuickJS in this thread) and in a Worker
 * (worker-engine.ts). No QuickJS here, so the page that talks to a Worker does not load it.
 */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
/** A function the host exposes to the mod as `host.<name>(...args)`. A throw reaches the mod as an Error. */
export type HostFunction = (...args: Json[]) => Json | undefined;

export interface SandboxLimits {
  /**
   * Interrupt checks per call. QuickJS checks every 10,000 loop iterations or calls; one check is roughly 0.4 ms
   * of busy code on a 2022 laptop. The count starts afresh with every call, so it is exact and the same on every run.
   */
  budget: number;
  /** The mod's QuickJS heap, in bytes. */
  memoryBytes: number;
  /** The longest result, in characters of its JSON. */
  resultChars: number;
  /** How deep a result's lists and objects may be nested: the game keeps results (a Pokétch app's state) and writes them into the save. */
  resultDepth: number;
}

/**
 * The Pokétch apps' needs with room to spare: the Mist Compass and Tally run in about 110 kB and 80 kB of QuickJS heap
 * (runtime and module included; a full-LCD bitmap view is 30,720 hex digits). A view is at most a 256×192 bitmap and
 * some text, well under the result cap.
 */
export const DEFAULT_LIMITS: Readonly<SandboxLimits> = { budget: 50, memoryBytes: 1 << 20, resultChars: 128 * 1024, resultDepth: 64 };

export type SandboxErrorKind =
  /** The mod threw, or its source does not compile or load. */
  | 'thrown'
  /** The call used its whole budget of interrupt checks: an endless or very slow loop. */
  | 'budget'
  | 'memory'
  | 'stack'
  /** The result is not JSON, or is over `resultChars` or `resultDepth`. */
  | 'result'
  /** The mod has no exported function of that name. */
  | 'missing'
  /** The mod left promise jobs behind; async code does not run in the sandbox. The sandbox stays broken. */
  | 'async'
  /**
   * The call ran past the wall-clock limit of a sandbox in a Worker (a built-in function on a huge input; loops run out
   * of their budget long before). The Worker is stopped and the sandbox stays broken. It depends on the machine.
   */
  | 'timeout';

const KIND_TEXT: Record<SandboxErrorKind, string> = {
  thrown: 'threw',
  budget: 'ran out of its budget (an endless or very slow loop)',
  memory: 'ran out of memory',
  stack: 'overflowed the stack (recursion too deep)',
  result: 'returned a bad result',
  missing: 'is not an exported function',
  async: 'left async work behind (async code does not run in the sandbox)',
  timeout: 'ran too long and was stopped',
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
