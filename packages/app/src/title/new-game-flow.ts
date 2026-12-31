/**
 * The title's screens before a game exists: the setup (setup.ts, once per device; OpenSinnoh's own screen) and
 * NEW GAME, Rowan's intro from the ROM (packages/menus `createRowanIntro`; HeartGold's: Oak's, `createOakIntro`: it replaces
 * the boy/girl and name form), drawn as one composed DS screen (ui/rowan-intro.ts); the intro's naming keyboard is
 * the in-game one (`ui/apps.ts`). Keys and gamepad drive them through the title's input; taps and typing send tap
 * ids. Neither can be skipped (the DS's intro has no skip; A and B speed up its text).
 */
import { uiScales } from '../layout.ts';
import { newGameRecord, type AppModel, type AppView, type AssetSource, type InputFrame, type NamingView, type Registries, type StubLog } from '@opensinnoh/contracts';
import type { SoundSystem } from '@opensinnoh/game';
import { createOakIntro, createRowanIntro } from '@opensinnoh/menus';
import type { Button } from '@opensinnoh/core';
import { drawApp, type DrawContext } from '../ui/apps.ts';
import { Art, runOn } from '../ui/art.ts';
import { wireTyping } from '../ui/index.ts';
import { whileComposing } from '../ui/naming.ts';
import type { PixelFont } from '../ui/pixel-font.ts';
import { SetupFlow, SetupScreen, type SetupDeps } from './setup.ts';
import type { GameScope } from '../game-scope.ts';
import { introSeen, markIntroSeen } from './intro-skip.ts';
import type { LookRun } from './look-questions.ts';
import { controls } from '../input.ts';
import { KeyHint, TYPE_AFTER, typeHint } from '../key-hint.ts';
import '../ui/ui.css';
import '../ui/apps.css';
import '../ui/apps-m3a.css';
import '../ui/naming.css';
import { MAX_SCALE } from '../ui/rowan-intro.ts';
import { S } from '../strings/index.ts';

export interface FlowDeps {
  registries: Registries;
  assets: AssetSource;
  font: PixelFont;
  /** CSS px per font pixel on the naming sheet. */
  scale(): number;
  /** A tap for the next frame. */
  tap(id: string): void;
  /** A button press for one frame (arrows typed in the naming screen's text field). */
  pulse(button: Button): void;
  /** The message box frame option (0–19). */
  frame(): number;
}

/**
 * What the main menu shows over itself for a while (NEW GAME, Mystery Gift): its root, a 30 Hz tick, and its first
 * draw once the root is on the page (its size is the title's box, which a detached root does not have).
 */
export interface Sheet {
  readonly root: HTMLElement;
  tick(frame: InputFrame): void;
  draw(): void;
}

/** A DS screen the title runs for a while: ticks its model and draws its view. */
export class TitleFlow {
  readonly root: HTMLElement;
  /** The place of a key hint, over the screen. */
  readonly toasts = document.createElement('div');
  private drawn = '';
  private readonly art: Art;

  constructor(
    private readonly deps: FlowDeps,
    label: string,
    private readonly model: { tick(f: InputFrame): void; view(): AppView },
  ) {
    this.root = document.createElement('div');
    this.root.className = 'ui-layer tm-flow';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', label);
    this.toasts.className = 'os ui-toast';
    this.toasts.setAttribute('role', 'status');
    this.art = new Art(() => deps.assets, () => deps.registries);
  }

  /** One 30 Hz tick. */
  tick(frame: InputFrame): void {
    this.model.tick(frame);
    // Leaving (Mystery Gift's B) closes the sheet during the model's tick: it is off the page, with nothing to draw.
    if (this.root.isConnected) this.draw();
  }

