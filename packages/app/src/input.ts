/**
 * One input path: every source (keyboard, gamepad, on-screen buttons, panel touch, the replay
 * bridge) writes into an `InputState`, and the loop samples one `InputFrame` per 30 Hz tick.
 *
 * Keyboard and gamepad bindings are the player's (`controls`, controls.ts; Options › Controls). The defaults:
 *   Keyboard (physical keys, `KeyboardEvent.code`, so it works on any layout): D-pad Arrow keys and W A S D;
 *   A Z, J, Space; B X, K; X C; Y V; L Q, Page Up; R E, Page Down; Start Enter; Select Backspace, Right Shift.
 *   Gamepad (W3C "standard" mapping), as each pad prints its face: bottom face button = A, right = B, left = X,
 *   top = Y, and on Nintendo pads right = A, bottom = B, top = X, left = Y; shoulders = L/R; Back/View = Select;
 *   Start/Menu = Start; D-pad and the left stick = D-pad; left trigger = the Pokétch. Options › Controls can force
 *   the face. A pad with another mapping runs on a guess until the player binds it (controls.ts).
 *   The stick is one direction at a time: past the dead zone (measured round, so diagonals are not further), its
 *   stronger axis. The game walks in four directions and a menu moves one way.
 *
 * Fast-forward (not a DS button; game-view.ts and speed.ts): the bound key or the right trigger held, backtick toggles.
 * One gamepad is active: the one pressed last.
 */
import { BUTTONS, type Button } from '@opensinnoh/core';
import type { InputFrame } from '@opensinnoh/contracts';
import { Controls, defaultBindings, padHolds, padTableOf, type Bindings, type PadLike } from './controls.ts';

export { KEY_MAP, FAST_FORWARD_HOLD, FAST_FORWARD_TOGGLE, type PadLike } from './controls.ts';

/** This device's bindings (no storage in tests without a browser). */
export const controls = new Controls(typeof localStorage === 'undefined' ? null : localStorage, (m) => console.warn(m));

export type StickDir = 'up' | 'down' | 'left' | 'right';
const DIRS: readonly StickDir[] = ['up', 'down', 'left', 'right'];
/** The other axis takes over 10 degrees past the diagonal: tan 55°. */
const TURN = 1.43;

/** The direction of a stick (`deadZone` in percent). `held`, the one it has, stays about the diagonals and just under the dead zone, so a hand's tremble is no new press. */
export function stickDirection(x: number, y: number, deadZone: number, held: StickDir | null = null): StickDir | null {
  if (Math.hypot(x, y) * 100 < (held ? deadZone - Math.min(10, deadZone / 2) : deadZone)) return null;
  const [ax, ay] = [Math.abs(x), Math.abs(y)];
  const across = held === 'left' || held === 'right' ? ax * TURN >= ay : ax > ay * (held ? TURN : 1);
  return across ? (x < 0 ? 'left' : 'right') : y < 0 ? 'up' : 'down';
}

/** Held DS buttons for one gamepad under the given bindings (default: the factory ones); `stick`: the direction its stick had. */
export function gamepadButtons(pad: PadLike, bindings: Bindings = defaultBindings(), stick: StickDir | null = null): Button[] {
  const t = padTableOf(bindings, pad);
  const out = new Set<Button>();
  for (const b of BUTTONS) if (padHolds(pad, t[b], bindings.deadZone)) out.add(b);
  if (pad.mapping === 'standard') {
    const dir = stickDirection(pad.axes[0] ?? 0, pad.axes[1] ?? 0, bindings.deadZone, stick);
    if (dir) out.add(dir);
  }
  return BUTTONS.filter((b) => out.has(b));
}

/** Whether a pad is being used: a button down, or a standard pad's stick past the dead zone. */
function padActive(pad: PadLike, bindings: Bindings): boolean {
  if (pad.buttons.some((b) => b.pressed)) return true;
  if (pad.mapping !== 'standard') return false;
  const dz = bindings.deadZone / 100;
  return pad.axes.slice(0, 2).some((v) => Math.abs(v) >= dz);
}

