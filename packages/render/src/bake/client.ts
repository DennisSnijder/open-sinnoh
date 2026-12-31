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
/** All that was asked of a worker that has not answered yet; null once it has: its script is there. */
let unanswered: Ask[] | null = null;
let fields = 0;
const open = new Map<number, MapWorker>();

/** `asked`: what the one before was asked, which did not start (a dropped request): this is the second try. */
function start(asked?: Ask[]): void {
  const started = (worker = new Worker(new URL('./map-worker.ts', import.meta.url), { type: 'module', name: 'opensinnoh-maps' }));
  unanswered = asked ?? [];
  started.onmessage = ({ data }: MessageEvent<Answer>) => {
    unanswered = null;
    open.get(data.field)?.answered(data);
  };
  started.onerror = (e) => {
    started.terminate();
    if (unanswered && !asked) return start(unanswered);
    // It does not start, or something in it went wrong outside a build: nothing it owes comes any more.
    worker = null;
    const lost = [...open.values()];
    open.clear();
    for (const field of lost) field.lost(new Error(`the map worker failed: ${e.message || 'it did not start'}`));
  };
  for (const ask of unanswered) started.postMessage(ask);
}

/** The map's worker (map-worker.ts) for one field's files: builds its chunks and reads its textures off the page's thread. */
export class MapWorker {
  private readonly field = ++fields;
  private readonly builds = new Map<number, Waiting<Baked>>();
  private asked = 0;
  /** Textures, set lists and rigs by ref: those waited for, and those that came before anyone asked. */
  private readonly waiting = new Map<AssetRef, Waiting<Piece>>();
  private readonly early = new Map<AssetRef, Piece>();
  /** Count of texture/rig pieces in `early` (excluding tiny set lists), so `pruneEarly()` is O(1) when none sit there. */
  private earlyMedia = 0;
  /** Why the page could not read a file the worker asked for. */
  private readonly unread = new Map<AssetRef, unknown>();
  private failed: Error | null = null;
  private closing = false;

  constructor(private readonly source: AssetSource) {
    if (!worker) start();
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

  /** Tells the worker the page evicted these refs so future bakes re-send them. */
  forget(what: { textures?: readonly AssetRef[]; rigs?: readonly AssetRef[] }): void {
    const textures = what.textures?.length ? what.textures : undefined;
    const rigs = what.rigs?.length ? what.rigs : undefined;
    if (!textures && !rigs) return;
    for (const ref of [...(textures ?? []), ...(rigs ?? [])]) {
      const piece = this.early.get(ref);
      if (piece) {
        this.dropEarly(ref, piece);
      }
    }
    this.post({ field: this.field, forget: { ...(textures ? { textures } : {}), ...(rigs ? { rigs } : {}) } });
  }

  /**
   * Drops unconsumed proactive textures/rigs once no builds or waits are in flight, closing their bitmaps.
   * Only notifies the worker via `forget` for refs the page does NOT already hold in `held` (avoiding re-decode churn
   * when an explicit request raced with a proactive send).
   */
  pruneEarly(held?: { texture(ref: AssetRef): boolean; rig(ref: AssetRef): boolean }): void {
    if (this.builds.size || this.waiting.size || !this.earlyMedia) return;
    const textures: AssetRef[] = [];
    const rigs: AssetRef[] = [];
    for (const [ref, piece] of this.early) {
      if ('image' in piece) {
        this.dropEarly(ref, piece);
        if (!held?.texture(ref)) textures.push(ref);
      } else if ('rig' in piece) {
        this.dropEarly(ref, piece);
        if (!held?.rig(ref)) rigs.push(ref);
      }
    }
    if (textures.length || rigs.length) this.post({ field: this.field, forget: { textures, rigs } });
  }

  /** Lets the worker forget the field, once what was asked of it is here. */
  close(): void {
    this.closing = true;
    for (const piece of this.early.values()) closePiece(piece);
    this.early.clear();
    this.earlyMedia = 0;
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
    else if (this.closing) closePiece(answer.piece);
    else {
      const prev = this.early.get(answer.ref);
      if (prev) this.dropEarly(answer.ref, prev);
      this.early.set(answer.ref, answer.piece);
      if (isMediaPiece(answer.piece)) this.earlyMedia++;
    }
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
    if (early) {
      this.early.delete(ref);
      if (isMediaPiece(early)) this.earlyMedia--;
      return Promise.resolve(early);
    }
    return this.wait(this.waiting, ref, ask);
  }

  private dropEarly(ref: AssetRef, piece: Piece): void {
    closePiece(piece);
    this.early.delete(ref);
    if (isMediaPiece(piece)) this.earlyMedia--;
  }

  private wait<K, T>(list: Map<K, Waiting<T>>, key: K, ask: Ask): Promise<T> {
    return new Promise((resolve, reject) => {
      if (this.failed) return reject(this.failed);
      // A closing field's loads go no further. The answer may have come already and been let go, and the field would wait for it for good.
      if (this.closing) return;
      list.set(key, { resolve, reject });
      this.post(ask);
    });
  }

  private post(ask: Ask): void {
    // The worker has forgotten a closed field: what the field still loads goes no further, and nobody waits for it.
    if (!open.has(this.field)) return;
    unanswered?.push(ask);
    worker!.postMessage(ask);
  }
}

function isMediaPiece(piece: Piece): boolean {
  return 'image' in piece || 'rig' in piece;
}

function closePiece(piece: Piece): void {
  if ('image' in piece) piece.image.close();
}
