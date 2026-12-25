/**
 * Mod Pokétch apps' code (contracts `PoketchAppRecord`): each app's module runs in its own sandbox (packages/sandbox,
 * QuickJS in WebAssembly; `GameOptions.modSandbox` says where: in a Worker in the browser, in-process headless), loaded
 * once before the game ticks it (`Game.loadModCode`) and only when the packs have such an app, so a game without one
 * never loads the WebAssembly. Every new game and loaded save gets fresh sandboxes (`reset`): module-level variables
 * never carry from one run into another, so a save plays on the same in every session.
 *
 * A failed call of the app is the Pokétch's to keep (`PoketchState.appsOff`, saved): it fails the same on every run. A
 * call the browser stopped at its time limit (`SandboxError` kind `timeout`) depends on the machine instead: the app is
 * off here, for this session only, and kept out of the game state (docs/decisions.md, Mods). So is an app that is slow
 * all the time (`AppTime`): that is measured only with a clock (`GameOptions.modClock`: normal play in the browser), so
 * headless runs and replays never depend on how fast the machine is.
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
  time: AppTime;
}

/**
 * An app may take a quarter of the game's time: `ms` of a window of `ticks` (one second of game). It is off after
 * `windows` slow windows in a row, and a tick counts for `tickMs` at most, so a third of the ticks must be slow: a busy
 * phone that hitches, or a tab that wakes up, makes a few ticks very slow or a second bad, and neither says anything
 * about the app. For scale: demo-mod's Tally takes about 0.2 ms a tick on a laptop, and 0.8 ms when it draws.
 */
export const APP_TIME = { ticks: 30, ms: 250, tickMs: 25, windows: 5 } as const;

/** The time one app takes, tick by tick. */
class AppTime {
  private ticks = 0;
  private ms = 0;
  private slowWindows = 0;
  private tickMs = 0;

  add(ms: number): void {
    this.tickMs += ms;
  }

  /** A tick of the app begins: the last one is counted. Gives the app's ms per tick once it was too slow for too long. */
  tick(): number | null {
    this.ms += Math.min(this.tickMs, APP_TIME.tickMs);
    this.tickMs = 0;
    if (++this.ticks < APP_TIME.ticks) return null;
    const { ms } = this;
    this.slowWindows = ms > APP_TIME.ms ? this.slowWindows + 1 : 0;
    this.ticks = this.ms = 0;
    return this.slowWindows >= APP_TIME.windows ? ms / APP_TIME.ticks : null;
  }
}

export class ModApps implements PoketchModHost {
  private loaded: Map<Id, LoadedApp> | null = null;
  private loading: Promise<void> | null = null;
  /** Apps off for this session, with why: their module did not load, the browser stopped a call, or they were too slow. */
  private readonly off = new Map<Id, string>();

  constructor(
    private readonly apps: readonly PoketchAppRecord[],
    private readonly read: ModFileReader | undefined,
    private readonly loadEngine: SandboxLoader | undefined,
    /** `saved`: off in the save (`PoketchState.appsOff`); else off for this session only. */
    private readonly notify: (app: PoketchAppRecord, error: Error, saved: boolean) => void,
    /** Milliseconds, to measure the apps' time with; without it no app is ever too slow. */
    private readonly now?: () => number,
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
          loaded.set(record.id, { record, source, engine, sandbox: null, time: new AppTime() });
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
    const { sandbox, time } = this.loaded.get(app) ?? {};
    if (!sandbox || !time) throw new Error(`no code for the mod Pokétch app ${app}`);
    const { now } = this;
    return {
      call: (fn, ...args) => {
        // `step` is the first call of the app's tick. It is off before the call, so its state is the last tick's.
        const slow = now && fn === 'step' ? time.tick() : null;
        if (slow !== null) {
          const error = new Error(`It slowed the whole game down: its code took about ${Math.round(slow)} ms of every ${Math.round(1000 / APP_TIME.ticks)} ms.`);
          this.turnOff(app, error);
          throw error;
        }
        const start = now?.() ?? 0;
        try {
          return sandbox.call(fn, ...(args as never[]));
        } catch (e) {
          if ((e as SandboxError).kind === 'timeout') this.turnOff(app, e as Error);
          throw e;
        } finally {
          if (now) time.add(now() - start);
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
      app.time = new AppTime();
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
