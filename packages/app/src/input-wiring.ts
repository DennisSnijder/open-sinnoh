/**
 * The game screen's input sources, all into the one `InputState`: the keyboard and pads, touches on the panel, the field and
 * the battle scene, the on-screen buttons and d-pad, and the desktop's zoom and fast-forward shortcuts.
 */
import { BUTTONS, type Button } from '@opensinnoh/core';
import type { AppView } from '@opensinnoh/contracts';
import { BUTTON_MODE, type Game } from '@opensinnoh/game';
import type { Session } from './boot.ts';
import { attachGamepadEvents, attachKeyboard, controls, FAST_FORWARD_TOGGLE, movesFocus, type InputState } from './input.ts';
import { toOverlayPoint, toPanelPoint, type DsFrame } from './panel.ts';
import { dpadDirection, HAPTIC_MS, hapticsSupported, type Direction } from './phone.ts';
import type { FastForward } from './speed.ts';
import { menusShut } from './ui/index.ts';
import type { BattleSceneInfo } from './battle/index.ts';
import { WheelSteps } from './zoom.ts';

/** Ctrl/⌘ + these keys zoom the field: in (+1), out (−1) or back to Auto (0). */
const ZOOM_KEYS: Readonly<Record<string, 1 | -1 | 0>> = { Equal: 1, NumpadAdd: 1, Minus: -1, NumpadSubtract: -1, Digit0: 0, Numpad0: 0 };

/** The menu apps in which START does something of its own. */
const START_APPS: ReadonlySet<AppView['app']> = new Set(['start-menu', 'naming', 'easy-chat', 'mail', 'journal', 'capsule-editor', 'slots', 'credits', 'contest', 'trainer-card']);

/** Whether START does nothing now, so that Enter may be A: a script's messages, a battle, the text after losing it, a menu without a use for it. */
export function startIsIdle(game: Pick<Game, 'app' | 'inBattle' | 'battle' | 'blackOutScreen' | 'scripts' | 'state'>): boolean {
  const app = game.app();
  if (!app && !game.inBattle()) return menusShut(game);
  // BUTTON MODE's START=X: it is X there.
  if (game.state.options.buttonMode === BUTTON_MODE.startIsX) return false;
  if (app) return !START_APPS.has(app.app);
  // In a double battle START turns the HP numbers on and off at the choice of a command.
  const view = game.battle?.view();
  return !(view?.prompt?.kind === 'command' && view.battlers.length > 2);
}

export interface InputHost {
  input: InputState;
  root: HTMLElement;
  panel: HTMLCanvasElement;
  /** The field's canvas, and the overlay drawn over it. */
  mainCanvas: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
  battleCanvas: HTMLCanvasElement;
  dpad: HTMLElement;
  session(): Session;
  overlayFrame(): DsFrame;
  battleScene(): BattleSceneInfo;
  atTitle(): boolean;
  /** Whether the player's buttons buzz. */
  haptics(): boolean;
  /** A pad went away; `last`: no other is connected. */
  gamepadGone(last: boolean): void;
  /** One step in or out, or 0: back to Auto. */
  stepZoom(dir: 1 | -1 | 0): void;
  /** Null in replays, which play at the DS's speed. */
  fastForward: { speed: FastForward; toggle(): void } | null;
}

export interface WiredInputs {
  /** The touch on the panel, for its drawing. */
  panelTouch(): { x: number; y: number } | null;
  /** The panel is gone, and its touch with it. */
  releasePanel(): void;
  /** Nothing is held any more: keys, fingers and the fast-forward. */
  letGo(): void;
  /** When the on-screen controls were last touched (`performance.now()`). */
  touchedAt(): number;
}