/** The one active gamepad: the one pressed last. It stays active until another pad is pressed. */
export class ActivePad {
  private index: number | null = null;

  /** The pad to read this poll (null: none has been used, or it is gone). */
  pick(pads: readonly (PadLike | null)[], bindings: Bindings): PadLike | null {
    const current = this.index !== null ? pads[this.index] : null;
    if (!current) this.index = null;
    if (current && padActive(current, bindings)) return current;
    const used = pads.findIndex((p, i) => p && i !== this.index && padActive(p, bindings));
    if (used >= 0) this.index = used;
    return this.index !== null ? (pads[this.index] ?? null) : null;
  }

  /** The pad with this index was unplugged. */
  gone(index: number): void {
    if (this.index === index) this.index = null;
  }
}

/** `screen: 'main'`: a touch on the script's boxes over the field, in the main screen's px (`InputFrame.touch`). */
type Point = { x: number; y: number; screen?: 'main' };

/**
 * Accumulates input between ticks. A button that went down and up again between two samples
 * still counts as held and pressed for one frame (so short taps are never lost); a touch likewise.
 */
export class InputState {
  private readonly sources = new Map<string, Set<Button>>();
  private readonly touches = new Map<string, Point>();
  private downSinceSample = new Set<Button>();
  private touchSinceSample: Point | null = null;
  /** Taps waiting for a frame: one per frame, in order (typed text then Enter must not lose a keystroke). */
  private taps: string[] = [];
  private previous = new Set<Button>();

  /** Start a new deterministic input session, discarding queued taps and press edges too. */
  reset(): void {
    this.sources.clear();
    this.touches.clear();
    this.downSinceSample.clear();
    this.touchSinceSample = null;
    this.taps = [];
    this.previous.clear();
  }

  set(source: string, button: Button, down: boolean): void {
    let held = this.sources.get(source);
    if (!held) this.sources.set(source, (held = new Set()));
    if (down && !held.has(button)) this.downSinceSample.add(button);
    if (down) held.add(button);
    else held.delete(button);
  }

  /** Replaces everything a polled source holds (gamepads). */
  setAll(source: string, buttons: readonly Button[]): void {
    const before = this.sources.get(source) ?? new Set<Button>();
    for (const b of buttons) if (!before.has(b)) this.downSinceSample.add(b);
    this.sources.set(source, new Set(buttons));
  }

  /** Everything held is let go (the page hides, and may never hear of the release). */
  release(): void {
    this.sources.clear();
    this.touches.clear();
  }

  clear(source: string): void {
    this.sources.delete(source);
    this.touches.delete(source);
  }

  holds(button: Button): boolean {
    return [...this.sources.values()].some((s) => s.has(button));
  }

  /** Whether a direction is held. */
  steering(): boolean {
    return DIRS.some((d) => this.holds(d));
  }

  setTouch(source: string, point: Point | null): void {
    if (point) {
      this.touches.set(source, point);
      this.touchSinceSample ??= point;
    } else this.touches.delete(source);
  }

  /**
   * A tap on the open menu app (DOM click/tap or the bridge): taps are delivered one per frame, in order.
   * Typed text (`type:<text>`, the naming screen) arriving within one tick is joined into one tap, as are
   * pen samples (`pen:<x>,<y>`, the card's signature: `pen:<x>,<y>;<x>,<y>…`; `rub:`, its badges).
   */
  tap(id: string): void {
    const last = this.taps.at(-1);
    if (id.startsWith('type:') && last?.startsWith('type:')) this.taps[this.taps.length - 1] = last + id.slice(5);
    else if ((id.startsWith('pen:') && last?.startsWith('pen:')) || (id.startsWith('rub:') && last?.startsWith('rub:'))) this.taps[this.taps.length - 1] = `${last};${id.slice(4)}`;
    // The Poffin pot's stylus: only the latest point of a tick counts (the DS reads the touch once a frame).
    else if (id.startsWith('spoon:') && last?.startsWith('spoon:')) this.taps[this.taps.length - 1] = id;
    // The dress-up's stylus likewise (contest-visual.ts).
    else if (id.startsWith('dress:') && last?.startsWith('dress:')) this.taps[this.taps.length - 1] = id;
    // The PC's rectangle likewise (box-drag.ts).
    else if (id.startsWith('select:') && last?.startsWith('select:')) this.taps[this.taps.length - 1] = id;
    else this.taps.push(id);
  }

