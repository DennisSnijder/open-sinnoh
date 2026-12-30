/**
 * The suspend point (OpenSinnoh, a Switch-style suspend; docs/decisions.md): phones kill hidden tabs, so when
 * the page hides or goes away the game is kept in its own save slot, next to the real save the in-game SAVE writes, and
 * about once a minute while it is played (a killed tab says nothing). The next CONTINUE loads it when it is newer than
 * the save (more play, or written later; a new game's beside an older adventure's save: the one written last), and it stays in its
 * slot until this run writes its own: a phone can kill the tab while the place loads. It is the game's state at the
 * hide when the field can be saved then (idle, no menu, no battle), else the last idle moment (`Game.moment`: between two
 * steps for a player who never stops), which is asked for every IDLE_EVERY ticks. While the game is played, a moment is
 * read, checked and written a little each tick (game save-moment.ts), so that no frame has all of it; a page that hides
 * does what is left at once.
 * Changeable in Options (DATA): `lantern-nds:suspend`, on by default. Never in replays. A player who left in a battle or a
 * scene goes on from before it, which `before` tells after the CONTINUE (kept beside the point, for that very point).
 *
 * A Battle Frontier challenge is the exception: it is kept as it goes (`Game.challengeMoment`), each point written as soon
 * as the challenge gets there, so that the player goes on in it, and closing the page takes nothing back.
 *
 * A crash keeps the place too, but a place that crashes again must not come between the player and the save. So a crash
 * never replaces a point this run already wrote (it is up to a minute old, a moment the game got past), and when the
 * game crashes a second time before it was played for a minute, the point goes out of the way: CONTINUE is the save again,
 * and the place is the earlier save (save-copy.ts). A tab that was gone while the place loaded counts as a crash.
 */
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { NewerSaveError, PackMismatchError, saveFromJson, type Game, type SaveMoment } from '@opensinnoh/game';
import { forget, readStored, store } from './device-store.ts';
import { forgetLeft, LEFT_KEY, otherAdventure, pointWins, readPoint, readSave } from './saved-game.ts';

const KEY = 'lantern-nds:suspend'; // pre-rename name, kept: players' stored data uses it
/** How often (ticks) the last idle moment is kept: about every three seconds. */
const IDLE_EVERY = 90;
/** Ticks between two points written while playing, and how long a game must run after a crash to count as sound: a minute. */
const MINUTE = 1800;
/** Set by a crash, cleared once the game has run for a MINUTE. */
const CRASHED_KEY = 'lantern-nds:suspend-crashed';
/** Set while the point loads: still there at the next start, the tab was gone before the game's first idle moment. */
const LOADING_KEY = 'lantern-nds:suspend-loading';

/** With the slot after it: the point written last is from before this, `<savedAt>|<tick>|battle` (or `scene`); none when it is where the player stopped. */
const BEFORE_KEY = 'opensinnoh:suspend-before:';
/** Ticks a scene may have run when the player leaves for its point to be worth a word: ten seconds. */
const SCENE_LONG = 300;

/** What the player was in when the page went away, which no point can hold. */
export type LeftIn = 'battle' | 'scene';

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
  /** Writes slots' JSON. */
  change(slots: Readonly<Record<string, string>>): Promise<void>;
  get(slot: string): Promise<string | undefined>;
  remove(slot: string): Promise<void>;
}

export interface SuspendDeps {
  game: () => Game;
  store: SuspendStore;
  on(): boolean;
  /** What the game is in now that no point can hold, or null. */
  busy(): LeftIn | null;
  /** This game's suspend slot (saved-game.ts `SUSPEND_SLOT`, scoped to the game: game-scope.ts). */
  slot: string;
  /** Throws when a stored point would not load (`checkSave`): it is not picked. */
  check(point: unknown): void;
  /** Takes the stored point out of its slot and keeps it as an earlier save (save-copy.ts `aside`). */
  aside(point: string): Promise<void>;
}

