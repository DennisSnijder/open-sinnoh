/**
 * The page's half of `runReplay` (replay.ts): the replay runner over `window.openSinnohGame`, in the page. A module of
 * the browser-test build (vite.browser.config.ts), so it runs the app's own copy of the game code.
 */
import type { Id } from '@opensinnoh/core';
import { runReplay, type ReplayDriver, type ReplayResult } from '@opensinnoh/game';

export interface PageReplay {
  text: string;
  seed?: number;
  repeat?: boolean;
  name?: string;
  /** The replays `from` lines lead to, by `resolveKey`. */
  resolved: Record<string, { name: string; text: string }>;
  chainedScreenshots?: { source: string; flags: string };
  /** The driver's methods the spec's side runs. */
  ours: (keyof ReplayDriver)[];
  /** The line types `beforeLine` is asked about; null for a replay without one, 'all' for every line. */
  hooks: string[] | 'all' | null;
}

/** Calls the spec's side: a driver method, or `beforeLine`. */
export type CallSpec = (method: string, args: unknown[]) => Promise<unknown>;

export const resolveKey = (file: string, base: string | undefined): string => `${base ?? ''}\n${file}`;

/** The page draws at least this often while a replay runs, so what it plays past is still drawn now and then. */
const DRAW_EVERY_MS = 25;

export async function playInPage(replay: PageReplay, call: CallSpec): Promise<ReplayResult> {
  const game = window.openSinnohGame!;
  const bridge: Omit<ReplayDriver, 'screenshot' | 'viewport'> = {
    reset: (seed) => game.reset(seed),
    advance: (n) => game.advance(n),
    press: (b) => game.press(b),
    release: (b) => game.release(b),
    touch: (x, y) => game.touch(x, y),
    untouch: () => game.untouch(),
    tap: (id) => game.tap(id),
    snapshot: () => game.snapshot(),
    save: () => game.save(),
    load: (json, entry) => game.load(json, entry),
    resetSave: () => game.resetSave(),
    until: (until, max) => game.until(until, max),
    advanceText: (max, close) => game.advanceText(max, close),
    fieldMove: (slot: number, move: Id) => game.useFieldMove(slot, move),
    setClock: (date, time) => game.setClock(date, time),
    battleChoose: (choice) => game.battleChoose(choice),
    battleAuto: (max, move) => game.battleAuto(max, move),
    grind: (slot, level, dirs, max) => game.grind(slot, level, dirs, max),
    setWildBattles: (mode) => game.setWildBattles(mode),
    setEvolutions: (mode) => game.setEvolutions(mode),
    openMysteryGift: () => game.openMysteryGift(),
    battleCatch: (ball, max) => game.battleCatch(ball, max),
  };
  let drawn = performance.now();
  const driver: Record<string, (...args: unknown[]) => unknown> = {};
  for (const [name, run] of Object.entries(bridge) as [string, (...args: unknown[]) => unknown][])
    driver[name] = async (...args) => {
      const result = await run(...args);
      if (performance.now() - drawn > DRAW_EVERY_MS) {
        await new Promise(requestAnimationFrame);
        drawn = performance.now();
      }
      return result;
    };
  for (const name of replay.ours)
    driver[name] = async (...args) => {
      const result = await call(name, args);
      return name === 'snapshot' ? (JSON.parse(result as string) as unknown) : result;
    };
  const { hooks, chainedScreenshots: shots } = replay;
  return runReplay(driver as unknown as ReplayDriver, replay.text, {
    registries: window.openSinnohApp!.game.registries,
    ...(replay.seed === undefined ? {} : { seed: replay.seed }),
    ...(replay.repeat === undefined ? {} : { repeat: replay.repeat }),
    ...(replay.name === undefined ? {} : { name: replay.name }),
    resolve(file, base) {
      const sub = replay.resolved[resolveKey(file, base)];
      if (!sub) throw new Error(`${base ?? 'replay'}: "from ${file}" was not resolved for the page`);
      return sub;
    },
    ...(hooks ? { beforeLine: async (line, tick) => (hooks === 'all' || hooks.includes(line.action.type) ? ((await call('beforeLine', [line, tick])) as boolean | undefined) : undefined) } : {}),
    ...(shots ? { chainedScreenshots: new RegExp(shots.source, shots.flags) } : {}),
  });
}
