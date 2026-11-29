/**
 * Mod Pokétch apps' code (contracts `PoketchAppRecord`): each app's module runs in its own sandbox
 * (packages/sandbox, QuickJS in WebAssembly), loaded once before the game ticks it (`Game.loadModCode`) and only
 * when the packs have such an app, so a game without one never loads the WebAssembly. A call that fails turns the
 * app off until the game resets, with a notice; the game itself goes on.
 */
import type { Id } from '@opensinnoh/core';
import type { PoketchAppRecord, PoketchModCode, PoketchModHost } from '@opensinnoh/contracts';

/** Reads a pack file (an `AssetRef`) as text: the app's AssetSource, or a pack folder headless. */
export type ModFileReader = (ref: Id) => Promise<string>;

export class ModApps implements PoketchModHost {
  private codes: Map<Id, PoketchModCode> | null = null;
  private loading: Promise<void> | null = null;
  /** Apps turned off, with why. */
  private readonly off = new Map<Id, string>();

  constructor(
    private readonly apps: readonly PoketchAppRecord[],
    private readonly read: ModFileReader | undefined,
    private readonly notify: (app: PoketchAppRecord, error: Error) => void,
  ) {}

  /** Loads the sandbox and every app's module; resolves at once when there are none. */
  load(): Promise<void> {
    if (this.codes || !this.apps.length) return Promise.resolve();
    const read = this.read;
    if (!read) return Promise.reject(new Error(`the packs have mod Pokétch apps (${this.apps.map((a) => a.id).join(', ')}) but the game cannot read mod files (GameOptions.modFiles)`));
    this.loading ??= (async () => {
      const [{ loadSandboxEngine }, sources] = await Promise.all([import('@opensinnoh/sandbox'), Promise.all(this.apps.map((a) => read(a.code)))]);
      const engine = await loadSandboxEngine();
      const codes = new Map<Id, PoketchModCode>();
      this.apps.forEach((a, i) => {
        try {
          codes.set(a.id, engine.create({ mod: a.id, source: sources[i]! }));
        } catch (e) {
          this.failed(a.id, e as Error);
        }
      });
      this.codes = codes;
    })();
    this.loading.catch(() => (this.loading = null));
    return this.loading;
  }

  code(app: Id): PoketchModCode | null {
    if (this.off.has(app)) return null;
    if (!this.codes) throw new Error(`the mod Pokétch app ${app} runs before its code is loaded (Game.loadModCode)`);
    const code = this.codes.get(app);
    if (!code) throw new Error(`no code for the mod Pokétch app ${app}`);
    return code;
  }

  failed(app: Id, error: Error): void {
    if (this.off.has(app)) return;
    this.off.set(app, error.message);
    const record = this.apps.find((a) => a.id === app);
    if (!record) throw new Error(`unknown mod Pokétch app ${app}`);
    this.notify(record, error);
  }

  /** A new game tries the apps that failed again (a replay's second run must start as its first did). */
  reset(): void {
    this.off.clear();
  }
}
