/**
 * The sandbox in a Worker, called synchronously, with a wall-clock limit per call. The in-process sandbox's budget
 * counts QuickJS's interrupt checks, which never run inside a built-in function: a search in a long string can run for
 * minutes between two of them, and on the page's own thread nothing can stop it. Here the QuickJS sandbox
 * (sandbox.ts, with its budget and limits as they are) runs in a Worker, and the page waits for each answer on a
 * SharedArrayBuffer: the Worker blocks in `Atomics.wait` for a request, the page spins on `Atomics.load` for the
 * answer (browsers do not let a page block in `Atomics.wait`) until `timeoutMs`, then stops the Worker and the call
 * fails as a `SandboxError` of kind `timeout`. Every later call of the engine fails the same way.
 *
 * SharedArrayBuffer needs a cross-origin isolated page (COOP `same-origin` and COEP `require-corp`, set by
 * vercel.json and vite.config.ts); without it this engine does not load, and says so. Host functions are not offered:
 * the page would have to answer them while it waits. Headless runs use the in-process engine (`loadSandboxEngine`).
 * The limit depends on the machine, so a call stopped by it is the one failure that is not the same on every run
 * (docs/decisions.md, Mods).
 */
import { SandboxError, type Sandbox, type SandboxEngine } from './api.ts';
import { ANSWER, BUFFER_BYTES, control, HEADER_BYTES, IDLE, LENGTH, readJson, REQUEST, STATE, writeJson, type WorkerAnswer, type WorkerRequest } from './channel.ts';

/**
 * A call's wall-clock limit. A call within its budget takes at most tens of ms on a phone (50 checks of about 0.4 ms on
 * a laptop); only a built-in function on a huge input gets near this, and the page stalls at most this long once.
 */
export const CALL_TIMEOUT_MS = 500;

/**
 * The most one look at the clock adds to a call's time. The page looks again within a microsecond, so a longer gap is
 * the page itself standing still (a computer that slept, a tab the system stopped): the Worker stood still too.
 */
const LOOK_MS = 20;

/** Counts the time a call takes, look by look, without the gaps in which the page did not run. */
export function callTimer(now: () => number = () => performance.now()): () => number {
  let last = now();
  let spent = 0;
  return () => {
    const at = now();
    spent += Math.min(at - last, LOOK_MS);
    last = at;
    return spent;
  };
}

/** Starts a Worker with QuickJS in it; each engine is one Worker, stopped for good by a call past `timeoutMs`. One that does not start gets a second try: a dropped connection recovers. */
export async function loadWorkerSandboxEngine(timeoutMs = CALL_TIMEOUT_MS): Promise<SandboxEngine> {
  if (!globalThis.crossOriginIsolated) throw new Error('mod code runs only on a cross-origin isolated page (COOP and COEP headers): there its calls can be stopped');
  const start = () => startWorker(timeoutMs);
  return start().catch(start);
}

async function startWorker(timeoutMs: number): Promise<WorkerEngine> {
  const buffer = new SharedArrayBuffer(HEADER_BYTES + BUFFER_BYTES);
  const worker = new Worker(new URL('./sandbox-worker.ts', import.meta.url), { type: 'module', name: 'opensinnoh-sandbox' });
  await new Promise<void>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<string>) => (e.data === 'ready' ? resolve() : reject(new Error(`the sandbox worker did not start: ${e.data}`)));
    worker.onerror = (e) => reject(new Error(`the sandbox worker did not start: ${e.message}`));
    worker.postMessage(buffer);
  }).catch((e: unknown) => {
    worker.terminate();
    throw e;
  });
  worker.onmessage = null;
  worker.onerror = null;
  return new WorkerEngine(worker, buffer, timeoutMs);
}

class WorkerEngine implements SandboxEngine {
  private readonly control: Int32Array;
  private next = 0;
  /** Why the Worker was stopped: every later call fails with it. */
  private stopped: string | null = null;

  constructor(
    private readonly worker: Worker,
    private readonly buffer: SharedArrayBuffer,
    private readonly timeoutMs: number,
  ) {
    this.control = control(buffer);
  }

  create(options: Parameters<SandboxEngine['create']>[0]): Sandbox {
    if (options.host && Object.keys(options.host).length) throw new Error('host functions do not reach a sandbox in a Worker');
    const id = ++this.next;
    const { mod } = options;
    const answer = this.request({ op: 'create', id, mod, source: options.source, ...(options.limits ? { limits: options.limits } : {}) }, mod, '<module>');
    let disposed = false;
    return {
      mod,
      functions: answer.functions!,
      call: (fn, ...args) => this.request({ op: 'call', id, fn, args }, mod, fn).value,
      dispose: () => {
        if (disposed || this.stopped) return;
        disposed = true;
        this.request({ op: 'dispose', id }, mod, '<dispose>');
      },
    };
  }

  private request(request: WorkerRequest, mod: string, fn: string): Extract<WorkerAnswer, { ok: true }> {
    if (this.stopped) throw new SandboxError(mod, fn, 'timeout', this.stopped);
    const length = writeJson(this.buffer, request);
    if (length < 0) throw new Error(`mod ${mod}: ${fn}: the request is ${-length} bytes of JSON, over the sandbox's ${BUFFER_BYTES}`);
    const c = this.control;
    Atomics.store(c, LENGTH, length);
    Atomics.store(c, STATE, REQUEST);
    Atomics.notify(c, STATE);
    const spent = callTimer();
    while (Atomics.load(c, STATE) !== ANSWER) {
      if (spent() > this.timeoutMs) {
        this.worker.terminate();
        this.stopped = `a call ran past ${this.timeoutMs} ms and its worker was stopped`;
        throw new SandboxError(mod, fn, 'timeout', `still running after ${this.timeoutMs} ms (a built-in function on a very large input?)`);
      }
    }
    const answer = readJson<WorkerAnswer>(this.buffer, Atomics.load(c, LENGTH));
    Atomics.store(c, STATE, IDLE);
    if (answer.ok) return answer;
    if ('crash' in answer) throw new Error(`mod ${mod}: ${fn}: the sandbox worker failed: ${answer.crash}`);
    const { error } = answer;
    throw new SandboxError(error.mod, error.fn, error.kind, error.detail);
  }
}