  /**
   * Draws the view at the title's box. Only on the page: drawn detached, a screen was laid out for the window (on a
   * phone, taller than the box above the touch controls) and drawn again a tick later, the board jumping.
   */
  draw(): void {
    if (!this.root.isConnected) throw new Error('TitleFlow.draw: not on the page');
    const view = this.model.view();
    this.root.toggleAttribute('data-naming', view.app === 'naming');
    this.root.toggleAttribute('data-board', view.app === 'mystery-gift' || view.app === 'easy-chat');
    // The naming board fits and centres in the same padded safe area as the intro's canvas stage.
    const cs = getComputedStyle(this.root);
    // The title's box (the game area, clear of the touch controls), not the window.
    const box = { width: this.root.clientWidth, height: this.root.clientHeight };
    const width = box.width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const height = box.height - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
    const scale = this.deps.scale();
    const unit = Math.min(uiScales(width, height, devicePixelRatio || 1, box.height > box.width).unit, MAX_SCALE);
    this.root.style.setProperty('--dot', `${scale}px`);
    this.root.style.setProperty('--unit', `${unit}px`);
    this.root.dataset.mode = box.width < 700 && box.height > box.width ? 'compact' : 'wide';
    const d: DrawContext = { text: (t, palette = 'ink', className, k = scale) => this.deps.font.label(t, palette, k, className), flow: (t, lines, palette = 'ink', k = scale) => this.deps.font.flow(t, palette, k, lines), say: (t, palette = 'ink', k = scale) => this.deps.font.messages.flow(t, palette, k, true), panel: (t, palette, width, height, k = scale) => this.deps.font.panel(t, palette, k, width * k, height), measure: (t) => this.deps.font.measure(t), tap: (id) => this.deps.tap(id), art: this.art, registries: this.deps.registries, frame: this.deps.frame(), scale, unit, compact: this.root.dataset.mode === 'compact', size: box };
    if (view.app !== 'naming') {
      // The intros redraw themselves in place (their canvas changes every frame); the other screens (Mystery Gift, its
      // Easy Chat) only when their view changes, so a tap's target stays in place.
      const intro = view.app === 'rowan-intro' || view.app === 'oak-intro';
      const key = `${scale}|${unit}|${box.width}x${box.height}|${JSON.stringify(view)}`;
      if (!intro && key === this.drawn) return;
      const root = drawApp(d, view).root;
      root.classList.add('ui-screen');
      if (root.parentElement !== this.root) this.root.replaceChildren(root, this.toasts);
      this.drawn = intro ? '' : key;
      this.root.style.background = '';
      return;
    }
    const key = `${scale}|${unit}|${box.width}x${box.height}|${this.root.dataset.mode}|${JSON.stringify(view)}`;
    const board = this.root.querySelector<HTMLElement>('[data-screen="naming"]');
    if (key === this.drawn || (board && whileComposing(board, view))) return;
    this.drawn = key;
    const { root } = drawApp(d, view as NamingView);
    root.dataset.screen = 'naming';
    root.tabIndex = -1;
    root.classList.add('ui-screen');
    // The keyboard is a DS screen of its own: centred, on an opaque backdrop that runs the screen on to the viewport's
    // edges: its top row's colour above, each row's edge colour beside it (the stripes go on), its bottom row's below.
    this.root.style.background = '#000';
    // The hint stays where it is: put in again, it would come in again with every key.
    if (this.toasts.isConnected) this.toasts.previousElementSibling!.replaceWith(root);
    else this.root.replaceChildren(root, this.toasts);
    const backdrop = root.dataset.backdrop;
    if (backdrop)
      void this.art.edgeColors(backdrop).then((colors) => {
        if (root.isConnected) this.root.style.background = runOn(colors, root.offsetTop, root.offsetHeight);
      });
    const typing = root.querySelector<HTMLInputElement>('input[data-typing]');
    if (typing) wireTyping(typing, { tap: (id) => this.deps.tap(id), pulse: (b) => this.deps.pulse(b) });
  }
}

/** How long the intro's first message waits before it names the key (ticks: two seconds). */
const GO_ON_AFTER = 60;

export interface IntroDeps extends FlowDeps {
  log: StubLog;
  sound?: SoundSystem;
  /** Render calls per character at the device's text speed, or at `speed`. */
  textDelay(speed?: number): number;
  /** Rowan's questions on how the game should look (look-questions.ts), started with his intro; null: this device has answered them. */
  look(): LookRun | null;
  /** The device's auto-lowercase naming option. */
  autoLowercase(): boolean;
  /** OK with nothing entered keeps these (the running game's names). */
  defaults: { player: string; rival: string };
  /** The intro's names and gender (the menu validates and starts the game). */
  done(form: { names: { player: string; rival: string }; gender: 'male' | 'female' }): void;
  /** Ask first whether to skip the intro (OpenSinnoh: this device has finished it, and the option is on). */
  offerSkip?: boolean;
  /** The game whose intro this is (game-scope.ts): a finished intro is remembered for it. */
  scope: GameScope;
}

/**
 * NEW GAME: Rowan's intro; its sound system ticks with it (the game's loop has not started). With `offerSkip` the
 * setup's screen first asks whether to skip it (intro-skip.ts). A finished intro marks the device for the skip.
 */
