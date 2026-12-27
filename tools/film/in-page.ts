/**
 * The film's half in the page, put there before the page's own scripts: a clock that only the tool moves, and the flat
 * recording of a replay.
 *
 * The clock: `performance.now()`, `Date`, timers and animation frames stand still but for `step`, which plays one game
 * tick, moves them 1/30 s and draws one frame; CSS and Web Animations are paused and moved along. What loads meanwhile
 * takes as long as it takes: no tick runs until it is in (`settle`). So a picture depends on the tick alone.
 *
 * Until `hold`, and while a save loads, the time still stands but timers and frames run as in any page (a page that is
 * opening waits for them).
 *
 * The recording: the replay runner plays a whole `until` in one go, with no room for a picture between its ticks. So it
 * plays the replay once without pictures, `record` keeps what reached the game on each tick, and `play` gives it that again
 * tick by tick.
 */
import type { InputFrame } from '@opensinnoh/contracts';
import type { Button } from '@opensinnoh/core';
import type { Box } from './frames.ts';

/** What reached the game: a tick's input and for how many ticks, or a call of the bridge between two ticks. */
export type Recorded = ['tick', InputFrame, number] | ['call', string, unknown[]];

export interface FilmPage {
  record(): void;
  recorded(): Recorded[];
  hold(): void;
  /** Plays the recording up to and including tick `tick`, without drawing. */
  play(recording: Recorded[] | null, tick: number): Promise<void>;
  /** Plays `ticks` more, each drawn once everything it shows has loaded. */
  film(ticks: number): Promise<void>;
  /** Draws where the game is now. */
  settle(): Promise<void>;
  snapshot(): string;
  /** Where the on-screen buttons are, and the strip under the game on a phone held upright. */
  controls(): Box[];
}

declare global {
  interface Window {
    openSinnohFilm?: FilmPage;
  }
}

