/**
 * The page and the sandbox Worker talk through one SharedArrayBuffer (worker-engine.ts, sandbox-worker.ts): two control words
 * (the state: idle, a request waiting, an answer waiting; and the JSON's length in bytes), then the JSON.
 */
import type { Json, SandboxErrorKind, SandboxLimits } from './api.ts';

/** Requests and answers cross as JSON in this many bytes (a module's source, a state and its input, a view). */
export const BUFFER_BYTES = 4 << 20;
/** The control words: the state, then the JSON's length in bytes. */
export const STATE = 0;
export const LENGTH = 1;
export const HEADER_BYTES = 16;
export const IDLE = 0;
export const REQUEST = 1;
export const ANSWER = 2;

export type WorkerRequest =
  | { op: 'create'; id: number; mod: string; source: string; limits?: Partial<SandboxLimits> }
  | { op: 'call'; id: number; fn: string; args: Json[] }
  | { op: 'dispose'; id: number };

export type WorkerAnswer =
  | { ok: true; value?: Json; functions?: string[] }
  | { ok: false; error: { mod: string; fn: string; kind: SandboxErrorKind; detail: string } }
  /** The worker itself failed (a bug, not the mod's doing). */
  | { ok: false; crash: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Writes JSON into the shared buffer (TextEncoder writes only to unshared memory) and returns its length. */
export function writeJson(buffer: SharedArrayBuffer, value: unknown): number {
  const bytes = encoder.encode(JSON.stringify(value));
  const data = new Uint8Array(buffer, HEADER_BYTES);
  if (bytes.byteLength > data.byteLength) return -bytes.byteLength;
  data.set(bytes);
  return bytes.byteLength;
}

/** Reads the JSON in the shared buffer (TextDecoder reads only unshared memory: `slice` copies). */
export function readJson<T>(buffer: SharedArrayBuffer, length: number): T {
  return JSON.parse(decoder.decode(new Uint8Array(buffer, HEADER_BYTES, length).slice())) as T;
}

export const control = (buffer: SharedArrayBuffer) => new Int32Array(buffer, 0, 2);
