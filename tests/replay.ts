/** `runReplay` for the ROM tests: the gate plays a replay once, the soak twice, and requires the same end (tests/soak.ts). */
import { runReplay as run, type ReplayResult } from '@opensinnoh/game';
import { SOAK } from './soak.ts';

/** `ReplayResult.determinism` of a replay without its own `repeat`. */
export const DETERMINISM: ReplayResult['determinism'] = SOAK ? 'identical' : 'not-run';

/** How often `runReplay` plays a replay without its own `repeat`: what a test collects along the way comes this many times. */
export const RUNS = SOAK ? 2 : 1;

export const runReplay: typeof run = (driver, text, options) => run(driver, text, { repeat: SOAK, ...options });
