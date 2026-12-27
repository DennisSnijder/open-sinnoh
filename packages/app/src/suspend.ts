/**
 * The suspend point (OpenSinnoh, a Switch-style suspend; docs/decisions.md): phones kill hidden tabs, so when
 * the page hides or goes away the game is kept in its own save slot, next to the real save the in-game SAVE writes, and
 * about once a minute while it is played (a killed tab says nothing). The next CONTINUE loads it when it is newer than
 * the save (more play ticks; a new game's beside an older adventure's save: the one written last), and it stays in its
 * slot until this run writes its own: a phone can kill the tab while the place loads. It is the game's state at the
 * hide when the field can be saved then (idle, no menu, no battle), else the last idle moment (`Game.moment`: between two
 * steps for a player who never stops), which is asked for every IDLE_EVERY ticks. Changeable in Options (DATA): `lantern-nds:suspend`, on by default. Never in replays.
 *
 * A crash keeps the place too, but a place that crashes again must not come between the player and the save. So a crash
 * never replaces a point this run already wrote (it is up to a minute old, a moment the game got past), and when the
 * game crashes a second time before it was played for a minute, the point goes out of the way: CONTINUE is the save again,
 * and the place is the earlier save (save-copy.ts). A tab that was gone while the place loaded counts as a crash.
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
/** Set while the point loads: still there at the next start, the tab was gone before the game's first idle moment. */
const LOADING_KEY = 'lantern-nds:suspend-loading';

const marked = (key: string): boolean => readStored(key) !== null;

function mark(key: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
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

export interface SuspendDeps {
  game: () => Game;
  store: SuspendStore;
  on(): boolean;
  /** This game's suspend slot (`SUSPEND_SLOT`, scoped to the game: game-scope.ts). */
  slot: string;
  /** Throws when a point would not load (`checkSave`): it is not written, nor picked. */
  check(point: unknown): void;
  /** Takes the stored point out of its slot and keeps it as the earlier save (save-copy.ts `aside`). */
  aside(point: string): Promise<void>;
}

export function createSuspend(deps: SuspendDeps) {
  /** The last idle moment (an envelope), or null. */
  let idle: SaveEnvelope | null = null;
  let since = IDLE_EVERY;
  /** Ticks since the game was loaded or started, and at the last point written while playing. */
  let played = 0;
  let wroteAt = 0;
  /** What this run knows to be in the slot: the point it wrote last, or the one CONTINUE took. */
  let stored: SaveEnvelope | null = null;
  /** CONTINUE took the point, and the game has not stood idle yet. */
  let loading = false;
  /** The game crashed: its state is not to be kept any more. */
  let over = false;
  const write = async (point: SaveEnvelope): Promise<void> => {
    deps.check(point);
    await deps.store.put(deps.slot, point);
    stored = point;
  };
  const doneLoading = (): void => {
    if (loading) mark(LOADING_KEY, false);
    loading = false;
  };
  const aside = async (): Promise<void> => {
    const point = await deps.store.get(deps.slot);
    if (point !== undefined) await deps.aside(point);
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
      const point = ++since < IDLE_EVERY ? null : deps.game().moment();
      if (!point) return null;
      since = 0;
      doneLoading();
      idle = point;
      if (played - wroteAt < MINUTE) return null;
      wroteAt = played;
      mark(CRASHED_KEY, false);
      return deps.on() ? write(idle) : null;
    },
    /** The last idle moment as JSON, or null. */
    place: (): string | null => idle && JSON.stringify(idle),
    /** The page hides: the suspend point is written, when it is on in Options. */
    async hide(): Promise<void> {
      doneLoading();
      const point = deps.on() && !over ? moment() : null;
      if (point) await write(point);
    },
    /**
     * Another tab plays from now on (one-tab.ts): the moment is written, unless the slot holds something this run did not
     * put there. A tab the phone had frozen hears of it only when it is shown again, hours of play later.
     */
    async handOver(): Promise<void> {
      const there = await deps.store.get(deps.slot);
      const own = there === undefined ? stored === null : stored !== null && sameMoment(there, stored);
      const point = own && deps.on() && !over ? moment() : null;
      over = true;
      if (point) await write(point);
    },
    /**
     * The page goes away while it shows (reloaded, closed, sent to another page). Safari drops an IndexedDB write that
     * starts now, so the point goes to localStorage, which has it before this returns; the next start puts it in the slot.
     */
    leave(): void {
      doneLoading();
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
      doneLoading();
      if (!deps.on()) return false;
      const again = marked(CRASHED_KEY) && played < MINUTE;
      mark(CRASHED_KEY, true);
      if (again) {
        await aside();
        return false;
      }
      if (stored) return true;
      if (!idle) return false;
      await write(idle);
      return true;
    },
    /**
     * A game is loaded (`from`) or started: the old moment is gone, and the stored point is cleared, unless it is what
     * CONTINUE loads (`point`): then it stays until this run writes one. `from` is the first moment: a game that crashes
     * before the next (a mod's broken map) still has the place CONTINUE took it from.
     */
    async loaded(from: SaveEnvelope | null = null, point = false): Promise<void> {
      idle = from;
      since = IDLE_EVERY;
      played = wroteAt = 0;
      forgetLeft();
      stored = point ? from : null;
      loading = point;
      if (point) mark(LOADING_KEY, true);
      else await deps.store.remove(deps.slot);
    },
    /**
     * What CONTINUE loads: the suspend point's JSON when it is newer than the save (`pointWins`), else the save's;
     * undefined when there is neither. A point the tab did not survive loading twice, or a damaged one, goes aside; one
     * the player can still use (a mod to turn on, a newer version) stays picked, and its load says so.
     */
    async pick(save: string | undefined): Promise<string | undefined> {
      const point = await deps.store.get(deps.slot);
      if (marked(LOADING_KEY)) {
        mark(LOADING_KEY, false);
        const again = marked(CRASHED_KEY);
        mark(CRASHED_KEY, true);
        if (again && point !== undefined) {
          await deps.aside(point);
          return save;
        }
      }
      if (point === undefined || save === undefined) return point ?? save;
      if (!pointWins(point, save)) return save;
      try {
        deps.check(saveFromJson(point));
      } catch (e) {
        if (e instanceof PackMismatchError || e instanceof NewerSaveError) return point;
        console.error(`suspend: the point is damaged, CONTINUE is the save (${(e as Error).message})`);
        await deps.aside(point);
        return save;
      }
      return point;
    },
  };
}

