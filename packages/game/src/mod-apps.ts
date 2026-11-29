/**
 * Mod Pokétch apps' code (contracts `PoketchAppRecord`): each app's module runs in its own sandbox (packages/sandbox,
 * QuickJS in WebAssembly; `GameOptions.modSandbox` says where: in a Worker in the browser, in-process headless), loaded
 * once before the game ticks it (`Game.loadModCode`) and only when the packs have such an app, so a game without one
 * never loads the WebAssembly. Every new game and loaded save gets fresh sandboxes (`reset`): module-level variables
 * never carry from one run into another, so a save plays on the same in every session.
 *
 * A failed call of the app is the Pokétch's to keep (`PoketchState.appsOff`, saved): it fails the same on every run. A
 * call the browser stopped at its time limit (`SandboxError` kind `timeout`) depends on the machine instead: the app is
 * off here, for this session only, and kept out of the game state (docs/decisions.md, Mods).
 */
import type { Id } from '@opensinnoh/core';
import type { PoketchAppRecord, PoketchModCode, PoketchModHost } from '@opensinnoh/contracts';
import type { Sandbox, SandboxEngine, SandboxError } from '@opensinnoh/sandbox';

/** Reads a pack file (an `AssetRef`) as text: the app's AssetSource, or a pack folder headless. */
export type ModFileReader = (ref: Id) => Promise<string>;
/** Loads a sandbox engine (one per app: a stopped app's engine is not reused). */
export type SandboxLoader = () => Promise<SandboxEngine>;

interface LoadedApp {
  record: PoketchAppRecord;
  source: string;
  engine: SandboxEngine;
  sandbox: Sandbox | null;
}

export class ModApps implements PoketchModHost {
  private loaded: Map<Id, LoadedApp> | null = null;
  private loading: Promise<void> | null = null;
  /** Apps off for this session, with why: their module did not load, or the browser stopped a call. */
  private readonly off = new Map<Id, string>();

  constructor(
    private readonly apps: readonly PoketchAppRecord[],
    private readonly read: ModFileReader | undefined,
    private readonly loadEngine: SandboxLoader | undefined,
    /** `saved`: off in the save (`PoketchState.appsOff`); else off for this session only. */
    private readonly notify: (app: PoketchAppRecord, error: Error, saved: boolean) => void,
  ) {}

  /** Loads every app's module into a sandbox of its own; resolves at once when there are none. */
  load(): Promise<void> {
    if (this.loaded || !this.apps.length) return Promise.resolve();
    const { read, loadEngine } = this;
    const ids = this.apps.map((a) => a.id).join(', ');
    if (!read) return Promise.reject(new Error(`the packs have mod Pokétch apps (${ids}) but the game cannot read mod files (GameOptions.modFiles)`));
    if (!loadEngine) return Promise.reject(new Error(`the packs have mod Pokétch apps (${ids}) but the game has no sandbox for them (GameOptions.modSandbox)`));
    this.loading ??= (async () => {
      const loaded = new Map<Id, LoadedApp>();
      await Promise.all(
        this.apps.map(async (record) => {
          const [source, engine] = await Promise.all([read(record.code), loadEngine().catch((e: unknown) => e as Error)]);
          if (engine instanceof Error) return this.turnOff(record.id, engine);
          loaded.set(record.id, { record, source, engine, sandbox: null });
        }),
      );
      this.loaded = loaded;
      this.reset();
    })();
    this.loading.catch(() => (this.loading = null));
    return this.loading;
  }

  code(app: Id): PoketchModCode | null {
    if (this.off.has(app)) return null;
    if (!this.loaded) throw new Error(`the mod Pokétch app ${app} runs before its code is loaded (Game.loadModCode)`);
    const sandbox = this.loaded.get(app)?.sandbox;
    if (!sandbox) throw new Error(`no code for the mod Pokétch app ${app}`);
    return {
      call: (fn, ...args) => {
        try {
          return sandbox.call(fn, ...(args as never[]));
        } catch (e) {
          if ((e as SandboxError).kind === 'timeout') this.turnOff(app, e as Error);
          throw e;
        }
      },
    };
  }

  failed(app: Id, error: Error): void {
    this.tell(app, error, true);
  }

  /** A new game or a loaded save: every app that runs gets a fresh sandbox of its module. */
  reset(): void {
    for (const [id, app] of this.loaded ?? []) {
      if (this.off.has(id)) continue;
      app.sandbox?.dispose();
      app.sandbox = null;
      try {
        app.sandbox = app.engine.create({ mod: id, source: app.source });
      } catch (e) {
        this.turnOff(id, e as Error);
      }
    }
  }

  private turnOff(app: Id, error: Error): void {
    if (this.off.has(app)) return;
    this.off.set(app, error.message);
    const loaded = this.loaded?.get(app);
    loaded?.sandbox?.dispose();
    if (loaded) loaded.sandbox = null;
    this.tell(app, error, false);
  }

  private tell(app: Id, error: Error, saved: boolean): void {
    const record = this.apps.find((a) => a.id === app);
    if (!record) throw new Error(`unknown mod Pokétch app ${app}`);
    this.notify(record, error, saved);
  }
}
