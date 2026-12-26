/**
 * The suspend point (OpenSinnoh, a Switch-style suspend; docs/decisions.md): phones kill hidden tabs, so when
 * the page hides or goes away the game is kept in its own save slot, next to the real save the in-game SAVE writes, and
 * about once a minute while it is played (a killed tab says nothing). The next CONTINUE loads it when it is newer than
 * the save (more play ticks; a new game's beside an older adventure's save: the one written last), and every load clears
 * it, so it is never a second save to go back to. It is the game's state at the hide when the field can be saved then
 * (idle, no menu, no battle), else the last idle moment, which is checked every IDLE_EVERY ticks. Changeable in Options
 * (DATA): `lantern-nds:suspend`, on by default. Never in replays.
 *
 * A crash keeps the place too, but a place that crashes again must not come between the player and the save. So a crash
 * never replaces a point this run already wrote (it is up to a minute old, a moment the game got past), and when the
 * game crashes a second time before it was played for a minute, the point goes: CONTINUE is the save again.
 */
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { NewerSaveError, PackMismatchError, saveFromJson, type Game } from '@opensinnoh/game';
import { readStored, store } from './device-store.ts';

export const SUSPEND_SLOT = 'suspend';
const KEY = 'lantern-nds:suspend'; // pre-rename name, kept: players' stored data uses it
/** How often (ticks) the last idle moment is kept: about every three seconds. */
const IDLE_EVERY = 90;
/** Ticks between two points written while playing, and how long a game must run after a crash to count as sound: a minute. */
const MINUTE = 1800;
/** With the slot after it: the point of a page that went away while it showed (`leave`), until the next start. */
const LEFT_KEY = 'opensinnoh:suspend-left:';
/** Set by a crash, cleared once the game has run for a MINUTE. */
const CRASHED_KEY = 'lantern-nds:suspend-crashed';

const crashedBefore = (): boolean => readStored(CRASHED_KEY) !== null;

function setCrashed(crashed: boolean): void {
  try {
    if (crashed) localStorage.setItem(CRASHED_KEY, '1');
    else localStorage.removeItem(CRASHED_KEY);
  } catch (e) {
    console.error(`suspend: the crash is not remembered (${(e as Error).message})`);
  }
}

/** Whether the suspend point is on (device data: anything unreadable counts as on, the default). */
export function suspendOn(): boolean {
  return readStored(KEY) !== 'off';
}

/** Turns it on or off; returns the storage error, or null. */
export function setSuspendOn(on: boolean): string | null {
  return store(KEY, on ? 'on' : 'off');
}

export interface SuspendStore {
  put(slot: string, save: SaveEnvelope): Promise<void>;
  get(slot: string): Promise<string | undefined>;
  remove(slot: string): Promise<void>;
}

