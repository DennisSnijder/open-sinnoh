/**
 * Random keys, taps, swipes and clicks in the real page (monkey.rom.spec.ts): the title, OpenSinnoh's own screens, the
 * menus, battles, photo mode and the touch controls, with the page turned, resized, hidden and shown again on the way.
 *
 * Every press comes from the seed and from what the page shows, and is written down as it is made (`Press`), so that a run
 * that went wrong can be made again press by press (`replay`). After each the page is asked how it does (`look`): errors,
 * a crash screen, a game that no longer ticks, focus lost, two dialogs at once, a button still held. Now and then
 * the way out is taken (`home`): a screen that never lets go of the player fails there.
 */
import type { Page } from '@playwright/test';
import { Prng } from '@opensinnoh/core';
import { finger, inWebKit, quietLeaving } from './engine.ts';

export type Press =
  | { do: 'key'; code: string; ms: number }
  | { do: 'keys'; codes: string[] }
  | { do: 'click' | 'tap'; x: number; y: number; on: string; button?: 'right'; twice?: true }
  | { do: 'swipe'; from: [number, number]; to: [number, number]; ms: number }
  | { do: 'fingers'; hold: [number, number]; tap: [number, number]; ms: number }
  | { do: 'wheel'; x: number; y: number; dy: number; ctrl: boolean }
  | { do: 'size'; width: number; height: number }
  | { do: 'leave'; ms: number; held?: string }
  | { do: 'wait'; ms: number }
  | { do: 'warp'; zone: string; x: number; z: number; facing: 'up' | 'down' };

interface Target {
  x: number;
  y: number;
  w: number;
  h: number;
  on: string;
}

interface Look {
  place: 'loading' | 'title' | 'game' | 'photo' | 'rom' | 'crash';
  /** Nothing is open: the field is the player's, a battle asks for a command, or the title waits. */
  home: boolean;
  /** What a stuck page shows again and again. */
  shows: string;
  ticks: number;
  frames: number;
  targets: Target[];
  /** What is wrong right now, by kind; a redraw may pass through one, so it counts once it has stood (`STANDS`). */
  wrong: Record<string, string>;
  back: string[];
}

declare global {
  interface Window {
    monkey?: { frames: number; hidden: boolean; down: Set<string>; focus: string[] };
  }
}

/** A fault that a redraw may pass through counts after this long (ms). */
const STANDS = 1500;
/** The loop, or a frame, may take this long under load (ms). */
const FROZEN = 15_000;
/** The longest the game may be loading; after it the page is some other page. */
const GONE = 60_000;

const SIZES_DESKTOP: readonly (readonly [number, number])[] = [[1280, 720], [1920, 1080], [1024, 768], [800, 600], [640, 480], [900, 420], [500, 900]];
const SIZES_TOUCH: readonly (readonly [number, number])[] = [[390, 844], [844, 390], [390, 844], [844, 390], [320, 568], [568, 320], [820, 1180], [1180, 820]];
const KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyQ', 'KeyE', 'Enter', 'Space', 'Escape', 'Backspace', 'Tab', 'Backquote', 'KeyP', 'PageDown', 'PageUp', 'Home', 'End', 'Delete', 'Digit1', 'KeyM', 'ShiftRight'];
/** The ones a player uses all the time come more often. */
const OFTEN = 10;
const PAIRS = [['Shift', 'Tab'], ['Control', 'Equal'], ['Control', 'Minus'], ['Control', 'Digit0'], ['ArrowUp', 'KeyZ'], ['ArrowLeft', 'KeyX'], ['Enter', 'Escape'], ['KeyZ', 'KeyX']];

