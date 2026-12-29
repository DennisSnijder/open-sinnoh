import type { AssetRef, AssetSource } from '@opensinnoh/contracts';
import type { BakeJob, Baked, Decoded, Piece } from './bake.ts';
import type { Rig } from './gltf.ts';
import { setList } from './set-files.ts';
import type { Answer, Ask, Failure } from './map-worker.ts';

interface Waiting<T> {
  resolve(value: T): void;
  reject(e: unknown): void;
}

/** One worker for the page, kept from one field to the next. */
let worker: Worker | null = null;
let fields = 0;
const open = new Map<number, MapWorker>();

function started(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./map-worker.ts', import.meta.url), { type: 'module', name: 'opensinnoh-maps' });
  worker.onmessage = ({ data }: MessageEvent<Answer>) => open.get(data.field)?.answered(data);
  // It did not start, or something in it went wrong outside a build: nothing it owes comes any more.
  worker.onerror = (e) => {
    worker = null;
    for (const field of open.values()) field.lost(new Error(`the map worker failed: ${e.message || 'it did not start'}`));
  };
  return worker;
}

/** The map's worker (map-worker.ts) for one field's files: builds its chunks and reads its textures off the page's thread. */
export class MapWorker {
  private readonly field = ++fields;
  private readonly worker = started();
  private readonly builds = new Map<number, Waiting<Baked>>();
  private asked = 0;
  /** Textures, set lists and rigs by ref: those waited for, and those that came before anyone asked. */
  private readonly waiting = new Map<AssetRef, Waiting<Piece>>();
  private readonly early = new Map<AssetRef, Piece>();
  /** Why the page could not read a file the worker asked for. */
  private readonly unread = new Map<AssetRef, unknown>();
  private failed: Error | null = null;
  private closing = false;

  constructor(private readonly source: AssetSource) {
    open.set(this.field, this);
    this.post({ field: this.field, open: source.stored ?? {} });
  }

  bake(job: BakeJob): Promise<Baked> {
    const id = ++this.asked;
    return this.wait(this.builds, id, { field: this.field, id, bake: job });
  }

  async texture(ref: AssetRef): Promise<Decoded> {
    return (await this.piece(ref, { field: this.field, texture: ref })) as Decoded;
  }

  async set(set: AssetRef): Promise<string[]> {
    return ((await this.piece(setList(set), { field: this.field, set })) as Extract<Piece, { names: string[] }>).names;
  }

  async rig(model: AssetRef): Promise<Rig | null> {
    return ((await this.piece(model, { field: this.field, rig: model })) as Extract<Piece, { rig: unknown }>).rig;
  }

  /** Lets the worker forget the field, once what was asked of it is here. */
  close(): void {
    this.closing = true;
    this.early.clear();
    if (this.builds.size || this.waiting.size) return;
    this.post({ field: this.field, close: true });
    open.delete(this.field);
  }

  answered(answer: Answer): void {
    if ('read' in answer) {
      this.source.get(answer.read).then(
        (blob) => this.post({ field: this.field, file: answer.read, blob }),
        (e: unknown) => {
          this.unread.set(answer.read, e);
          this.post({ field: this.field, file: answer.read, blob: null });
        },
      );
      return;
    }
    const [from, key] = 'id' in answer ? [this.builds, answer.id] : [this.waiting, answer.ref];
    const waiting = (from as Map<unknown, Waiting<unknown>>).get(key);
    from.delete(key as never);
    if ('failed' in answer) waiting?.reject(this.errorOf(answer.failed));
    else if ('baked' in answer) waiting?.resolve(answer.baked);
    else if (waiting) waiting.resolve(answer.piece);
    else if (!this.closing) this.early.set(answer.ref, answer.piece);
    if (this.closing) this.close();
  }

  lost(e: Error): void {
    this.failed = e;
    for (const waiting of [...this.builds.values(), ...this.waiting.values()]) waiting.reject(e);
    this.builds.clear();
    this.waiting.clear();
  }

  private errorOf({ message, stack, file }: Failure): unknown {
    return (file && this.unread.get(file)) ?? Object.assign(new Error(message), { stack });
  }

  private piece(ref: AssetRef, ask: Ask): Promise<Piece> {
    const early = this.early.get(ref);
    this.early.delete(ref);
    return early ? Promise.resolve(early) : this.wait(this.waiting, ref, ask);
  }

  private wait<K, T>(list: Map<K, Waiting<T>>, key: K, ask: Ask): Promise<T> {
    return new Promise((resolve, reject) => {
      if (this.failed) return reject(this.failed);
      list.set(key, { resolve, reject });
      this.post(ask);
    });
  }

  private post(ask: Ask): void {
    // The worker has forgotten a closed field: what the field still loads goes no further, and nobody waits for it.
    if (open.has(this.field)) this.worker.postMessage(ask);
  }
}