  frame(): InputFrame {
    const held = new Set<Button>(this.downSinceSample);
    for (const s of this.sources.values()) for (const b of s) held.add(b);
    const pressed = BUTTONS.filter((b) => held.has(b) && (!this.previous.has(b) || this.downSinceSample.has(b)));
    const touch = this.touches.values().next().value ?? this.touchSinceSample;
    const tap = this.taps.shift() ?? null;
    this.previous = held;
    this.downSinceSample = new Set();
    this.touchSinceSample = null;
    return { held: BUTTONS.filter((b) => held.has(b)), pressed, touch: touch ? { ...touch } : null, ...(tap !== null ? { tap } : {}) };
  }
}

/**
 * What Space and Enter do on a button of an open menu: the game's own press while the app keeps the focus under its cursor
 * (Enter, the game's Start, is A there), the browser's once the player has moved the focus (Tab, a click).
 */
const MENU_BUTTON = '[data-screen] :is(button:not([data-button]), [role="button"], [role="slider"])';
const APP_FOCUS = '.is-cursor, [data-placed]';

/**
 * The controls on the game screen that the player's Tab has reached (the corner buttons, the battle's): Space and Enter press
 * them there and Tab goes on, as on any page. A click or a direction gives the keys back to the game.
 */
const tabbed = new Set<EventTarget>();

/** Whether this key moves the page's focus, not the game's: Shift+Tab, and Tab from a control it has reached. */
export const movesFocus = (e: KeyboardEvent): boolean => e.code === 'Tab' && (e.shiftKey || tabbed.has(e.target!));

/**
 * Keyboard → InputState. Returns a detach function. Keys with modifiers (shortcuts) are left alone. `enterIsA`: Start
 * would do nothing now (input-wiring.ts), so Enter is A. It stays that until it is let go: held on, it opens no menu.
 */
export function attachKeyboard(target: Window, input: InputState, enterIsA: () => boolean = () => false): () => void {
  let tabbing = false;
  const focusin = (e: FocusEvent) => {
    if (tabbing && e.target instanceof HTMLElement && !e.target.closest('[data-screen]')) tabbed.add(e.target);
  };
  const pointerdown = () => tabbed.clear();
  /** The keys down that the game took, and the button each pressed: a release goes to the game whatever has the focus or a modifier by then. */
  const taken = new Map<string, Button>();
  const keydown = (e: KeyboardEvent) => {
    tabbing = e.code === 'Tab';
    let button = controls.keyMap()[e.code];
    if (!button || e.metaKey || e.ctrlKey || e.altKey) return;
    const form = e.target instanceof HTMLElement ? e.target.closest('input, textarea, select, dialog') : null;
    if (form && !(form.matches('input[type="range"]') && !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'PageUp', 'PageDown'].includes(e.code))) return;
    // The system's repeat of a key held down is no press: not after the focus came back, nor on what a menu has just focused.
    if (e.repeat) return e.preventDefault();
    const on = (e.code === 'Space' || e.code === 'Enter') && e.target instanceof HTMLElement ? e.target.closest(MENU_BUTTON) : null;
    if (on) {
      if (!on.matches(APP_FOCUS)) return;
      if (button === 'start') button = 'a';
    } else if (e.code === 'Enter' && button === 'start' && enterIsA()) button = 'a';
    if (tabbed.has(e.target!)) {
      if (e.code === 'Space' || e.code === 'Enter') return;
      if (DIRS.includes(button as StickDir)) {
        (e.target as HTMLElement).blur();
        tabbed.clear();
      }
    }
    e.preventDefault();
    controls.device = 'keys';
    taken.set(e.code, button);
    input.set('keyboard', button, true);
  };
  const keyup = (e: KeyboardEvent) => {
    // macOS sends no release of a key let go while Cmd is down.
    if (e.key === 'Meta') return blur();
    const button = taken.get(e.code);
    if (!button) return;
    taken.delete(e.code);
    e.preventDefault();
    input.set('keyboard', button, false);
  };
  const blur = () => {
    taken.clear();
    input.clear('keyboard');
  };
  target.addEventListener('keydown', keydown);
  target.addEventListener('keyup', keyup);
  target.addEventListener('blur', blur);
  target.addEventListener('focusin', focusin);
  target.addEventListener('pointerdown', pointerdown);
  return () => {
    target.removeEventListener('keydown', keydown);
    target.removeEventListener('keyup', keyup);
    target.removeEventListener('blur', blur);
    target.removeEventListener('focusin', focusin);
    target.removeEventListener('pointerdown', pointerdown);
  };
}

