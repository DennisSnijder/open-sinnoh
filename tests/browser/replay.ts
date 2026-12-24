/**
 * `runReplay` for the browser specs: the runner itself runs in the page (page-replay.ts), beside the game. Run from Node
 * it made a round trip for every key, wait and assert: 6,300 for one story replay, most of that replay's time.
 *
 * It takes what the game package's `runReplay` takes. What a spec puts on a `pageDriver` in place of the bridge (its own
 * `screenshot`, a `reset` that loads an anchor), the screenshots and `beforeLine` still run in the spec. A driver that is
 * not a page's (a headless game) runs here. `opensinnoh test` and replays.spec.ts's recordings keep the runner in Node.
 */
import type { Page } from '@playwright/test';
import { parseReplay, type ReplayAction, type ReplayLine } from '@opensinnoh/core';
import { runReplay as runHere, type ReplayDriver, type ReplayOptions, type ReplayResult } from '@opensinnoh/game';
import type { PageDriver } from '../../packages/cli/src/browser.ts';
import { resolveKey, type CallSpec, type PageReplay } from './page-replay.ts';

export interface BrowserReplayOptions extends ReplayOptions {
  /** The line types `beforeLine` acts on (default: it is asked about every line, a round trip each). */
  beforeLineAt?: ReplayAction['type'][];
}

type Method = (...args: unknown[]) => unknown;
const CALL = '__replayCallsSpec';
/** The replay each page runs; the page calls it through one binding. */
const running = new WeakMap<Page, CallSpec>();

export async function runReplay(driver: ReplayDriver, text: string, options: BrowserReplayOptions): Promise<ReplayResult> {
  const { beforeLineAt, ...rest } = options;
  const at = (driver as Partial<PageDriver>).inPage;
  if (!at) return runHere(driver, text, rest);
  const { page, bridge } = at;
  const methods = driver as unknown as Record<string, Method>;
  const ours = (Object.keys(driver) as (keyof PageDriver)[]).filter((m): m is keyof ReplayDriver => m !== 'inPage' && (!(m in bridge) || bridge[m] !== driver[m]));
  if (!running.has(page)) await page.exposeFunction(CALL, (method: string, args: unknown[]) => running.get(page)!(method, args));
  running.set(page, async (method, args) => {
    if (method === 'beforeLine') return options.beforeLine!(args[0] as ReplayLine, args[1] as number);
    const result = await methods[method]!(...args);
    return method === 'snapshot' ? JSON.stringify(result) : result;
  });
  const replay: PageReplay = {
    text,
    resolved: resolved(text, options),
    ours,
    hooks: options.beforeLine ? (beforeLineAt ?? 'all') : null,
    ...(options.seed === undefined ? {} : { seed: options.seed }),
    ...(options.repeat === undefined ? {} : { repeat: options.repeat }),
    ...(options.name === undefined ? {} : { name: options.name }),
    ...(options.chainedScreenshots ? { chainedScreenshots: { source: options.chainedScreenshots.source, flags: options.chainedScreenshots.flags } } : {}),
  };
  return page.evaluate(
    async ({ replay, call }) => {
      const { playInPage } = (await new Function('u', 'return import(u)')('/__test/replay.js')) as typeof import('./page-replay.ts');
      return playInPage(replay, (window as unknown as Record<string, CallSpec>)[call]!);
    },
    { replay, call: CALL },
  );
}

/** The texts the replay's `from` lines lead to, all the way down. A text that does not parse is left to the runner to report. */
function resolved(text: string, options: ReplayOptions): PageReplay['resolved'] {
  const out: PageReplay['resolved'] = {};
  const follow = (text: string, name: string | undefined) => {
    let file: string | undefined;
    try {
      file = parseReplay(text).from?.file;
    } catch {
      return;
    }
    if (file === undefined || !options.resolve || resolveKey(file, name) in out) return;
    const sub = (out[resolveKey(file, name)] = options.resolve(file, name));
    follow(sub.text, sub.name);
  };
  follow(text, options.name);
  return out;
}