/** `slot`: this game's suspend slot (`SUSPEND_SLOT`, scoped to the game: game-scope.ts). */
export function createSuspend(deps: { game: () => Game; store: SuspendStore; on(): boolean; slot: string; /** Throws when a point would not load (`checkSave`): it is not written, nor picked. */ check(point: unknown): void }) {
  /** The last idle moment (an envelope), or null. */
  let idle: SaveEnvelope | null = null;
  let since = IDLE_EVERY;
  /** Ticks since the game was loaded or started, and at the last point written while playing. */
  let played = 0;
  let wroteAt = 0;
  /** This run's point is in the slot. */
  let written = false;
  /** The game crashed: its state is not to be kept any more. */
  let over = false;
  const write = async (point: SaveEnvelope): Promise<void> => {
    deps.check(point);
    await deps.store.put(deps.slot, point);
    written = true;
  };
  /** The game now when the field can be saved, else the last idle moment, or null. */
  const moment = (): SaveEnvelope | null => (deps.game().canSave() ? deps.game().save() : idle);
  const leftKey = LEFT_KEY + deps.slot;
  const forgetLeft = (): void => {
    // A storage that refuses has nothing left in it.
    if (readStored(leftKey) !== null) localStorage.removeItem(leftKey);
  };
  return {
    /** Once a field tick, after it: keeps the last idle moment fresh. Resolves once a due point is written (most ticks: null). */
    tick(): Promise<void> | null {
      played++;
      if (++since < IDLE_EVERY || !deps.game().canSave()) return null;
      since = 0;
      idle = deps.game().save();
      if (played - wroteAt < MINUTE) return null;
      wroteAt = played;
      setCrashed(false);
      return deps.on() ? write(idle) : null;
    },
    /** The page hides: the suspend point is written, when it is on in Options. */
    async hide(): Promise<void> {
      const point = deps.on() && !over ? moment() : null;
      if (point) await write(point);
    },
    /**
     * The page goes away while it shows (reloaded, closed, sent to another page). Safari drops an IndexedDB write that
     * starts now, so the point goes to localStorage, which has it before this returns; the next start puts it in the slot.
     */
    leave(): void {
      const point = deps.on() && !over ? moment() : null;
      if (!point) return;
      deps.check(point);
      const refused = store(leftKey, JSON.stringify(point));
      if (refused) throw new Error(refused);
    },
    /** At a start, before the slot is read: the point a page left goes in, unless the one there is newer (another tab's). */
    async arrive(): Promise<void> {
      const left = readStored(leftKey);
      if (left === null) return;
      const point = await deps.store.get(deps.slot);
      if (point === undefined || pointWins(left, point)) await deps.store.put(deps.slot, JSON.parse(left) as SaveEnvelope);
      forgetLeft();
    },
    /**
     * The game is sound but the player must reload to go on (a stale build, lost graphics): the point is written whatever
     * Options say. False: there was no moment to keep.
     */
    async keep(): Promise<boolean> {
      over = true;
      const point = moment();
      if (point) await write(point);
      return point !== null;
    },
    /** The game crashed. True when CONTINUE goes on from a kept place (see above), false when from the save. */
    async crashed(): Promise<boolean> {
      over = true;
      if (!deps.on()) return false;
      const again = crashedBefore() && played < MINUTE;
      setCrashed(true);
      if (again) {
        await deps.store.remove(deps.slot);
        return false;
      }
      if (written) return true;
      if (!idle) return false;
      await write(idle);
      return true;
    },
    /**
     * A game was loaded (`from`) or started: the old moment is gone, and the stored point is cleared. `from` is the first
     * moment: a game that crashes before the next (a mod's broken map) still has the place CONTINUE took it from.
     */
    loaded(from: SaveEnvelope | null = null): Promise<void> {
      idle = from;
      since = IDLE_EVERY;
      played = wroteAt = 0;
      written = false;
      forgetLeft();
      return deps.store.remove(deps.slot);
    },
    /**
     * What CONTINUE loads: the suspend point's JSON when it is newer than the save (`pointWins`), else the save's;
     * undefined when there is neither. A damaged point never hides the save; one the player can still use (a mod to turn
     * on, a newer version) stays picked, and its load says so.
     */
    async pick(save: string | undefined): Promise<string | undefined> {
      const point = await deps.store.get(deps.slot);
      if (point === undefined || save === undefined) return point ?? save;
      if (!pointWins(point, save)) return save;
      try {
        deps.check(saveFromJson(point));
      } catch (e) {
        if (e instanceof PackMismatchError || e instanceof NewerSaveError) return point;
        console.error(`suspend: the point is damaged, CONTINUE is the save (${(e as Error).message})`);
        return save;
      }
      return point;
    },
  };
}

/** What tells two saves apart, whatever their schema version, and the packs in it; null when unreadable. */
export function readSave(json: string): { ticks: number; seed: unknown; trainer: unknown; savedAt: number; /** `id@version`. */ packs: string[]; /** Its mods' names by id, those it knows. */ names: Map<string, string> } | null {
  try {
    const { state, savedAt } = JSON.parse(json) as { state?: { tick?: unknown; seed?: unknown; trainerId?: unknown; packs?: { id: string; version: string; name?: string }[] }; savedAt?: unknown };
    if (typeof state?.tick !== 'number') return null;
    const packs = Array.isArray(state.packs) ? state.packs : [];
    return { ticks: state.tick, seed: state.seed, trainer: state.trainerId, savedAt: typeof savedAt === 'string' ? Date.parse(savedAt) : NaN, packs: packs.map((p) => `${p.id}@${p.version}`), names: new Map(packs.flatMap((p) => (typeof p.name === 'string' ? [[p.id, p.name]] : []))) };
  } catch {
    return null;
  }
}

/**
 * Whether two saves are of different adventures: each new game draws its seed, which never changes, and its trainer ID
 * (the oldest saves have neither). False when either is unreadable.
 */
export function otherAdventure(a: string, b: string): boolean {
  const x = readSave(a);
  const y = readSave(b);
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
  const p = readSave(point);
  const s = readSave(save);
  if (!p || !s) return p !== null;
  return otherAdventure(point, save) ? !(s.savedAt > p.savedAt) : p.ticks > s.ticks;
}