const activePad = new ActivePad();

function connectedPads(): readonly (PadLike | null)[] {
  return typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
}

/** The gamepad in use (the one pressed last), or null. */
export function currentPad(): PadLike | null {
  const pads = connectedPads();
  const pad = activePad.pick(pads, controls.bindings);
  controls.pad = pad ?? pads.find((p) => p) ?? null;
  return pad;
}

/** Whether the active gamepad holds its fast-forward button. */
export function gamepadFastForward(): boolean {
  const pad = currentPad();
  if (!pad) return false;
  return padHolds(pad, padTableOf(controls.bindings, pad).fast, controls.bindings.deadZone);
}

/** An unplugged gamepad is dropped at once (its held buttons let go); `gone(last)`: no other is connected. */
export function attachGamepadEvents(target: Window, input: InputState, gone: (last: boolean) => void): void {
  target.addEventListener('gamepaddisconnected', (e) => {
    activePad.gone(e.gamepad.index);
    input.clear('gamepad');
    gone(!connectedPads().some((p, i) => p && i !== e.gamepad.index));
  });
}

/** Called on a pad button's press, with the pads just read: Chromium counts that as a user gesture, so what waits for one may try. */
let padGesture: () => void = () => {};
export function onPadGesture(run: () => void): void {
  padGesture = run;
}
let padDown = false;
let poketchHeld = false;
let poketchPress = false;

/** Whether the Pokétch's button went down since the last call. */
export function gamepadPoketch(): boolean {
  const press = poketchPress;
  poketchPress = false;
  return press;
}

/** The direction the stick in use had at the last read. */
let stickHeld: StickDir | null = null;

/** The buttons a pad holds under the player's bindings (`gamepadButtons`), its stick steadied from one read to the next. */
export function heldButtons(pad: PadLike): Button[] {
  stickHeld = stickDirection(pad.axes[0] ?? 0, pad.axes[1] ?? 0, controls.bindings.deadZone, stickHeld);
  return gamepadButtons(pad, controls.bindings, stickHeld);
}

/** Polls the active gamepad into the 'gamepad' source; call every display frame, so a press between two ticks is seen. A waiting binding or a DOM screen takes the press instead. */
export function pollGamepads(input: InputState): void {
  const pads = connectedPads();
  const down = pads.some((p) => p?.buttons.some((b) => b.pressed));
  if (down && !padDown) padGesture();
  padDown = down;
  if (controls.capturing || controls.padTaken || controls.padHeldOff(pads)) {
    controls.pollCapture(pads);
    input.setAll('gamepad', []);
    poketchHeld = false;
    return;
  }
  const pad = currentPad();
  const buttons = pad ? heldButtons(pad) : [];
  if (buttons.length) controls.device = 'pad';
  input.setAll('gamepad', buttons);
  const poketch = !!pad && padHolds(pad, padTableOf(controls.bindings, pad).poketch, controls.bindings.deadZone);
  if (poketch && !poketchHeld) poketchPress = true;
  poketchHeld = poketch;
}
