/**
 * The Worker side of worker-engine.ts: one message brings the shared buffer, then QuickJS loads, says `ready`, and the
 * Worker serves requests from the buffer for good, blocked in `Atomics.wait` between them.
 */
import { SandboxError, type Sandbox, type SandboxEngine } from './api.ts';
import { loadSandboxEngine } from './sandbox.ts';
import { ANSWER, control, LENGTH, readJson, REQUEST, STATE, writeJson, type WorkerAnswer, type WorkerRequest } from './channel.ts';

const scope = self as unknown as Worker;

scope.onmessage = async (e: MessageEvent<SharedArrayBuffer>) => {
  scope.onmessage = null;
  let engine: SandboxEngine;
  try {
    engine = await loadSandboxEngine();
  } catch (err) {
    scope.postMessage(String(err));
    return;
  }
  scope.postMessage('ready');
  serve(engine, e.data);
};

function serve(engine: SandboxEngine, buffer: SharedArrayBuffer): never {
  const c = control(buffer);
  const sandboxes = new Map<number, Sandbox>();
  const sandbox = (id: number) => sandboxes.get(id) ?? fail(`no sandbox ${id}`);
  const handle = (r: WorkerRequest): WorkerAnswer => {
    switch (r.op) {
      case 'create': {
        const s = engine.create({ mod: r.mod, source: r.source, ...(r.limits ? { limits: r.limits } : {}) });
        sandboxes.set(r.id, s);
        return { ok: true, functions: [...s.functions] };
      }
      case 'call': {
        const value = sandbox(r.id).call(r.fn, ...r.args);
        return value === undefined ? { ok: true } : { ok: true, value };
      }
      case 'dispose':
        sandbox(r.id).dispose();
        sandboxes.delete(r.id);
        return { ok: true };
    }
  };
  for (;;) {
    let state: number;
    while ((state = Atomics.load(c, STATE)) !== REQUEST) Atomics.wait(c, STATE, state);
    let answer: WorkerAnswer;
    try {
      answer = handle(readJson<WorkerRequest>(buffer, Atomics.load(c, LENGTH)));
    } catch (err) {
      answer = err instanceof SandboxError ? { ok: false, error: { mod: err.mod, fn: err.fn, kind: err.kind, detail: err.detail } } : { ok: false, crash: err instanceof Error ? (err.stack ?? err.message) : String(err) };
    }
    let length = writeJson(buffer, answer);
    if (length < 0) length = writeJson(buffer, { ok: false, crash: `the answer is ${-length} bytes of JSON, over the buffer` } satisfies WorkerAnswer);
    Atomics.store(c, LENGTH, length);
    Atomics.store(c, STATE, ANSWER);
  }
}

function fail(message: string): never {
  throw new Error(message);
}