export function wireInputs(host: InputHost): WiredInputs {
  const { input, root, panel, mainCanvas, overlay, battleCanvas, dpad, fastForward } = host;
  let panelTouch: { x: number; y: number } | null = null;
  let touchedAt = -Infinity;
  attachKeyboard(window, input, () => !root.hidden && !host.atTitle() && startIsIdle(host.session().game));
  attachGamepadEvents(window, input, host.gamepadGone);
  panel.addEventListener('pointerdown', (e) => {
    panel.setPointerCapture(e.pointerId);
    panelTouch = toPanelPoint(e.clientX, e.clientY, panel.getBoundingClientRect());
    input.setTouch('panel', panelTouch);
  });
  panel.addEventListener('pointermove', (e) => {
    if (!panel.hasPointerCapture(e.pointerId)) return;
    panelTouch = toPanelPoint(e.clientX, e.clientY, panel.getBoundingClientRect());
    input.setTouch('panel', panelTouch);
  });
  const panelUp = () => {
    panelTouch = null;
    input.setTouch('panel', null);
  };
  panel.addEventListener('pointerup', panelUp);
  panel.addEventListener('pointercancel', panelUp);
  // A touch anywhere: hints name the touch controls (a mouse leaves the keys' names).
  window.addEventListener('pointerdown', (e) => e.pointerType === 'touch' && (controls.device = 'touch'), true);
  // A script's menu or YES/NO is a box over the field: touches on it go to the VM in the overlay's DS frame.
  mainCanvas.addEventListener('pointerdown', (e) => {
    // The Underground's field: a touch is the touch radar on the tile under it (UndergroundMan_CheckForTouchInput).
    if (host.session().game.world.undergroundView()) {
      const r = mainCanvas.getBoundingClientRect();
      const tile = host.session().renderer.tileAt?.(e.clientX - r.left, e.clientY - r.top);
      if (tile) input.tap(`tile:${tile.x},${tile.z}`);
    }
    const { menu, yesNo } = host.session().game.scripts.view();
    if (!menu && !yesNo) return;
    mainCanvas.setPointerCapture(e.pointerId);
    const at = toOverlayPoint(e.clientX, e.clientY, mainCanvas.getBoundingClientRect(), overlay, host.overlayFrame());
    input.setTouch('overlay', at && { ...at, screen: 'main' });
  });
  const overlayUp = () => input.setTouch('overlay', null);
  mainCanvas.addEventListener('pointerup', overlayUp);
  mainCanvas.addEventListener('pointercancel', overlayUp);
  // The battle scene stands in for the DS touch screen: touching it speeds up or skips battle messages as a
  // touch does on the DS (the battle reads only whether it is touched; the point is in the scene's DS px).
  battleCanvas.addEventListener('pointerdown', (e) => {
    battleCanvas.setPointerCapture(e.pointerId);
    const { rect, scale } = host.battleScene();
    const k = (devicePixelRatio || 1) / scale;
    input.setTouch('battle', { x: Math.round((e.clientX - rect.x) * k), y: Math.round((e.clientY - rect.y) * k) });
  });
  const battleUp = () => input.setTouch('battle', null);
  battleCanvas.addEventListener('pointerup', battleUp);
  battleCanvas.addEventListener('pointercancel', battleUp);
  /** A finger on the controls brings them back for a moment even in a cut-scene. */
  const touched = () => {
    touchedAt = performance.now();
    if (host.haptics() && hapticsSupported()) navigator.vibrate(HAPTIC_MS);
  };
  for (const el of root.querySelectorAll<HTMLButtonElement>('.controls:not(#dpad) button')) {
    const button = el.dataset.button as Button;
    if (!BUTTONS.includes(button)) throw new Error(`unknown on-screen button ${button}`);
    const set = (down: boolean) => (e: PointerEvent) => {
      if (down) {
        el.setPointerCapture(e.pointerId);
        touched();
      }
      el.classList.toggle('active', down);
      input.set(`screen-${button}`, button, down);
    };
    el.addEventListener('pointerdown', set(true));
    el.addEventListener('pointerup', set(false));
    el.addEventListener('pointercancel', set(false));
  }
  // The d-pad follows each finger on it: a thumb slides from one direction to the next without lifting, off the pad too.
  const dpadFingers = new Map<number, Direction | null>();
  const dpadHold = (id: number, dir: Direction | null) => {
    if (dir && dir !== dpadFingers.get(id)) touched();
    dpadFingers.set(id, dir);
    input.setAll(`dpad-${id}`, dir ? [dir] : []);
    drawDpad();
  };
  const drawDpad = () => {
    const held = [...dpadFingers.values()];
    for (const el of dpad.querySelectorAll<HTMLButtonElement>('button')) el.classList.toggle('active', held.includes(el.dataset.button as Direction));
  };
  const dpadAt = (e: PointerEvent, held: Direction | null) => {
    const r = dpad.getBoundingClientRect();
    return dpadDirection(e.clientX - r.x - r.width / 2, e.clientY - r.y - r.height / 2, r.width / 3, held);
  };
  dpad.addEventListener('pointerdown', (e) => {
    dpad.setPointerCapture(e.pointerId);
    // A press on a key is that key; one between them (a corner), the nearer.
    const key = (e.target as HTMLElement).closest('button')?.dataset.button as Direction | undefined;
    dpadHold(e.pointerId, key ?? dpadAt(e, null));
  });
  dpad.addEventListener('pointermove', (e) => {
    const held = dpadFingers.get(e.pointerId);
    if (held === undefined) return;
    const dir = dpadAt(e, held);
    if (dir !== held) dpadHold(e.pointerId, dir);
  });
  const dpadUp = (e: PointerEvent) => {
    dpadFingers.delete(e.pointerId);
    input.clear(`dpad-${e.pointerId}`);
    drawDpad();
  };
  dpad.addEventListener('pointerup', dpadUp);
  dpad.addEventListener('pointercancel', dpadUp);
  // Field zoom shortcuts (desktop): Ctrl/⌘ + wheel or trackpad pinch over the field, Ctrl/⌘ + +/−/0
  // (0 = Auto). The browser's page zoom is prevented only for these; a plain wheel is left alone.
  const wheelSteps = new WheelSteps();
  root.addEventListener(
    'wheel',
    (e) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target instanceof HTMLElement && e.target.closest('.ui-screen'))) return;
      e.preventDefault();
      const dir = wheelSteps.add(e.deltaY, e.deltaMode);
      if (dir) host.stepZoom(dir);
    },
    { passive: false },
  );
  addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || root.hidden || host.atTitle()) return;
    // Over an open menu they are the browser's: its text grows with the page.
    if (host.session().game.app()) return;
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, dialog')) return;
    const dir = ZOOM_KEYS[e.code];
    if (dir === undefined) return;
    e.preventDefault();
    host.stepZoom(dir);
  });
  // Fast-forward (desktop): Tab held, backtick toggles. Not while typing; Tab not where it moves the focus (a menu app, `movesFocus`).
  if (fastForward) {
    addEventListener('keydown', (e) => {
      if (root.hidden || host.atTitle() || e.ctrlKey || e.metaKey || e.altKey) return;
      const fastKey = controls.isFastKey(e.code);
      if (fastKey && (movesFocus(e) || host.session().game.app())) return;
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, dialog')) return;
      if (fastKey) {
        e.preventDefault();
        fastForward.speed.hold('keyboard', true);
      } else if (e.code === FAST_FORWARD_TOGGLE && !e.shiftKey && !e.repeat) {
        e.preventDefault();
        fastForward.toggle();
      }
    });
    addEventListener('keyup', (e) => controls.isFastKey(e.code) && fastForward.speed.hold('keyboard', false));
    addEventListener('blur', () => fastForward.speed.hold('keyboard', false));
  }
  // A hidden page may never hear that a finger or key was lifted: nothing stays held behind it.
  const letGo = () => {
    input.release();
    panelTouch = null;
    dpadFingers.clear();
    drawDpad();
    for (const el of root.querySelectorAll('.controls button.active')) el.classList.remove('active');
    fastForward?.speed.hold('keyboard', false);
  };
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && letGo());
  // No long-press menu (iOS callout, Android/desktop context menu) anywhere on the game screen.
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  return { panelTouch: () => panelTouch, releasePanel: panelUp, letGo, touchedAt: () => touchedAt };
}