export function newGameFlow(deps: IntroDeps): Sheet {
  const finish = (form: Parameters<IntroDeps['done']>[0]) => {
    const err = markIntroSeen(deps.scope);
    if (err) console.warn(`intro skip: not remembered (${err})`);
    deps.done(form);
  };
  if (!deps.offerSkip) return introFlow(deps, false, finish);
  const ask = new SetupFlow({ questions: ['introSkip'], textSpeed: () => 0, textDelay: () => 0, answer: (_q, c) => void (skip = c === 0), pickAddon: () => true });
  const screen = new SetupScreen(ask, deps.tap, S.title.newGameHeading);
  let skip = false;
  let intro: TitleFlow | null = null;
  const root = document.createElement('div');
  root.style.display = 'contents';
  root.append(screen.root);
  return {
    root,
    tick: (f) => {
      if (intro) return intro.tick(f);
      if (!ask.tick(f)) return screen.draw();
      intro = introFlow(deps, skip, finish);
      root.replaceChildren(intro.root);
      intro.draw();
    },
    draw: () => (intro ? intro.draw() : screen.draw()),
  };
}

function introFlow(deps: IntroDeps, skip: boolean, done: IntroDeps['done']): TitleFlow {
  // rowan_intro_app.c starts on Sound_SetSceneAndPlayBGM(SOUND_SCENE_2, SEQ_OPENING) then Sound_StopBGM: a
  // cutscene scene, so nothing from before plays on; the intro starts SEQ_OPENING itself when Rowan fades in. The
  // stop waits for the menu's SE_CONFIRM to end (the DS plays it out during the menu's fade). Oak's starts the same way
  // (Sound_SetSceneAndPlayBGM(2, …), StopBGM) and plays SEQ_GS_STARTING on its first frame: the quiet waits for that too.
  let quiet = false;
  const sound = deps.sound ? { sound: deps.sound } : {};
  const oak = newGameRecord(deps.registries).intro === 'oak';
  const now = new Date();
  // The short way in asks nothing: the usual answers hold, and Options has them all.
  const look = oak || skip ? null : deps.look();
  const app: AppModel = oak
    ? createOakIntro({ registries: deps.registries, log: deps.log, ...sound, textDelay: deps.textDelay(), defaults: deps.defaults, autoLowercase: deps.autoLowercase, time: { hour: now.getHours(), minute: now.getMinutes() } })
    : createRowanIntro({ registries: deps.registries, log: deps.log, ...sound, textDelay: () => deps.textDelay(look?.speed()), defaults: deps.defaults, random: Math.random, autoLowercase: deps.autoLowercase, skip, ...(look ? { look: look.look } : {}) });
  let finished = false;
  // A new player's first message says which key goes on, until it does (the DS's CONTROL INFO is not offered).
  let hinting = !introSeen(deps.scope);
  let waited = false;
  const flow = new TitleFlow(deps, S.title.newGameHeading.tab, {
    view: () => app.view(),
    tick: (f) => {
      if (finished) return;
      if (!quiet && !deps.sound?.anySePlaying()) {
        quiet = true;
        deps.sound?.stopAllSequences();
      }
      if (oak && !quiet) return;
      look?.tick();
      // Start does nothing in the intro (its naming screen's OK is), and Enter is Start: it goes on as A does.
      const enter = app.view().app !== 'naming' && f.pressed.includes('start');
      const r = app.step(enter ? { ...f, pressed: [...f.pressed, 'a'] } : f);
      if (r?.app === 'rowan-intro' || r?.app === 'oak-intro') {
        finished = true;
        look?.end();
        done({ names: r.names, gender: r.gender });
      }
      const view = app.view();
      const waits = (view.app === 'rowan-intro' || view.app === 'oak-intro') && !!view.message?.waiting;
      if (waited && !waits) hinting = false;
      waited = waits;
      const key = controls.buttonName('a');
      hint.tick(hinting && waits && key ? S.game.goOnHint(key) : null);
      nameHint.tick(typeHint(view));
    },
  });
  const hint = new KeyHint(flow.toasts, GO_ON_AFTER);
  const nameHint = new KeyHint(flow.toasts, TYPE_AFTER);
  return flow;
}

/** The setup before the first main menu; `done` once it has faded out. */
export function setupFlow(deps: Pick<FlowDeps, 'tap'> & SetupDeps & { done(): void }): { flow: { root: HTMLElement; tick(f: InputFrame): void }; setup: SetupFlow } {
  const setup = new SetupFlow(deps);
  const screen = new SetupScreen(setup, deps.tap);
  let finished = false;
  const flow = {
    root: screen.root,
    tick: (f: InputFrame) => {
      if (finished) return;
      if (setup.tick(f)) {
        finished = true;
        deps.done();
      } else screen.draw();
    },
  };
  return { flow, setup };
}