export function installFilm(): void {
  const TICK_MS = 1000 / 30;
  /** What loads must be in within this much real time. */
  const LOAD_LIMIT_MS = 60_000;
  const START = Date.UTC(2009, 2, 22, 12);
  const real = {
    frame: window.requestAnimationFrame.bind(window),
    now: performance.now.bind(performance),
    setTimeout: window.setTimeout.bind(window) as (f: () => void, ms?: number) => number,
    animate: Element.prototype.animate,
  };
  const macrotask = () => new Promise<void>((r) => real.setTimeout(r));
  const realFrame = () => new Promise<void>((r) => real.frame(() => r()));

  let now = 0;
  let held = false;
  /** Counts the times the clock was let go: a timer armed in one does not run on in the next. */
  let freed = 0;
  let ids = 0;

  performance.now = () => now;
  const RealDate = Date;
  window.Date = new Proxy(RealDate, {
    construct: (target, args: unknown[], self) => Reflect.construct(target, args.length ? args : [START + now], self) as object,
    apply: () => new RealDate(START + now).toString(),
    get: (target, key) => (key === 'now' ? () => START + now : (Reflect.get(target, key) as unknown)),
  });
  // Chance in the pictures (particle seeds): the same each time.
  let seed = 1;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };

  const timers = new Map<number, { due: number; every: number | null; run: () => void }>();
  const fire = (id: number) => {
    const t = timers.get(id);
    if (!t) return;
    if (t.every === null) timers.delete(id);
    else t.due = now + t.every;
    t.run();
  };
  /** The page's own timing, while the clock is not held. */
  const arm = (id: number) => {
    const t = timers.get(id)!;
    const during = freed;
    real.setTimeout(() => {
      if (held || during !== freed || !timers.has(id)) return;
      fire(id);
      if (timers.has(id)) arm(id);
    }, t.every ?? t.due - now);
  };
  const addTimer = (every: boolean) => (run: TimerHandler, ms = 0, ...args: unknown[]) => {
    if (typeof run !== 'function') throw new Error('a timer with a string');
    const id = ++ids;
    timers.set(id, { due: now + Math.max(0, ms), every: every ? Math.max(1, ms) : null, run: () => void (run as (...a: unknown[]) => void)(...args) });
    if (!held) arm(id);
    return id;
  };
  window.setTimeout = addTimer(false) as typeof window.setTimeout;
  window.setInterval = addTimer(true) as typeof window.setInterval;
  window.clearTimeout = window.clearInterval = (id) => void timers.delete(id as number);
  window.requestIdleCallback = (run) => window.setTimeout(() => run({ didTimeout: false, timeRemaining: () => 10 }), 1);
  window.cancelIdleCallback = (id) => void timers.delete(id);
  const runTimers = () => {
    // A timer set by one of these waits for the next step.
    const due = [...timers].filter(([, t]) => t.due <= now).sort(([a, s], [b, t]) => s.due - t.due || a - b);
    for (const [id] of due) fire(id);
  };

  let frames = new Map<number, FrameRequestCallback>();
  window.requestAnimationFrame = (f) => (frames.set(++ids, f), ids);
  window.cancelAnimationFrame = (id) => void frames.delete(id);
  const runFrames = () => {
    const these = frames;
    frames = new Map();
    for (const f of these.values()) f(now);
  };
  const pump = () => {
    real.frame(pump);
    if (!held) runFrames();
  };
  pump();

  /** The animations the clock moves. */
  const ours = new WeakSet<Animation>();
  Element.prototype.animate = function (...args) {
    const a = real.animate.apply(this, args);
    if (held) {
      a.pause();
      ours.add(a);
    }
    return a;
  };
  // The app starts some sprites from the page's first moment (`startTime = 0`), all in step: here that is the film's clock.
  const startTime = Object.getOwnPropertyDescriptor(Animation.prototype, 'startTime')!;
  Object.defineProperty(Animation.prototype, 'startTime', {
    ...startTime,
    set(this: Animation, at: number) {
      if (held) this.currentTime = now - at;
      else startTime.set!.call(this, at);
    },
  });
  const running = () => document.getAnimations().filter((a) => a.playState !== 'finished');
  /** Takes over the animations that started since: at their first moment. */
  const adopt = () => {
    for (const a of running())
      if (!ours.has(a)) {
        a.pause();
        a.currentTime = 0;
        ours.add(a);
      }
  };
  const moveAnimations = (ms: number) => {
    for (const a of running()) {
      if (!ours.has(a)) continue;
      const at = Number(a.currentTime ?? 0) + ms * a.playbackRate;
      if (at >= Number(a.effect?.getComputedTiming().endTime ?? 0)) a.finish();
      else a.currentTime = at;
    }
  };

  /** Files being fetched, read from IndexedDB or decoded. */
  let loads = 0;
  const counted = <T>(p: Promise<T>): Promise<T> => {
    loads++;
    const done = () => void loads--;
    p.then(done, done);
    return p;
  };
  const realFetch = window.fetch.bind(window);
  window.fetch = (...args) => counted(realFetch(...args));
  for (const read of ['arrayBuffer', 'blob', 'json', 'text'] as const) {
    const own = Response.prototype[read] as () => Promise<never>;
    Response.prototype[read] = function (this: Response) {
      return counted(own.call(this));
    };
  }
  const bitmap = window.createImageBitmap.bind(window) as (...args: unknown[]) => Promise<ImageBitmap>;
  window.createImageBitmap = ((...args: unknown[]) => counted(bitmap(...args))) as typeof window.createImageBitmap;
  const decode = HTMLImageElement.prototype.decode;
  HTMLImageElement.prototype.decode = function () {
    return counted(decode.call(this));
  };
  const get = IDBObjectStore.prototype.get;
  IDBObjectStore.prototype.get = function (key) {
    const request = get.call(this, key);
    void counted(new Promise<void>((r) => ['success', 'error'].forEach((e) => request.addEventListener(e, () => r()))));
    return request;
  };

  const loading = (): string | null => {
    const app = window.openSinnohApp!;
    if (loads) return `${loads} files`;
    // A battle that is set up but not begun asks for its art on its first tick, so waiting for that art here would be forever.
    const due = app.game.battleSetup() !== null && !app.game.battle?.view();
    if (!due && app.sceneLoading()) return 'the scene';
    const hold = app.hold();
    if (hold.holding) return hold.reason;
    if (document.fonts.status === 'loading') return 'fonts';
    return [...document.images].some((i) => !i.complete) ? 'an image' : null;
  };
  /** Waits in real time, drawing at the same moment, until nothing loads; then for the browser to have it on the screen. */
  const settle = async () => {
    const since = real.now();
    let waited = false;
    for (let quiet = 0; quiet < 2; ) {
      await macrotask();
      adopt();
      const what = loading();
      if (!what) {
        quiet++;
        continue;
      }
      quiet = 0;
      waited = true;
      if (real.now() - since > LOAD_LIMIT_MS) throw new Error(`still loading after ${LOAD_LIMIT_MS / 1000} s: ${what}`);
      await realFrame();
      runFrames();
    }
    if (waited) {
      runFrames();
      adopt();
    }
    await realFrame();
    await realFrame();
  };

  let recording: Recorded[] = [];
  /** Where `play` is: the entry, and the ticks of it that were played. */
  let at = 0;
  let within = 0;
  let down: readonly Button[] = [];
  /** Gives the bridge what the game's input frame was made of. */
  const give = (input: InputFrame) => {
    const game = window.openSinnohGame!;
    for (const b of down) if (!input.held.includes(b) || input.pressed.includes(b)) game.release(b);
    for (const b of input.held) if (!down.includes(b) || input.pressed.includes(b)) game.press(b);
    down = input.held;
    if (input.touch) game.touch(input.touch.x, input.touch.y);
    else game.untouch();
    if (input.tap !== undefined) game.tap(input.tap);
  };
  /** The calls before the next tick. A load may wait for frames and timers, so they run meanwhile. */
  const calls = async () => {
    for (let entry = recording[at]; entry?.[0] === 'call'; entry = recording[at]) {
      at++;
      const [, name, args] = entry;
      const result = (window.openSinnohGame as unknown as Record<string, (...a: unknown[]) => unknown>)[name]!(...args);
      if (name === 'reset') down = [];
      if (!(result instanceof Promise)) continue;
      held = false;
      freed++;
      for (const id of timers.keys()) arm(id);
      await result;
      held = true;
    }
  };
  const nextInput = (): InputFrame => {
    const entry = recording[at];
    if (entry?.[0] !== 'tick') throw new Error('the recording ended before the film');
    if (++within === entry[2]) {
      at++;
      within = 0;
    }
    return entry[1];
  };
  const step = (input: InputFrame, draw: boolean) => {
    if (draw) moveAnimations(TICK_MS);
    give(input);
    window.openSinnohGame!.advance(1);
    now += TICK_MS;
    runTimers();
    if (!draw) return;
    runFrames();
    adopt();
  };
  let ticks = 0;

  window.openSinnohFilm = {
    record() {
      const bridge = window.openSinnohGame as unknown as Record<string, (...args: unknown[]) => unknown>;
      const game = window.openSinnohApp!.game;
      const keep = (name: string, of: Record<string, (...args: unknown[]) => unknown>) => {
        const own = of[name]!.bind(of);
        of[name] = (...args) => {
          recording.push(['call', name, structuredClone(args)]);
          return own(...args);
        };
      };
      for (const name of ['reset', 'load', 'setClock', 'useFieldMove', 'setWildBattles', 'setEvolutions', 'openMysteryGift']) keep(name, bridge);
      // The waits answer battles on the game itself.
      keep('battleChoose', game as unknown as typeof bridge);
      const own = game.step.bind(game);
      let last = '';
      game.step = (input) => {
        const key = JSON.stringify(input);
        const entry = recording.at(-1);
        if (entry?.[0] === 'tick' && key === last && !input.pressed.length && input.tap === undefined) entry[2]++;
        else recording.push(['tick', structuredClone(input), 1]);
        last = key;
        return own(input);
      };
    },
    recorded: () => recording,
    hold() {
      held = true;
      // What was still under way from opening the page ends now, however long the opening took.
      now += 60_000;
      runTimers();
    },
    async play(entries, tick) {
      if (entries) recording = entries;
      await calls();
      while (ticks < tick) {
        step(nextInput(), false);
        await calls();
        // Now and then a real pause, so the browser stays alive over a long replay.
        if (++ticks % 1000 === 0) await macrotask();
      }
    },
    async film(n) {
      for (; n > 0; n--) {
        step(nextInput(), true);
        await calls();
        ticks++;
        await settle();
      }
    },
    async settle() {
      runFrames();
      adopt();
      await settle();
    },
    snapshot: () => JSON.stringify(window.openSinnohApp!.game.snapshot()),
    controls() {
      const buttons = [...document.querySelectorAll('.hud-button, .controls button')].map((el) => el.getBoundingClientRect());
      const under = document.getElementById('main-canvas')!.getBoundingClientRect().bottom;
      return [...buttons.filter((b) => b.width > 0), new DOMRect(0, under, innerWidth, Math.max(0, innerHeight - under))].map(({ x, y, width, height }) => ({ x, y, width, height }));
    },
  };
}
