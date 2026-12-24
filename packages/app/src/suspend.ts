/**
 * The suspend point (OpenSinnoh, a Switch-style suspend; docs/decisions.md): phones kill hidden tabs, so when
 * the page hides the game is kept in its own save slot, next to the real save the in-game SAVE writes. The next
 * CONTINUE loads it when it is newer than the save (more play ticks; a new game's beside an older adventure's save: the
 * one written last), and every load clears it, so it is never a second save to go back to. It is the game's state at the hide when the field can be saved then (idle, no menu,
 * no battle), else the last idle moment, which is checked every IDLE_EVERY ticks. Changeable in Options (DATA):
 * `lantern-nds:suspend`, on by default. Never in replays.
 */
import type { SaveEnvelope } from '@opensinnoh/contracts';
import type { Game } from '@opensinnoh/game';

export const SUSPEND_SLOT = 'suspend';
const KEY = 'lantern-nds:suspend'; // pre-rename name, kept: players' stored data uses it
/** How often (ticks) the last idle moment is kept: about every three seconds. */
const IDLE_EVERY = 90;

/** Whether the suspend point is on (device data: anything unreadable counts as on, the default). */
export function suspendOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Turns it on or off; returns the storage error, or null. */
export function setSuspendOn(on: boolean): string | null {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export interface SuspendStore {
  put(slot: string, save: SaveEnvelope): Promise<void>;
  get(slot: string): Promise<string | undefined>;
  remove(slot: string): Promise<void>;
}

/** `slot`: this game's suspend slot (`SUSPEND_SLOT`, scoped to the game: game-scope.ts). */
export function createSuspend(deps: { game: () => Game; store: SuspendStore; on(): boolean; slot: string; /** Throws when a point would not load again (`checkSave`): it is not written. */ check(point: SaveEnvelope): void }) {
  /** The last idle moment (an envelope), or null. */
  let idle: SaveEnvelope | null = null;
  let since = IDLE_EVERY;
  /** Writes the point: now when the field can be saved, else the last idle moment; false when there is neither. */
  const keep = async (): Promise<boolean> => {
    const game = deps.game();
    const point = game.canSave() ? game.save() : idle;
    if (!point) return false;
    deps.check(point);
    await deps.store.put(deps.slot, point);
    return true;
  };
  return {
    /** Once a field tick, after it: keeps the last idle moment fresh. */
    tick(): void {
      if (++since < IDLE_EVERY || !deps.game().canSave()) return;
      since = 0;
      idle = deps.game().save();
    },
    /** The page hides: the suspend point is written, when it is on in Options. */
    async hide(): Promise<void> {
      if (deps.on()) await keep();
    },
    /** The player must reload to go on (a stale build): the point is written whatever Options say. False: there was no moment to keep. */
    keep,
    /** A game was loaded or started: the old moment is gone, and the stored point is cleared. */
    loaded(): Promise<void> {
      idle = null;
      since = IDLE_EVERY;
      return deps.store.remove(deps.slot);
    },
    /** What CONTINUE loads: the suspend point's JSON when it is newer than the save (`pointWins`), else the save's; undefined when there is neither. */
    async pick(save: string | undefined): Promise<string | undefined> {
      const point = await deps.store.get(deps.slot);
      if (point === undefined || save === undefined) return point ?? save;
      return pointWins(point, save) ? point : save;
    },
  };
}

/** What tells two saves apart, whatever their schema version; null when unreadable. */
function read(json: string): { ticks: number; seed: unknown; trainer: unknown; savedAt: number } | null {
  try {
    const { state, savedAt } = JSON.parse(json) as { state?: { tick?: unknown; seed?: unknown; trainerId?: unknown }; savedAt?: unknown };
    return typeof state?.tick === 'number' ? { ticks: state.tick, seed: state.seed, trainer: state.trainerId, savedAt: typeof savedAt === 'string' ? Date.parse(savedAt) : NaN } : null;
  } catch {
    return null;
  }
}

/**
 * Whether two saves are of different adventures: each new game draws its seed, which never changes, and its trainer ID
 * (the oldest saves have neither). False when either is unreadable.
 */
export function otherAdventure(a: string, b: string): boolean {
  const x = read(a);
  const y = read(b);
  if (!x || !y) return false;
  const differ = (p: unknown, q: unknown) => p !== undefined && q !== undefined && p !== q;
  return differ(x.seed, y.seed) || differ(x.trainer, y.trainer);
}

/**
 * In one adventure the one with more play ticks is newer. Between two (a new game not saved yet, over an older save)
 * ticks say nothing: the one written last wins, and the point when that cannot be told, since the save stays in its slot
 * either way. An unreadable one loses (its load would report the problem).
 */
function pointWins(point: string, save: string): boolean {
  const p = read(point);
  const s = read(save);
  if (!p || !s) return p !== null;
  return otherAdventure(point, save) ? !(s.savedAt > p.savedAt) : p.ticks > s.ticks;
}