/** Whether the stored point is this one. */
function sameMoment(json: string, point: SaveEnvelope): boolean {
  const { savedAt, state } = JSON.parse(json) as SaveEnvelope;
  return savedAt === point.savedAt && state.tick === point.state.tick;
}

/** What tells two saves apart, whatever their schema version, and the packs in it; null when unreadable. */
export function readSave(json: string): { ticks: number; /** The player's name, when it has one. */ player: string; seed: unknown; trainer: unknown; savedAt: number; /** `id@version`. */ packs: string[]; /** Its mods' names by id, those it knows. */ names: Map<string, string> } | null {
  try {
    const { state, savedAt } = JSON.parse(json) as { state?: { tick?: unknown; names?: { player?: unknown }; seed?: unknown; trainerId?: unknown; packs?: { id: string; version: string; name?: string }[] }; savedAt?: unknown };
    if (typeof state?.tick !== 'number') return null;
    const packs = Array.isArray(state.packs) ? state.packs : [];
    return { ticks: state.tick, player: typeof state.names?.player === 'string' ? state.names.player : '', seed: state.seed, trainer: state.trainerId, savedAt: typeof savedAt === 'string' ? Date.parse(savedAt) : NaN, packs: packs.map((p) => `${p.id}@${p.version}`), names: new Map(packs.flatMap((p) => (typeof p.name === 'string' ? [[p.id, p.name]] : []))) };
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
export function pointWins(point: string, save: string): boolean {
  const p = readSave(point);
  const s = readSave(save);
  if (!p || !s) return p !== null;
  return otherAdventure(point, save) ? !(s.savedAt > p.savedAt) : p.ticks > s.ticks;
}