export function createSuspend(deps: SuspendDeps) {
  /** The last idle moment, or null. */
  let idle: SaveMoment | null = null;
  let since = IDLE_EVERY;
  /** The next one while it is read, and whether it is the minute's. */
  let reading: { moment: SaveMoment; minute: boolean } | null = null;
  /** Ticks since the game was loaded or started, and at the last point written while playing. */
  let played = 0;
  let wroteAt = 0;
  /** What this run knows to be in the slot: the point it wrote last, or the one CONTINUE took. */
  let stored: Pick<SaveMoment, 'savedAt' | 'tick'> | null = null;
  /** CONTINUE took the point, and the game has not stood idle yet. */
  let loading = false;
  /** The game crashed: its state is not to be kept any more. */
  let over = false;
  /** The place in localStorage did not fit in the slot: it stays there until this run has a point of its own in the slot. */
  let onlyLeft = false;
  /** The last point of a Frontier challenge, or null. */
  let challenge: SaveMoment | null = null;
  /** The minute's point, or a challenge's, on its way to the slot: checked and turned into text. */
  let due: SaveMoment | null = null;
  /** A point has gone out: the minute's, still on its way, is an older moment and is not written after it. */
  const outrun = (): void => {
    due = null;
    if (reading) reading.minute = false;
  };
  /** Writes a checked point. */
  const put = async (point: SaveMoment, text: string): Promise<void> => {
    outrun();
    await deps.store.change({ [deps.slot]: text });
    stored = { savedAt: point.savedAt, tick: point.tick };
    if (onlyLeft) forgetLeft(deps.slot);
    onlyLeft = false;
  };
  /** When the last idle moment was taken (`played`), and whether a battle was fought since. */
  let idleAt = 0;
  let fought = false;
  /** What the point CONTINUE took was from before, or null. */
  let from: LeftIn | null = null;
  const nameOf = (point: SaveMoment): string => `${point.savedAt}|${point.tick}|`;
  /** Notes what the player leaves in, when the point is from before it (a challenge's never is). */
  const note = (point: SaveMoment | null): SaveMoment | null => {
    const before = !point || point !== last() || point === challenge ? null : fought || deps.busy() === 'battle' ? 'battle' : deps.busy() === 'scene' && played - idleAt >= SCENE_LONG ? 'scene' : null;
    if (!before) {
      forget(BEFORE_KEY + deps.slot);
      return point;
    }
    const refused = store(BEFORE_KEY + deps.slot, nameOf(point!) + before);
    if (refused) console.error(`suspend: what the point is from before is not remembered (${refused})`);
    return point;
  };
  /** One that would not load again is not written (`SaveMoment.text` throws). */
  const write = async (point: SaveMoment): Promise<void> => put(point, point.text());
  /** One tick's share of the minute's point; the last one writes it. */
  const goOn = async (point: SaveMoment): Promise<void> => {
    due = null;
    if (over || !deps.on()) return;
    const text = point.write();
    if (text !== null) return put(point, text);
    due = point;
  };
  const doneLoading = (): void => {
    if (loading) mark(LOADING_KEY, false);
    loading = false;
  };
  const aside = async (): Promise<void> => {
    const point = await readPoint(deps.store, deps.slot);
    if (point !== undefined) await deps.aside(point);
  };
  /** The last idle moment, whole or not, or the challenge's point after it, or null. */
  const last = (): SaveMoment | null => {
    const still = reading?.moment ?? idle;
    return challenge && !(still && still.tick > challenge.tick) ? challenge : still;
  };
  /** The game now when the field can be saved, else the last idle moment, or null. */
  const moment = (): SaveMoment | null => (deps.game().canSave() ? deps.game().readMoment() : last());
  return {
    /** Once a field tick, after it: keeps the last idle moment fresh. Resolves once a due point is a step further (most ticks: null). */
    tick(): Promise<void> | null {
      played++;
      if (deps.busy() === 'battle') fought = true;
      since++;
      const now = deps.game().challengeMoment();
      if (now && now !== challenge) {
        doneLoading();
        if (played - wroteAt >= MINUTE) mark(CRASHED_KEY, false);
        wroteAt = played;
        outrun();
        due = now;
      }
      challenge = now;
      if (due) return goOn(due);
      if (!reading) {
        const minute = played - wroteAt >= MINUTE;
        const next = since < IDLE_EVERY ? null : deps.game().readMoment(minute);
        if (!next) return null;
        since = 0;
        idleAt = played;
        fought = false;
        doneLoading();
        if (minute) {
          wroteAt = played;
          mark(CRASHED_KEY, false);
        }
        reading = { moment: next, minute };
      }
      // The first is read at once: until there is one, a crash has no place to go on from.
      const whole = reading.moment.read();
      if (!whole && idle) return null;
      while (!reading.moment.read());
      idle = reading.moment;
      if (reading.minute) due = idle;
      reading = null;
      return null;
    },
    /** What the place this game went on from was left in, a moment later than it: null when it is where the player stopped. */
    before: (): LeftIn | null => from,
    /** What CONTINUE would go on from if the page went away now: `here`, before the `battle` or the `scene` (a menu too), or the last `save` alone. */
    keeps(): 'here' | LeftIn | 'save' {
      const game = deps.game();
      if (!deps.on() || (!game.canSave() && !last())) return 'save';
      if (game.canSave()) return 'here';
      // A Frontier challenge goes on where it stands, but a battle in it starts over.
      if (challenge && last() === challenge) return deps.busy() === 'battle' ? 'battle' : 'here';
      if (fought || deps.busy() === 'battle') return 'battle';
      return deps.busy() || game.app() || played - idleAt >= SCENE_LONG ? 'scene' : 'here';
    },
    /** The last idle moment as JSON, or null. */
    place(): string | null {
      const point = last();
      return point && point.text();
    },
    /** The page hides: the suspend point is written, when it is on in Options. */
    async hide(): Promise<void> {
      doneLoading();
      const point = deps.on() && !over ? note(moment()) : null;
      if (point) await write(point);
    },
    /**
     * Another tab plays from now on (one-tab.ts): the moment is written, unless the slot holds something this run did not
     * put there. A tab the phone had frozen hears of it only when it is shown again, hours of play later.
     */
    async handOver(): Promise<void> {
      const there = await readPoint(deps.store, deps.slot);
      const own = there === undefined ? stored === null : stored !== null && sameMoment(there, stored);
      const point = own && deps.on() && !over ? note(moment()) : null;
      over = true;
      if (point) await write(point);
    },
    /**
     * The page goes away while it shows (reloaded, closed, sent to another page). Safari drops an IndexedDB write that
     * starts now, so the point goes to localStorage, which has it before this returns; the next start puts it in the slot.
     */
    leave(): void {
      doneLoading();
      const point = deps.on() && !over ? note(moment()) : null;
      if (!point) return;
      const refused = store(LEFT_KEY + deps.slot, point.text());
      if (refused) throw new Error(refused);
      outrun();
      onlyLeft = false;
    },
    /**
     * At a start, before the slot is read: the point a page left goes in, unless the one there is newer (another tab's).
     * One the browser will not take (a full disk) stays in localStorage, where `pick` finds it: the game opens all the same.
     */
    async arrive(): Promise<void> {
      const left = readStored(LEFT_KEY + deps.slot);
      if (left === null) return;
      if ((await readPoint(deps.store, deps.slot)) === left) {
        try {
          await deps.store.change({ [deps.slot]: left });
        } catch (e) {
          console.warn(`suspend: the place the page left stays in localStorage (${(e as Error).message})`);
          onlyLeft = true;
          return;
        }
      }
      forgetLeft(deps.slot);
    },
    /**
     * The game is sound but the player must reload to go on (a stale build, lost graphics): the point is written whatever
     * Options say. False: there was no moment to keep.
     */
    async keep(): Promise<boolean> {
      over = true;
      const point = note(moment());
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
      const point = last();
      if (!point) return false;
      await write(point);
      return true;
    },
    /**
     * A game is loaded (`first`) or started: the old moment is gone, and the stored point is cleared, unless it is what
     * CONTINUE loads (`point`): then it stays until this run writes one. `first` is the first moment: a game that crashes
     * before the next (a mod's broken map) still has the place CONTINUE took it from.
     */
    async loaded(first: SaveEnvelope | null = null, point = false): Promise<void> {
      idle = first && deps.game().momentOf(first);
      // All of it is new to the game, and a load is the time for that: the first minute's point costs no more than the next.
      idle?.text();
      reading = due = challenge = null;
      idleAt = 0;
      fought = false;
      const noted = point && idle ? readStored(BEFORE_KEY + deps.slot) : null;
      from = noted === null ? null : ((['battle', 'scene'] as const).find((b) => noted === nameOf(idle!) + b) ?? null);
      since = IDLE_EVERY;
      played = wroteAt = 0;
      stored = point && idle ? { savedAt: idle.savedAt, tick: idle.tick } : null;
      loading = point;
      if (point) {
        mark(LOADING_KEY, true);
        return;
      }
      onlyLeft = false;
      forgetLeft(deps.slot);
      await deps.store.remove(deps.slot);
    },
    /**
     * What CONTINUE loads: the suspend point's JSON when it is newer than the save (`pointWins`), else the save's;
     * undefined when there is neither. A point the tab did not survive loading twice, a damaged one, or one of another
     * adventure that loses goes aside (the next point would write over it); one the player can still use (a mod to turn
     * on, a newer version) stays picked, and its load says so.
     */
    async pick(save: string | undefined): Promise<string | undefined> {
      const point = await readPoint(deps.store, deps.slot);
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
      if (!pointWins(point, save)) {
        if (readSave(point) === null || otherAdventure(point, save)) await deps.aside(point);
        return save;
      }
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
function sameMoment(json: string, point: Pick<SaveMoment, 'savedAt' | 'tick'>): boolean {
  const { savedAt, state } = JSON.parse(json) as SaveEnvelope;
  return savedAt === point.savedAt && state.tick === point.tick;
}