/** Before the page loads: its frames counted, a way to hide it, and nothing sent or opened outside the test's server. */
export async function prepare(page: Page): Promise<void> {
  const context = page.context();
  await quietLeaving(context);
  const own = (url: URL) => ['127.0.0.1', 'localhost'].includes(url.hostname) || !url.protocol.startsWith('http');
  await context.route((url) => !own(url), (route) => route.fulfill({ status: 204, body: '' }));
  context.on('page', (p) => p !== page && void p.close().catch(() => undefined));
  page.on('dialog', (d) => void d.dismiss().catch(() => undefined));
  // Listened to, the file dialog does not open: the player closes it again.
  page.on('filechooser', () => undefined);
  await page.addInitScript(() => {
    const m: NonNullable<Window['monkey']> = { frames: 0, hidden: false, down: new Set(), focus: [] };
    window.monkey = m;
    const frame = window.requestAnimationFrame.bind(window);
    // A hidden page draws no frames.
    let waiting: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (f) => (m.hidden ? waiting.push(f) - waiting.length : frame(f));
    const count = () => {
      m.frames++;
      frame(count);
    };
    frame(count);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (m.hidden ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => m.hidden });
    // What is let go while the page is hidden, the page never hears.
    for (const type of ['keyup', 'pointerup', 'mouseup', 'touchend', 'click']) addEventListener(type, (e) => m.hidden && e.stopImmediatePropagation(), true);
    addEventListener('keydown', (e) => m.down.add(e.code), true);
    addEventListener('keyup', (e) => m.down.delete(e.code), true);
    // How the focus went where it is.
    const note = (what: string, e: Event) => {
      const t = e.target instanceof HTMLElement ? e.target : null;
      m.focus = [...m.focus.slice(-7), `${Math.round(e.timeStamp)} ${what} ${t ? `${t.tagName}.${t.className}[${t.dataset.tap ?? t.dataset.button ?? ''}]` : 'window'}`];
    };
    for (const type of ['focusin', 'focusout', 'mousedown', 'touchstart']) addEventListener(type, (e) => note(type, e), true);
    addEventListener('monkey-leave', () => {
      dispatchEvent(new Event('blur'));
      m.hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    addEventListener('monkey-back', () => {
      m.hidden = false;
      m.down.clear();
      document.dispatchEvent(new Event('visibilitychange'));
      dispatchEvent(new Event('focus'));
      for (const f of waiting) frame(f);
      waiting = [];
    });
  });
}

/** How the page does, asked in one go. */
function look(): Look {
  const seen = (e: Element) => {
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) return false;
    return (e as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const name = (e: Element) => {
    const h = e as HTMLElement;
    const id = h.dataset.tap ?? h.dataset.entry ?? h.dataset.section ?? h.dataset.button ?? h.getAttribute('aria-label') ?? h.textContent?.trim().slice(0, 30) ?? '';
    return `${e.tagName.toLowerCase()}${h.id ? `#${h.id}` : h.classList[0] ? `.${h.classList[0]}` : ''}[${id}]`;
  };
  const app = window.openSinnohApp;
  const title = window.openSinnohTitle;
  const crash = document.querySelector('.crash');
  const photo = document.querySelector('.photo');
  const rom = document.getElementById('rom');
  const place = crash ? 'crash' : rom && !rom.hidden ? 'rom' : photo ? 'photo' : title ? 'title' : app && !document.getElementById('game')!.hidden ? 'game' : 'loading';
  const game = app?.game;
  const view = game?.app() ?? null;
  const wrong: Record<string, string> = {};

  if (crash) wrong.crash = crash.textContent!.slice(0, 600);

  const dialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"], dialog[open]')].filter((e) => seen(e) && !e.closest('[inert], [aria-hidden="true"]'));
  // One in another is one screen and its question.
  const apart = dialogs.filter((e) => !dialogs.some((o) => o !== e && (o.contains(e))));
  if (apart.length > 1) wrong.dialogs = apart.map((e) => `${name(e)} ${e.dataset.screen ?? ''} ${e.className}`).join(' | ');
  const at = document.activeElement;
  const top = dialogs.at(-1);
  // A screen that says it is modal keeps the focus; the title's scenes (Rowan's words) have nothing to put it on.
  if (place !== 'loading' && top?.matches('[aria-modal="true"], dialog') && !apart.some((e) => e.contains(at))) wrong.focus = `on ${!at || at === document.body ? 'nothing' : name(at)}, not in ${name(top)} ${top.dataset.screen ?? ''} ${top.className}: ${window.monkey!.focus.join(', ')}`;
  if (at && at !== document.body && at.closest('[inert]')) wrong.inert = `focus on ${name(at)}, which is inert`;

  const scrolled = [document.documentElement, document.body, document.getElementById('game'), document.getElementById('ui')].filter((e) => e && (e.scrollTop || e.scrollLeft)).map((e) => `${e!.tagName}#${e!.id} ${e!.scrollLeft},${e!.scrollTop}`);
  if (scrolled.length && place !== 'rom') wrong.scrolled = scrolled.join(' ');
  if (place === 'game' && !window.monkey!.hidden) {
    // The touch controls take a strip of a page held upright.
    const { main, controls } = app!.layout;
    if (Math.abs(main.width - innerWidth) > 1 || (controls && innerHeight > innerWidth ? main.height > innerHeight : Math.abs(main.height - innerHeight) > 1)) wrong.layout = `the field is ${main.width}x${main.height} in a window of ${innerWidth}x${innerHeight}`;
    if (!window.monkey!.down.size && app!.lastInput?.held.length) wrong.held = `${app!.lastInput.held.join()} held by nothing`;
  }

  // What a finger or a mouse can reach: on top at its middle.
  const targets: Target[] = [];
  const all = document.querySelectorAll<HTMLElement>('button, [role="button"], [role="tab"], [role="radio"], [role="slider"], [data-tap], input, select, summary, .msg-box, .ui-scrim, #title, #main-canvas, #battle-canvas, #panel');
  for (const e of all) {
    if (targets.length > 250) break;
    if (!seen(e) || e.closest('a[href]')) continue;
    const r = e.getBoundingClientRect();
    const [l, t] = [Math.max(0, r.left), Math.max(0, r.top)];
    const [w, h] = [Math.min(innerWidth, r.right) - l, Math.min(innerHeight, r.bottom) - t];
    const [x, y] = [l + w / 2, t + h / 2];
    const hit = document.elementFromPoint(x, y);
    if (!hit || !(e.contains(hit) || hit.contains(e))) continue;
    targets.push({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), on: name(e) });
  }

  const battle = game?.battle?.view();
  const home =
    place === 'title' ? title!.phase === 'title' || (title!.phase === 'menu' && dialogs.length === 1 && dialogs[0]!.matches('.title-menu'))
    : place === 'game' ? !view && !dialogs.length && (game!.inBattle() ? battle?.prompt?.kind === 'command' : game!.canSave())
    : false;
  const text = [...document.querySelectorAll('[data-screen], [role="dialog"], .msg-box')].filter(seen).map((e) => e.textContent).join('|');
  let back = ['KeyX'];
  try {
    back = JSON.parse(localStorage.getItem('lantern-nds:controls') ?? 'null')?.keys?.b ?? back;
  } catch {
    // Not written by the player.
  }
  return {
    place,
    home,
    shows: [place, title?.phase, view?.app, game?.inBattle(), JSON.stringify(game?.scripts.view().message ?? null), text].join('~').slice(0, 1500),
    ticks: app?.ticks ?? 0,
    frames: window.monkey?.frames ?? 0,
    targets,
    wrong,
    back,
  };
}

export interface Fault {
  kind: string;
  what: string;
  /** How many presses were made before it. */
  at: number;
  last: Press[];
  place: string;
}

export class Monkey {
  readonly presses: Press[] = [];
  readonly faults: Fault[] = [];
  /** The places and screens it has been in, by how many presses. */
  readonly visited: Record<string, number> = {};
  /** What is wrong, since when. */
  private readonly since = new Map<string, number>();
  private seen: Look | null = null;
  private alive = { ticks: 0, ticksAt: Date.now(), frames: 0, framesAt: Date.now(), placeAt: Date.now() };
  private hand: Awaited<ReturnType<typeof finger>> | null = null;
  /** The home key turned round: a run takes one way out in keys, the next with a finger. */
  private outs = 0;
  over = false;

  constructor(
    readonly page: Page,
    private readonly rng: Prng,
    readonly touch: boolean,
    /** Page and console errors that are not faults. */
    private readonly known: RegExp | null = null,
  ) {
    page.on('pageerror', (e) => this.fault('page error', `${e.message}\n${(e.stack ?? '').split('\n').slice(0, 6).join('\n')}`));
    page.on('console', (m) => m.type() === 'error' && this.fault('console error', `${m.text()} (${m.location().url})`));
    page.on('crash', () => {
      this.fault('page crash', 'the page went away');
      this.over = true;
    });
  }

  private fault(kind: string, what: string): void {
    if (this.known?.test(what)) return;
    // The same again says nothing new.
    const key = (s: string) => (kind === 'focus' ? s.split(': ')[0] : s);
    if (this.faults.some((f) => f.kind === kind && key(f.what) === key(what))) return;
    this.faults.push({ kind, what, at: this.presses.length, last: this.presses.slice(-6), place: this.seen?.shows.split('~').slice(0, 4).join(' ') ?? '' });
  }

  /** Asks the page how it does; null while it loads anew. */
  private async ask(): Promise<Look | null> {
    let state: Look;
    try {
      state = await Promise.race([this.page.evaluate(look), new Promise<never>((_, no) => setTimeout(() => no(new Error('no answer')), FROZEN))]);
    } catch (e) {
      const { message } = e as Error;
      if (message === 'no answer') {
        this.fault('frozen', `the page has not answered for ${FROZEN / 1000} s`);
        this.over = true;
        return null;
      }
      // A reload under way.
      if (/context was destroyed|navigat|Cannot find context/i.test(message)) return null;
      throw e;
    }
    this.seen = state;
    const now = Date.now();
    for (const kind of this.since.keys()) if (!(kind in state.wrong)) this.since.delete(kind);
    for (const [kind, what] of Object.entries(state.wrong)) {
      if (!this.since.has(kind)) this.since.set(kind, now);
      if (kind === 'crash') this.fault(kind, what);
      else if (now - this.since.get(kind)! >= STANDS) this.fault(kind, what);
    }
    if (state.wrong.crash) this.over = true;
    if (state.frames !== this.alive.frames) Object.assign(this.alive, { frames: state.frames, framesAt: now });
    if (state.ticks !== this.alive.ticks || state.place !== 'game') Object.assign(this.alive, { ticks: state.ticks, ticksAt: now });
    if (now - this.alive.framesAt > FROZEN) this.fault('frozen', 'no frame is drawn');
    if (now - this.alive.ticksAt > FROZEN) this.fault('frozen', 'the game does not tick');
    if (state.place !== 'loading') this.alive.placeAt = now;
    else if (now - this.alive.placeAt > GONE) this.fault('gone', `no game at ${this.page.url()}`);
    if (this.faults.some((f) => f.kind === 'frozen' || f.kind === 'gone')) this.over = true;
    return state;
  }

  /** Makes one press, and writes it down first. */
  async make(p: Press): Promise<void> {
    this.presses.push(p);
    const { page } = this;
    const { keyboard, mouse } = page;
    switch (p.do) {
      case 'key':
        await keyboard.press(p.code, { delay: p.ms });
        break;
      case 'keys':
        for (const c of p.codes) await keyboard.down(c);
        for (const c of [...p.codes].reverse()) await keyboard.up(c);
        break;
      case 'click':
        await mouse.click(p.x, p.y, { button: p.button ?? 'left', clickCount: p.twice ? 2 : 1 });
        break;
      case 'tap':
        await page.touchscreen.tap(p.x, p.y);
        if (p.twice) await page.touchscreen.tap(p.x, p.y);
        break;
      case 'swipe': {
        const steps = 6;
        const at = (i: number) => ({ x: Math.round(p.from[0] + ((p.to[0] - p.from[0]) * i) / steps), y: Math.round(p.from[1] + ((p.to[1] - p.from[1]) * i) / steps) });
        const hand = this.touch ? (this.hand ??= await finger(page)) : { down: async (o: { x: number; y: number }) => (await mouse.move(o.x, o.y), mouse.down()), move: (o: { x: number; y: number }) => mouse.move(o.x, o.y), up: () => mouse.up() };
        await hand.down(at(0));
        for (let i = 1; i <= steps; i++) {
          await page.waitForTimeout(p.ms / steps);
          await hand.move(at(i));
        }
        await hand.up();
        break;
      }
      case 'fingers': {
        // There the pointer is held as the finger that stays (engine.ts, `finger`).
        if (inWebKit(page)) {
          await mouse.move(...p.hold);
          await mouse.down();
          await page.waitForTimeout(p.ms / 2);
          await page.touchscreen.tap(...p.tap);
          await page.waitForTimeout(p.ms / 2);
          await mouse.up();
          break;
        }
        const cdp = await page.context().newCDPSession(page);
        const a = { x: p.hold[0], y: p.hold[1], id: 1 };
        const b = { x: p.tap[0], y: p.tap[1], id: 2 };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
        await page.waitForTimeout(p.ms / 2);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a, b] });
        await page.waitForTimeout(p.ms / 2);
        // The second finger lifts, the first stays.
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [a] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
        break;
      }
      case 'wheel':
        await mouse.move(p.x, p.y);
        if (p.ctrl) await keyboard.down('Control');
        await mouse.wheel(0, p.dy);
        if (p.ctrl) await keyboard.up('Control');
        break;
      case 'size':
        // A full screen has no size of its own to give.
        await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined));
        await page.setViewportSize({ width: p.width, height: p.height });
        break;
      case 'leave':
        if (p.held) await keyboard.down(p.held);
        await page.evaluate(() => dispatchEvent(new Event('monkey-leave')));
        if (p.held) await keyboard.up(p.held);
        await page.waitForTimeout(p.ms);
        await page.evaluate(() => dispatchEvent(new Event('monkey-back')));
        break;
      case 'warp':
        // No press of a player's: back to where a run plays, the party well again.
        await page.evaluate(({ zone, x, z, facing }) => {
          const { game } = window.openSinnohApp!;
          for (const mon of game.state.party) Object.assign(mon, { hp: mon.stats.hp, status: 'none' });
          game.world.warp(zone as never, x, z, facing);
        }, p);
        await page.waitForFunction((zone) => window.openSinnohApp!.game.state.player.zone === zone && !window.openSinnohApp!.sceneLoading() && window.openSinnohApp!.game.canSave(), p.zone, { timeout: 60_000 });
        break;
      case 'wait':
        await page.waitForTimeout(p.ms);
    }
  }

  async press(p: Press): Promise<void> {
    try {
      await this.make(p);
    } catch (e) {
      // The press itself may load the page anew.
      if (!/context was destroyed|navigat|Cannot find context|Target closed|has been closed/i.test((e as Error).message)) throw e;
    }
  }

  private pick<T>(of: readonly T[]): T {
    return of[this.rng.below(of.length)]!;
  }

  private point(t: Target): { x: number; y: number } {
    // Mostly its middle; now and then its edge.
    if (this.rng.below(5)) return { x: t.x, y: t.y };
    return { x: Math.round(t.x + (t.w - 4) * (this.rng.below(100) / 100 - 0.5)), y: Math.round(t.y + (t.h - 4) * (this.rng.below(100) / 100 - 0.5)) };
  }

  private next(state: Look): Press {
    const { rng, touch } = this;
    const { width, height } = this.page.viewportSize()!;
    const anywhere = (): [number, number] => [rng.below(width), rng.below(height)];
    const roll = rng.below(100);
    const does = touch ? 'tap' : 'click';
    if (roll < 2) {
      const [w, h] = this.pick(touch ? SIZES_TOUCH : SIZES_DESKTOP);
      return { do: 'size', width: w, height: h };
    }
    if (roll < 4) return { do: 'leave', ms: 20 + rng.below(600), ...(!touch && rng.below(2) ? { held: this.pick(KEYS.slice(0, 7)) } : {}) };
    if (roll < 6) return { do: 'wait', ms: 200 + rng.below(1200) };
    if (roll < 9) {
      const from = state.targets.length && rng.below(2) ? this.pick(state.targets) : null;
      return { do: 'swipe', from: from ? [from.x, from.y] : anywhere(), to: anywhere(), ms: 40 + rng.below(400) };
    }
    if (roll < 11) {
      if (!touch) {
        const [x, y] = anywhere();
        return { do: 'wheel', x, y, dy: (rng.below(9) - 4) * 60, ctrl: rng.below(3) === 0 };
      }
      return { do: 'fingers', hold: anywhere(), tap: state.targets.length ? [this.pick(state.targets).x, this.pick(state.targets).y] : anywhere(), ms: 60 + rng.below(300) };
    }
    if (roll < 13) {
      const [x, y] = anywhere();
      return { do: does, x, y, on: 'anywhere', ...(!touch && rng.below(3) === 0 ? { button: 'right' as const } : {}) };
    }
    // A finger's player seldom has a keyboard.
    if (!state.targets.length || roll < (touch ? 18 : 62)) {
      if (rng.below(12) === 0) return { do: 'keys', codes: [...this.pick(PAIRS)] };
      return { do: 'key', code: rng.below(4) ? KEYS[rng.below(OFTEN + 3)]! : this.pick(KEYS), ms: rng.below(4) ? 20 + rng.below(40) : rng.below(500) };
    }
    // The canvases are always there: the buttons first.
    const buttons = state.targets.filter((t) => !t.on.startsWith('canvas'));
    const t = buttons.length && rng.below(8) ? this.pick(buttons) : this.pick(state.targets);
    return { do: does, ...this.point(t), on: t.on, ...(rng.below(12) === 0 ? { twice: true as const } : {}) };
  }

  /** Presses what is called `name` on the page, once it is there. */
  async go(name: RegExp): Promise<boolean> {
    for (let i = 0; i < 20 && !this.over; i++) {
      const t = (await this.ask())?.targets.filter((o) => name.test(o.on));
      if (t?.length) {
        const { x, y, on } = this.pick(t);
        await this.press({ do: this.touch ? 'tap' : 'click', x, y, on });
        return true;
      }
      await this.page.waitForTimeout(100);
    }
    return false;
  }

  /** `n` presses, the way out after every `between`, and then to what the run is about (`aim`). */
  async play(n: number, aim: () => Promise<void> = async () => {}, between = 50): Promise<void> {
    if (await this.home()) await aim();
    const end = this.presses.length + n;
    let atRom = 0;
    for (let i = 1; !this.over && this.presses.length < end; i++) {
      const state = await this.ask();
      if (!state || state.place === 'loading') {
        await this.page.waitForTimeout(100);
        continue;
      }
      // The imported game is gone, and with it what this plays.
      if (state.place === 'rom') {
        if (++atRom > 30) return;
        await this.page.waitForTimeout(100);
        continue;
      }
      atRom = 0;
      const where = state.shows.split('~').slice(0, 4).join(' ').trim();
      this.visited[where] = (this.visited[where] ?? 0) + 1;
      await this.press(this.next(state));
      if (this.rng.below(3) === 0) await this.page.waitForTimeout(this.rng.below(160));
      if (i % between === 0 && (await this.home())) await aim();
    }
  }

  /** The way out of whatever is open, as a player finds it: B, now and then A, START or something on the screen. */
  async home(patience = 90_000): Promise<boolean> {
    const byFinger = this.touch && ++this.outs % 2 === 0;
    const from = Date.now();
    let last = '';
    const texts = new Set<string>();
    for (let i = 0; Date.now() - from < patience; i++) {
      const state = await this.ask();
      if (this.over) return false;
      if (state && state.place !== 'loading' && state.place !== 'rom') {
        if (state.home) return true;
        last = state.shows;
        // Rowan's intro goes on to the new game: words that change are an answer.
        if (state.place === 'title' && texts.add(last).size > 12) return true;
        const button = (name: string) => state.targets.find((t) => t.on.endsWith(`[${name}]`));
        const b = button('back') ?? button('b');
        if (i % 9 === 8 && state.targets.length) {
          const t = this.pick(state.targets);
          await this.press({ do: this.touch ? 'tap' : 'click', x: t.x, y: t.y, on: t.on });
        } else if (byFinger && b && i % 4) await this.press({ do: 'tap', x: b.x, y: b.y, on: b.on });
        else await this.press({ do: 'key', code: i % 7 === 6 ? 'Enter' : i % 4 === 3 ? 'KeyZ' : i % 5 === 4 ? 'Escape' : state.back[0]!, ms: 40 });
      }
      await this.page.waitForTimeout(120);
    }
    this.fault('stuck', last);
    this.over = true;
    return false;
  }
}
