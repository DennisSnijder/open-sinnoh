/**
 * In-game UI: draws the open menu app's `AppView` (the models live in packages/menus and run in
 * the game, so replays drive them headless), the HUD buttons and the Pokétch card. See docs/ui/design.md.
 * The game view calls `input` once per tick before stepping the game (the Pokétch and Pokédex wheel sample frames),
 * `layout` on resize and `frame` once per rendered frame that follows a tick.
 */
import type { Button, Id } from '@opensinnoh/core';
import { baseNs, cheatsNow, type AppView, type AssetSource, type StartMenuView, type InputFrame, type LoadedFont } from '@opensinnoh/contracts';
import type { Game } from '@opensinnoh/game';
import { smallerStartMenu, startMenuScale, watchCorner, type Layout, type Rect } from '../layout.ts';
import { controls } from '../input.ts';
import { KeyHint, messageHint, nameTyped, TYPE_AFTER, typeHint } from '../key-hint.ts';
import { drawApp, type DrawContext } from './apps.ts';
import { dexInput } from './dex.ts';
import { Art, runOn } from './art.ts';
import { el } from './core.ts';
import { focusKey, focusTarget, isolatePrompt, menuKey, promptIn, restoreMenuFocus, scrollToCursor, stepFocus, uncover } from './focus.ts';
import { widenRowHits } from './hits.ts';
import { icon, showToast, snapPixels, PIXEL_SELECTOR, type IconName } from '@opensinnoh/ui';
import { PixelFont } from './pixel-font.ts';
import { readMenuStyle, type MenuStyle } from '../menu-style.ts';
import { partyListInput } from './modern-party.ts';
import { moveSummaryPicture } from './front-picture.ts';
import { whileComposing } from './naming.ts';
import { summaryDrawn } from './modern-summary.ts';
import { cryDrawn, moveCry } from './dex-cry.ts';
import { dexDrawn } from './modern-dex.ts';
import { isRegistered, moveRegistered, registeredDrawn } from './dex-registered.ts';
import { OptionsScreen } from './options-screen.ts';
import { PoketchCard } from './poketch.ts';
import { Screens } from './screen-change.ts';
import { SignaturePen } from './signature-pen.ts';
import { disposeTrade } from './trade.ts';
import { turned, turnInput } from './turn.ts';
import type { AppSettings } from './settings.ts';
import { UiStrings } from './strings.ts';
import { Letters, settle } from './letters.ts';
import { fillLongList, inParts, keepLongList, longListPlaced } from './long-list.ts';
import { keepSteps, stepOf, stepsDrawn } from './steps.ts';
import { Announcer, announceFrame, liveRegion, spokenName } from './announce.ts';
import './ui.css';
import './apps.css';
import './apps-m3a.css';
import './naming.css';
import { S } from '../strings/index.ts';

/** How long a control hint stays up. */
const HINT_MS = 4000;
/** The first minutes of a game, when a keyboard player may not know the keys yet (`keyHints`). */
const FIRST_MINUTES = 10;
/** How long a new player stands before the arrow keys are named, and plays on before the menu's key is (ticks). */
const WALK_AFTER = 90;
const MENU_AFTER = 600;
/** How long nothing goes on in the Underground before the radar's button is named: past the way down's last 30 ticks and the gap between two messages. */
const RADAR_AFTER = 45;

export interface UiDeps {
  /** The #game element; the UI adds its own layer. */
  root: HTMLElement;
  game(): Game;
  font(): LoadedFont;
  assets(): AssetSource;
  /** A button press for one tick (the HUD's menu button is X; Escape is B). */
  pulse(button: Button): void;
  /** A tap on the open app (InputFrame.tap). */
  tap(id: string): void;
  /** Where the battle's scene shows the caught Pokémon alone (the picture's rect in CSS px of the page). */
  caughtAt(): Rect;
  /** The field's tile under a page point (the renderer's `tileAt`), or null. */
  fieldTile?(clientX: number, clientY: number): { x: number; z: number } | null;
  /** The device's message box frame option (0–19). */
  frame(): number;
  /** The option Auto-run is on: B walks instead of running. */
  autoRun(): boolean;
  /** The app's own settings (volume, zoom, fast-forward speed, error reports, the data actions), shown in OPTIONS. */
  settings(): AppSettings;
  /** Fast-forward on and off (the HUD button on touch screens) and the speed it asks for (1 is off); null in replay mode. */
  fastForward: { toggle(): void; speed(): number } | null;
  /** Page fullscreen (the HUD button), where the browser has it and the app is not installed; null otherwise. */
  fullscreen: { toggle(): void; active(): boolean } | null;
  /** Photo mode (the HUD's camera). */
  photo(): void;
  /** Replay/test mode: the Pokétch clock is frozen so screenshots are stable. */
  replay: boolean;
}

export interface InGameUi {
  /**
   * One tick of input: the frame the game steps with. While the Pokétch card is shown its touches join the
   * frame (as panel touches), L/R become its side button and touch mode (Y) takes the d-pad and A.
   */
  input(frame: InputFrame): InputFrame;
  layout(layout: Layout): void;
  /** How far the corner buttons reach from their edge, CSS px. */
  hudWidth(): number;
  /** Per rendered frame that follows a tick or a layout: the open app's view, HUD state and the Pokétch redraw. */
  frame(): void;
  /** Opens the start menu (X for one tick) when the field takes it. */
  openStartMenu(): void;
  /** Opens Options at its Cheats page, through the start menu as a player would, so a recording has it. */
  openCheats(): void;
  togglePoketch(): boolean;
  /** A line over the game for 8 s: an error (the default) or, `info`, a calm result (a mod turned on, a save loaded). */
  notice(message: string, tone?: 'error' | 'info'): void;
  /** Shows a brief neutral note (the zoom after a shortcut), for `ms`; a newer one replaces it. */
  toast(message: string, ms?: number): void;
  /**
   * `fractionalFits`: views drawn at a fractional scale because no whole-device-pixel scale fitted (each logged
   * once per app). It stays 0 in every supported viewport; the fit spec checks it.
   */
  readonly state: { readonly menu: string | null; readonly poketch: boolean; readonly fractionalFits: number };
}

/** Whether a key is Escape as B: not a text field's own (an IME cancels its composition with it), nor a dialog's. */
export function escapeIsB(e: KeyboardEvent): boolean {
  if (e.code !== 'Escape' || e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.isComposing) return false;
  return !(e.target instanceof HTMLElement && e.target.closest('textarea, select, input:not([type="range"]), dialog'));
}

/** Whether B answers something now: a menu, a battle, a script's message or choices. */
function escapes(game: Game): boolean {
  if (game.app() || game.inBattle()) return true;
  const { message, yesNo, menu } = game.scripts.view();
  return !!(message || yesNo || menu);
}

/** A script or one of its boxes owns the screen: menus are unavailable (not just mid-step). */
export function scriptBusy(game: Pick<Game, 'scripts'>): boolean {
  const v = game.scripts.view();
  return game.scripts.running() || v.panel.kind !== 'idle' || !!v.message || !!v.yesNo || !!v.menu;
}

/** Whether the menu and the Pokétch are out of reach: a script's, a battle's (one met in the grass runs no script) or the text after losing one. */
export const menusShut = (game: Pick<Game, 'scripts' | 'inBattle' | 'blackOutScreen'>): boolean => scriptBusy(game) || game.inBattle() || !!game.blackOutScreen();

/** How long the start menu may take to open after its button: a step under way ends first. */
const MENU_OPENS = 30;

/** The margin around a sheet on wide screens (CSS px). */
const SHEET_MARGIN = 16;

/** Keys that steer the on-screen keyboard while the naming screen's text field has focus. */
const TYPING_KEYS: Readonly<Record<string, Button>> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

const WALK = Object.values(TYPING_KEYS);

/**
 * The naming screen takes physical typing: its hidden text field holds focus on devices
 * with a fine pointer (on phones, where a soft keyboard would pop up, the screen itself does), characters become `type:<text>` taps,
 * Backspace deletes and Enter is OK; arrows still move the on-screen cursor. An input method's keys and text are its own
 * until it is done (naming.ts `composes`).
 */
export function wireTyping(input: HTMLInputElement, deps: Pick<UiDeps, 'tap' | 'pulse'>): void {
  input.addEventListener('beforeinput', (e) => {
    if (e.isComposing || e.inputType.includes('Composition')) return;
    e.preventDefault();
    if (e.inputType.startsWith('insert') && e.data) {
      nameTyped();
      deps.tap(`type:${e.data}`);
    }
  });
  input.addEventListener('keydown', (e) => {
    // 229: a key the input method took, also the one that ends its text (Safari).
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.keyCode === 229) return;
    const dir = TYPING_KEYS[e.key];
    if (e.key === 'Backspace') deps.tap('erase');
    else if (e.key === 'Enter') deps.tap('ok');
    else if (dir) deps.pulse(dir);
    else return;
    e.preventDefault();
  });
  const at = matchMedia('(pointer: fine)').matches ? input : input.closest<HTMLElement>('[data-screen]')!;
  at.focus({ preventScroll: true });
}

export function mountUi(deps: UiDeps): InGameUi {
  const layer = el('div', 'ui-layer');
  let scale = 2;
  let unit = 3;
  let size = { width: 0, height: 0 };
  let followCursor = false;
  let focusedSetting: string | null = null;
  let returnFocus: HTMLElement | null = null;
  const menuFocus = new Map<string, string | null>();
  const background = [...deps.root.children].filter((e): e is HTMLElement => e instanceof HTMLElement && !e.matches('.controls'));
  /** The part of the view menu screens use (Layout.room): the view less the landscape controls' columns and the portrait HUD row. */
  let roomInsets = { top: 0, right: 0, bottom: 0, left: 0 };

  /** The MENUS setting; replays keep the original drawing, unless a dev or test build asks for the modern one (`pnpm film --menus modern`). */
  let replayMenus: MenuStyle = 'original';
  if (import.meta.env.DEV) (window as { openSinnohMenus?: (style: MenuStyle) => void }).openSinnohMenus = (style) => (replayMenus = style);
  const modern = () => (deps.replay ? replayMenus : readMenuStyle()) === 'modern';
  const stringsCache = new WeakMap<Game, UiStrings>();
  const fontCache = new WeakMap<LoadedFont, PixelFont>();
  const strings = () => {
    const game = deps.game();
    let s = stringsCache.get(game);
    if (!s) stringsCache.set(game, (s = new UiStrings(game.registries, baseNs(game.registries))));
    return s;
  };
  const font = () => {
    const f = deps.font();
    let p = fontCache.get(f);
    if (!p) fontCache.set(f, (p = new PixelFont(f)));
    return p;
  };
  let pictureMissed = false;
  let pruneUi = false;
  // One notice a visit: storage that is gone fails every picture.
  const art = new Art(deps.assets, () => deps.game().registries, () => {
    if (!pictureMissed) api.notice(S.game.pictureFailed);
    pictureMissed = true;
  });
  const options = new OptionsScreen({ where: 'game', settings: deps.settings, tap: deps.tap, buttonMode: () => deps.game().state.options.buttonMode });
  const poketch = new PoketchCard({ game: deps.game, strings, font, art, close: () => poketch.show(false) });
  const pen = new SignaturePen(deps.tap);
  /** Screen readers: the canvas-drawn message pages and cursor rows, as text (announce.ts). */
  const letters = new Letters((s) => font().messages.measure(s));
  const live = liveRegion();
  /** The battle's healthboxes as text beside its canvas, to read again. */
  const health = el('div', 'sr-only');
  health.setAttribute('role', 'group');
  health.setAttribute('aria-label', S.aria.battleStatus);
  health.hidden = true;
  let healthShown = '';
  const announcer = new Announcer(live.say, (lines) => {
    if (healthShown === (healthShown = lines.join('\n'))) return;
    health.hidden = !lines.length;
    health.replaceChildren(...lines.map((l) => el('p', '', l)));
  });

  const hudButton = (name: IconName, label: string, onClick: () => void) => {
    const b = el('button', `hud-button hud-${name}`, icon(name, 32));
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.addEventListener('click', onClick);
    return b;
  };
  const watchButton = hudButton('watch', S.aria.hud.watch, () => api.togglePoketch());
  const menuButton = hudButton('menu', S.aria.hud.menu, () => api.openStartMenu());
  // Fast-forward on touch screens (keyboards and pads hold Tab or the trigger): a toggle, usable mid-event.
  const fastButton = hudButton('fast', S.aria.hud.fast, () => deps.fastForward!.toggle());
  fastButton.hidden = true;
  // The speed stands on the button; without one (a keyboard or gamepad) the same face is a mark, not a control.
  const fastMark = el('div', 'hud-button hud-fast is-mark', icon('fast', 32));
  fastMark.setAttribute('aria-hidden', 'true');
  for (const e of [fastButton, fastMark]) e.append(el('span', 'hud-speed'));
  const fullscreenButton = hudButton('fullscreen', S.aria.hud.fullscreen, () => deps.fullscreen!.toggle());
  fullscreenButton.hidden = !deps.fullscreen;
  fullscreenButton.setAttribute('aria-pressed', 'false');
  document.addEventListener('fullscreenchange', () => fullscreenButton.setAttribute('aria-pressed', String(!!deps.fullscreen?.active())));
  const photoButton = hudButton('camera', S.aria.hud.photo, () => deps.photo());
  // Cheats that look like a fault once forgotten (walls that let you through, grass without Pokémon): a mark, and the way to their page.
  const cheatButton = hudButton('cheat', S.cheats.hud, () => api.openCheats());
  cheatButton.classList.add('on');
  const notices = el('div', 'ui-notices');
  const hud = el('div', 'ui-hud', cheatButton, photoButton, fastMark, fastButton, fullscreenButton, watchButton, menuButton);
  const toast = el('div', 'os ui-toast');
  toast.setAttribute('role', 'status');
  let hudCount = 0;
  /** What the open screen is drawn in, and how one gives way to the next (screen-change.ts). */
  const screens = new Screens((host) => {
    // A tap anywhere on a screen whose message still prints finishes it.
    host.addEventListener('click', (e) => {
      if (!letters.printing) return;
      e.preventDefault();
      e.stopPropagation();
      deps.tap('next');
    }, true);
    host.addEventListener('focusin', e => {
      const row = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>('.options-row[data-setting]') : null;
      focusedSetting = row && !row.classList.contains('is-cursor') ? row.dataset.tap! : null;
    });
    host.addEventListener('keydown', e => {
      const screen = host.querySelector<HTMLElement>('[data-screen]');
      if (screen) menuKey(e, screen);
      const row = e.target instanceof HTMLElement && !e.target.matches('input, select, textarea') ? e.target.closest<HTMLElement>('.options-row[data-setting]') : null;
      // Consume an explicit browser focus change once. Later rapid game presses must not reselect
      // an old DOM row while the next animation frame is still waiting to draw the new cursor.
      if (!e.defaultPrevented && row && focusedSetting === row.dataset.tap && controls.keyMap()[e.code] && e.code !== 'Space' && e.code !== 'Enter') {
        deps.tap(focusedSetting);
        focusedSetting = null;
      }
    });
  });
  layer.append(health, hud, poketch.el, ...screens.nodes, notices, toast, live.el);
  deps.root.append(layer);
  // A mouse's press beside the open screen (the field, the on-screen controls) leaves the focus in it.
  deps.root.addEventListener('mousedown', (e) => {
    if (drawnView && !(e.target as Element).closest('[data-screen]')) e.preventDefault();
  });

  // The Pokétch's key toggles it; Escape is B wherever B can answer (web habit), also from a focused range or button: a
  // menu, a battle, a script's message or choices. On the bare field it stays the browser's.
  // Text fields keep P.
  addEventListener('keydown', (e) => {
    if (escapeIsB(e) && escapes(deps.game())) {
      e.preventDefault();
      deps.pulse('b');
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.isComposing) return;
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, dialog')) return;
    if (controls.bindings.keys.poketch.includes(e.code)) {
      e.preventDefault();
      api.togglePoketch();
    }
  });

  /** The drawn view (JSON) and its kind; the DOM is rebuilt only when the view changes. */
  let drawn: string | null = '';
  let drawnApp: string | null = null;
  let drawnView: AppView | null = null;
  /** The screen on the page and what beside its view it was drawn for (`setting`), for its steps in place (steps.ts); null when it takes none. */
  let page: HTMLElement | null = null;
  let drawnSetting = '';
  const setting = () => `${scale}|${unit}|${deps.frame()}|${turned()}`;
  /**
   * The dot and DS unit the open app is drawn at: the layout's, or smaller when its sheet does not fit the
   * view (a sheet never scrolls or clips; it drops to the next whole-device-pixel scale, and as a last
   * resort to a fractional fit). Each view starts again from the layout's scales, so a page that fits is never
   * drawn small because another page of the app did not (a patched view, the Pokédex list, keeps its scale).
   */
  let fitted: { app: string; dot: number; unit: number } | null = null;
  /** Fractional last-resort fits so far, and the apps already logged (once each). */
  let fractionalFits = 0;
  const fractionalLogged = new Set<string>();
  /**
   * The space a sheet may take: the room (the view less the controls and the HUD row), less a margin on wide
   * screens. A DS screen (a `.board` or a `.ds-screen` of boards, at the unit layout.ts already fits to the
   * room) may take the whole room, and steps its unit down (not the dot) when a composition of boards is too big.
   */
  const roomSize = () => ({ width: size.width - roomInsets.left - roomInsets.right, height: size.height - roomInsets.top - roomInsets.bottom });
  const room = (root: HTMLElement) => {
    const r = roomSize();
    return layer.dataset.mode === 'compact' || root.matches('.ds-screen, .board') ? r : { width: r.width - 2 * SHEET_MARGIN, height: r.height - 2 * SHEET_MARGIN };
  };

  /** The save window's height in start-menu rows. */
  const SAVE_ROWS = 6;
  /** The start menu's margins above and below (ui.css `.ui-window`): under the HUD's row, beside it with the side controls, or on a phone in the room, which starts under it. */
  const menuMargins = () => (layer.dataset.controls === 'side' ? 16 : layer.dataset.mode === 'compact' ? 12 : 72);
  /** The start menu's scale with the objective above it (a phone's), and whether that stays, for what it was last fitted to. */
  let objectiveFit: { for: string; menu: { dot: number; row: number }; stays: boolean } | null = null;

  const withoutObjective = (view: AppView): AppView => {
    const v = { ...(view as StartMenuView) };
    delete v.objective;
    return v;
  };

  /** Phones (portrait, or landscape with the side controls) show a DS screen full screen. */
  const phone = () => layer.dataset.mode === 'compact' || layer.dataset.controls === 'side';
  /** What the screen on the page was drawn with: drawn with the same, it keeps its long list (long-list.ts). */
  let drawnWith = '';
  let drawnFor: Game | null = null;
  /** What the last draw put on the page beside what stayed (a long list; Options, all of it), or null when the whole screen is new. */
  let newParts: readonly HTMLElement[] | null = null;
  const build = (view: AppView, dot: number, u: number, resized: boolean) => {
    const ctx: DrawContext = { text: (s, palette = 'ink', className, k = dot) => font().label(s, palette, k, className), flow: (s, lines, palette = 'ink', k = dot) => font().flow(s, palette, k, lines), say: (s, palette = 'ink', k = dot) => font().messages.flow(s, palette, k, true), panel: (s, palette, width, height, k = dot) => font().panel(s, palette, k, width * k, height), measure: (s) => font().measure(s), paint: (g, s, palette, x, y) => font().draw(g, s, palette, x, y), tap: deps.tap, ...(deps.fieldTile ? { fieldTile: deps.fieldTile } : {}), art, registries: deps.game().registries, frame: deps.frame(), scale: dot, unit: u, modern: modern(), compact: layer.dataset.mode === 'compact', options, size: roomSize(), gender: deps.game().state.gender, sound: () => ({ tick: deps.game().state.tick, cryTicks: deps.game().sound.cryTicks() }) };
    const { kind, root } = drawApp(ctx, view);
    // A view that patches itself in place (the Pokédex list keeps its rows and scroll position).
    if (root.isConnected) {
      // The view may have turned under a DS screen (a sheet's fit draws it anew instead).
      if (kind !== 'sheet') root.closest<HTMLElement>('.ui-frame')?.style.setProperty('--unit', `${u}px`);
      if (view.app !== 'options') return null;
      // Options has moved its cursor in place: the scroll and the focus follow as in a new drawing.
      newParts = [];
      return { kind, root };
    }
    root.dataset.screen = view.app;
    root.classList.add('ui-screen');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.tabIndex = -1;
    if (!root.hasAttribute('aria-label')) root.setAttribute('aria-label', root.querySelector('h2')?.textContent ?? ('title' in view ? view.title : view.app));
    const shown = screens.host.querySelector<HTMLElement>('[data-screen]');
    const how = JSON.stringify([view.app, kind, dot, u, ctx.size, ctx.modern, ctx.compact, layer.dataset.controls, ctx.frame, devicePixelRatio]);
    // Looked for while the rows are not there yet: none of them is a prompt.
    const prompt = promptIn(root);
    uncover();
    newParts = shown && how === drawnWith && drawnFor === deps.game() ? keepLongList(shown, root) : null;
    drawnWith = how;
    drawnFor = deps.game();
    if (shown && newParts) {
      isolatePrompt(shown, prompt);
      keepSteps(shown, root);
      return { kind, root: shown };
    }
    fillLongList(root);
    isolatePrompt(root, prompt);
    const frame = el('div', `ui-frame ui-${kind}`, root);
    frame.style.setProperty('--dot', `${dot}px`);
    frame.style.setProperty('--unit', `${u}px`);
    // The mart's menu is over the field; its buy screen, like the scenes, is a DS screen of its own.
    const overField = kind === 'mart' && !(phone() && root.matches('.mart-screen'));
    // Phones (portrait, or landscape with the side controls) show a DS screen full screen: an opaque backdrop in
    // the colours of the screen's edges, no field around it.
    const opaque = kind !== 'scene' && !overField && phone() && root.matches('.board, .ds-screen');
    const full = kind !== 'window' && kind !== 'wheel' && !overField;
    // Over the field its list and the counter are two windows: one goes as the other comes.
    const screen = overField && root.matches('.mart-screen') ? `${view.app} list` : view.app;
    if (!screens.is(screen, full)) {
      // A new catch's Pokédex entry has a move of its own, from the battle and back (dex-registered.ts).
      const cut = isRegistered(view) || isRegistered(drawnView) || (resized && screen === screens.app);
      screens.change(screen, full, { ready: edges(root), dark: dark(), cut });
    }
    if (kind === 'scene' || overField) screens.host.replaceChildren(frame);
    else {
      const scrim = el('div', 'ui-scrim');
      scrim.addEventListener('click', () => deps.tap('back'));
      screens.host.replaceChildren(scrim, frame);
      if (opaque) {
        scrim.classList.add('opaque');
        paintBackdrop(scrim, root);
      }
    }
    return { kind, root };
  };

  /** The colours of a screen's edges, once its picture has loaded; null for a screen without one. `data-backdrop-bottom`: a screen whose bottom is another picture (a stacked pair's touch screen). */
  const edges = ({ dataset: { backdrop, backdropBottom } }: HTMLElement) => (backdrop ? Promise.all([art.edgeColors(backdrop), art.edgeColors(backdropBottom ?? backdrop)]) : null);

  /** The view is black already: a script has faded the field, and no screen lies over that. */
  const dark = () => {
    const fade = deps.game().world.fadeState();
    return !drawnView && fade?.color === 'black' && fade.alpha >= 1;
  };

  /**
   * A phone's opaque backdrop in the colours of the screen's edges: above the art's boundary its top row's colour,
   * below it its bottom row's. The boundary is the top of the element marked `data-backdrop-split` (the naming keys,
   * a stacked pair's touch screen), else the screen's centre. A screen with room beside it (a phone held sideways) runs
   * each row's edge colour on instead (`runOn`). Repainted when a screen patched in place changes its
   * picture (the Ball Capsule editor's phases) or the view its size.
   */
  const paintBackdrop = (scrim: HTMLElement, root: HTMLElement) => {
    const backdrop = root.dataset.backdrop;
    const spec = backdrop ? `${backdrop}|${root.dataset.backdropBottom ?? backdrop}|${screens.host.offsetWidth}x${screens.host.offsetHeight}` : '';
    if (scrim.dataset.painted === spec) return;
    scrim.dataset.painted = spec;
    if (!backdrop) return;
    void edges(root)!.then(([upper, { bottom }]) => {
      if (scrim.dataset.painted !== spec) return;
      const host = screens.host;
      const y = (node: HTMLElement) => {
        let at = 0;
        for (let n: HTMLElement | null = node; n && n !== host; n = n.offsetParent as HTMLElement | null) at += n.offsetTop;
        return at;
      };
      if (!root.dataset.backdropBottom && root.offsetWidth < host.offsetWidth && host.offsetWidth > host.offsetHeight) {
        scrim.style.background = runOn(upper, y(root), root.offsetHeight, Number(root.style.getPropertyValue('--board-h')));
        return;
      }
      const mark = root.querySelector<HTMLElement>('[data-backdrop-split]');
      const split = `${mark ? y(mark) : y(root) + root.offsetHeight / 2}px`;
      scrim.style.background = `linear-gradient(${upper.top} 0 ${split}, ${bottom} ${split} 100%)`;
    });
  };

  /** Brings the screen on the page to `view` by what its cursor's step changes; false when it must be drawn anew. */
  const step = (view: AppView): boolean => {
    if (!page || !drawnView || drawn === null || drawnFor !== deps.game() || drawnSetting !== setting()) return false;
    const changes = stepOf(page, drawnView, view);
    if (!changes) return false;
    if (!changes.length) return true;
    for (const c of changes) c.reveal?.();
    // The focus next, while the page is laid out: the browser has it so before it moves the focus.
    const stop = changes.find((c) => c.stop)?.stop;
    if (stop) stepFocus(page, stop, followCursor);
    for (const c of changes) c.apply();
    followCursor = false;
    drawnView = view;
    // No view's key: the page shows none that was drawn whole.
    drawn = 'stepped';
    return true;
  };

  const draw = (view: AppView | null) => {
    if (view && step(view)) return;
    const key = view ? `${scale}|${unit}|${deps.frame()}|${view.app === 'options' ? options.key(view) : turned()}|${JSON.stringify(view.app === 'summary' ? { ...(modern() ? summaryDrawn(view) : view), mon: { ...view.mon, entrance: null } } : view.app === 'pokedex' ? registeredDrawn(cryDrawn(modern() ? dexDrawn(view) : view)) : view)}` : '';
    // The summary's picture and the Pokédex's cry machine move in place: rebuilt for it, the page's buttons would be replaced under a finger.
    if (view?.app === 'pokedex') moveCry(view);
    if (view?.app === 'naming' && drawnApp === 'naming' && page && whileComposing(page, view)) return;
    if (key === drawn) return view?.app === 'summary' ? moveSummaryPicture(view) : undefined;
    const entering = view !== null && view.app !== drawnApp;
    const resized = drawn === null;
    const oldRoot = screens.host.querySelector<HTMLElement>('[data-screen]');
    const oldFocus = oldRoot?.contains(document.activeElement) ? focusKey(document.activeElement) : null;
    const oldCursor = focusKey(oldRoot ? focusTarget(oldRoot) : null);
    if (drawnApp) menuFocus.set(drawnApp, oldFocus);
    if (view && !drawnApp) {
      // Opened from the field's keys (nothing focused): closing leaves focus nowhere, so Space/Enter stay the game's.
      returnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
      for (const e of [...background, health, hud, poketch.el]) e.inert = true;
    }
    drawn = key;
    page = null;
    drawnApp = view?.app ?? null;
    // The start menu's objective (drawn beside the menu, not focusable) is read out as the menu opens with a new one.
    if (entering && view.app === 'start-menu' && view.objective) announcer.line('objective', `${view.objective.title}: ${view.objective.text}`);
    if (!view) {
      if (!screens.is(null, false)) screens.change(null, false, { cut: isRegistered(drawnView) });
      drawnView = null;
      fitted = null;
      for (const e of [...background, health, hud, poketch.el]) e.inert = false;
      returnFocus?.focus({ preventScroll: true });
      return;
    }
    // The field's windows with choices are a finger's size on a phone in landscape, where the sheets' dot is small.
    const rows = view.app === 'start-menu' ? view.entries.length : view.app === 'save' ? SAVE_ROWS : 0;
    const free = roomSize().height - menuMargins();
    let menu = rows ? startMenuScale(scale, rows, free, devicePixelRatio || 1) : null;
    const objective = menu && view.app === 'start-menu' && view.objective && layer.dataset.mode === 'compact' ? view.objective : null;
    const fitFor = JSON.stringify([objective, rows, size.width, free, menu, devicePixelRatio]);
    let shown: AppView = view;
    if (objective && objectiveFit?.for === fitFor) {
      menu = objectiveFit.menu;
      if (!objectiveFit.stays) shown = withoutObjective(view);
    }
    fitted = { app: view.app, dot: menu?.dot ?? scale, unit };
    // A list that says what it shows (`data-keeps`) stands where it stood while it shows the same: an action window over it has the cursor.
    const { dataset: { keeps } = {}, scrollTop = 0 } = screens.host.querySelector<HTMLElement>('[data-screen] [data-keeps]') ?? {};
    if (entering) screens.comesBack(view.app);
    let built = build(shown, fitted.dot, fitted.unit, resized);
    if (menu) built?.root.style.setProperty('--start-row', `${menu.row}px`);
    if (objective && objectiveFit?.for !== fitFor) {
      // Above the rows on a phone: both a step smaller until they fit, else the rows alone (it has been read out).
      const whole = menu!;
      const over = () => built!.root.offsetHeight + 8 + built!.root.querySelector<HTMLElement>('.start-objective')!.offsetHeight > free;
      while (menu && over()) {
        menu = smallerStartMenu(menu.dot, devicePixelRatio || 1);
        if (!menu) shown = withoutObjective(view);
        fitted.dot = (menu ?? whole).dot;
        built = build(shown, fitted.dot, unit, resized)!;
        built.root.style.setProperty('--start-row', `${(menu ?? whole).row}px`);
      }
      objectiveFit = { for: fitFor, menu: menu ?? whole, stays: !!menu };
    }
    drawnView = view;
    if (!built) {
      const root = screens.host.querySelector<HTMLElement>('[data-screen]')!;
      const scrim = screens.host.querySelector<HTMLElement>('.ui-scrim.opaque');
      if (scrim) paintBackdrop(scrim, root);
      if (followCursor && oldCursor !== focusKey(focusTarget(root))) restoreMenuFocus(root, oldFocus, true);
      followCursor = false;
      return;
    }
    if (built.kind === 'sheet') {
      const dpr = devicePixelRatio || 1;
      const over = (r: HTMLElement) => {
        const space = room(r);
        return r.offsetWidth > space.width + 0.5 || r.offsetHeight > space.height + 0.5;
      };
      // Generic sheets are sized by the dot, DS screens by the unit (which fits by construction unless a
      // screen composes more than one DS screen). The next whole-device-pixel scale down, to one device
      // pixel, then once a fractional fit as the last resort.
      let fractional = false;
      while (over(built.root) && !fractional) {
        const space = room(built.root);
        const ds = built.root.matches('.ds-screen, .board');
        const v = ds ? fitted.unit : fitted.dot;
        const steps = Math.round(v * dpr);
        let next: number;
        if (steps >= 2 && Math.abs(v * dpr - steps) < 1e-6) next = (steps - 1) / dpr;
        else {
          // Not a silent fallback: counted (InGameUi.state.fractionalFits) and logged once per app.
          fractional = true;
          fractionalFits++;
          if (!fractionalLogged.has(view.app)) {
            fractionalLogged.add(view.app);
            console.warn(`ui: ${view.app} does not fit ${space.width}×${space.height} at a whole device pixel scale; drawn at a fractional fit`);
          }
          next = v * Math.min(space.width / built.root.offsetWidth, space.height / built.root.offsetHeight);
        }
        if (ds) fitted.unit = next;
        else fitted.dot = next;
        built = build(view, fitted.dot, fitted.unit, resized)!;
      }
    }
    const root = built.root;
    page = root;
    drawnSetting = setting();
    stepsDrawn(root);
    widenRowHits(root);
    // A row that stays has its pixels in place.
    if (built.kind === 'os') snapPixels(root, newParts ? inParts(root, newParts, PIXEL_SELECTOR) : undefined);
    const list = root.querySelector<HTMLElement>('[data-keeps]');
    if (list && list.dataset.keeps === keeps) list.scrollTop = scrollTop;
    scrollToCursor(root);
    longListPlaced(root);
    const typing = root.querySelector<HTMLInputElement>('input[data-typing]');
    if (typing) wireTyping(typing, deps);
    else restoreMenuFocus(root, entering ? menuFocus.get(view.app) ?? null : oldFocus, !entering && followCursor && oldCursor !== focusKey(focusTarget(root)), !entering && !followCursor);
    followCursor = false;
  };

  // The hints for what only the app's buttons do (the card's signature on Y, the Underground's radar on R, the Pokétch's
  // touch mode on Y), named in the controls the player uses: once each time the card's back shows, once a visit to the
  // Underground, once a session.
  let signHinted = false;
  let signing = false;
  let radarHinted = false;
  let radarFree = 0;
  let radarToast: Element | null = null;
  /** The hints that go with the screen they speak of. */
  let signToast: Element | null = null;
  let watchToast: Element | null = null;
  let watchHinted = false;
  const hint = (message: string) => {
    api.toast(message, HINT_MS);
    return toast.firstElementChild;
  };
  const hints = (game: Game, view: AppView | null, frame: InputFrame) => {
    const back = view?.app === 'trainer-card' && view.side === 'back';
    if (back && !view.signing && !signHinted) {
      signHinted = true;
      signToast = hint(S.game.signHint(controls.buttonName('y')));
    }
    // Signing has its own prompt there.
    if (view?.app === 'trainer-card' && view.signing && !signing) toast.replaceChildren();
    signing = view?.app === 'trainer-card' && !!view.signing;
    if (!back) {
      signHinted = false;
      signToast?.remove();
    }
    const underground = !!game.world.undergroundView();
    // Only while the player can use it: not over the way down, a message, the menu or the digging. Cut short there, it comes back.
    radarFree = underground && !view && !scriptBusy(game) && !game.world.undergroundTransition() ? radarFree + 1 : 0;
    const pinged = radarFree > 0 && frame.pressed.includes('r');
    if (radarToast?.isConnected && (!radarFree || pinged)) {
      radarToast.remove();
      radarHinted = pinged;
    } else if (radarFree >= RADAR_AFTER && !radarHinted) {
      radarHinted = true;
      radarToast = hint(S.game.radarHint(controls.buttonName('r')));
    }
    // In portrait it would lie over the radar's card: there it stands at the field's bottom (apps.css).
    toast.classList.toggle('for-radar', !!radarToast?.isConnected);
    if (!underground) radarHinted = false;
    // A finger needs no telling that its screen is touched.
    const y = controls.device === 'touch' ? null : controls.buttonName('y');
    if (poketch.shown && !watchHinted && y) {
      watchHinted = true;
      watchToast = hint(S.game.watchHint(y));
    }
    if (!poketch.shown) watchToast?.remove();
  };

  // A new player on the keyboard: the arrow keys, if the player stands still without them, then once the menu's key.
  const walkHint = new KeyHint(toast, WALK_AFTER);
  const nameHint = new KeyHint(toast, TYPE_AFTER);
  let walked = false;
  let menuOpened = false;
  let sinceWalked = 0;
  const keyHints = (game: Game, view: AppView | null, frame: InputFrame) => {
    const { hours, minutes } = game.state.playTime;
    if (view?.app === 'start-menu') menuOpened = true;
    const free = !deps.replay && !hours && minutes < FIRST_MINUTES && !view && !scriptBusy(game) && !game.inBattle();
    if (free && WALK.some((b) => frame.held.includes(b))) walked = true;
    const arrows = Object.entries(TYPING_KEYS).every(([code, b]) => controls.keyMap()[code] === b);
    nameHint.tick(deps.replay ? null : typeHint(view));
    walkHint.tick(free && !walked && arrows ? S.game.walkHint : null);
    if (!free || !walked || menuOpened || ++sinceWalked !== MENU_AFTER) return;
    const key = controls.buttonName('start');
    if (controls.device === 'keys' && key) api.toast(S.game.menuHint(key), HINT_MS * 1.5);
  };

  // The ROM's messages name the DS's buttons: once such a message has closed, that button's name here, once each.
  let said: Id | null = null;
  const told = new Set<string>();
  const messageHints = (game: Game, view: AppView | null) => {
    said = game.scripts.view().message?.id ?? said;
    if (!said || view || scriptBusy(game)) return;
    const about = messageHint(said, { device: controls.device, name: (b) => controls.buttonName(b), autoRun: deps.autoRun() });
    said = null;
    if (deps.replay || !about || told.has(about.about) || (about.about === 'menu' && menuOpened)) return;
    told.add(about.about);
    if (about.about === 'menu') menuOpened = true;
    api.toast(about.words, HINT_MS);
  };

  /** The ticks left for the start menu to open on the way to the Cheats page (`openCheats`). */
  let toCheats = 0;
  const wayToCheats = (view: AppView | null) => {
    if (!toCheats) return;
    toCheats = view ? 0 : toCheats - 1;
    const entry = view?.app === 'start-menu' ? view.entries.findIndex((e) => e.id === 'options') : -1;
    if (entry >= 0) deps.tap(`entry:${entry}`);
    else if (!toCheats) options.openAt(null);
  };

  const api: InGameUi = {
    get state() {
      return { menu: deps.game().app()?.app ?? null, poketch: poketch.shown, fractionalFits };
    },
    input(frame) {
      if (frame.held.length || frame.pressed.length) followCursor = true;
      const game = deps.game();
      if (poketch.shown && (menusShut(game) || game.app() || !game.poketch())) poketch.show(false);
      const view = game.app();
      wayToCheats(view);
      hints(game, view, frame);
      keyHints(game, view, frame);
      messageHints(game, view);
      if (view?.app === 'trainer-card') pen.input(frame, view);
      frame = turnInput(frame, view, modern(), deps.tap);
      if (view?.app === 'party' && modern()) frame = partyListInput(frame, view);
      // The Underground's touch radar has no button on the DS: R pings around the player, as a touch on the field does.
      if (!view && !poketch.shown && frame.pressed.includes('r') && game.world.undergroundView()) deps.tap(`tile:${game.state.player.x},${game.state.player.z}`);
      // OPTIONS keeps its own page and cursor (options-screen.ts): it takes the d-pad, A, L/R and its taps.
      const taken = options.input(dexInput(frame, view?.app === 'pokedex' && view.screen === 'list'), view?.app === 'options' ? view : null);
      return poketch.shown ? poketch.input(taken) : taken;
    },
    openStartMenu() {
      poketch.show(false);
      deps.pulse('x');
    },
    openCheats() {
      options.openAt('cheats');
      toCheats = MENU_OPENS;
      api.openStartMenu();
    },
    togglePoketch() {
      if (poketch.shown) {
        poketch.show(false);
        return true;
      }
      const game = deps.game();
      if (game.app() || !game.poketch() || menusShut(game)) return false;
      poketch.show(true);
      return true;
    },
    notice(message, tone = 'error') {
      const n = el('p', tone === 'info' ? 'ui-notice is-info' : 'ui-notice', message);
      // An error interrupts; a result is read in turn.
      n.setAttribute('role', tone === 'info' ? 'status' : 'alert');
      notices.append(n);
      setTimeout(() => n.remove(), 8000);
    },
    toast(message, ms = 1200) {
      showToast(toast, message, { check: false, hold: ms });
    },
    hudWidth: () => hudCount * 52,
    layout(l) {
      layer.style.left = `${l.main.x}px`;
      layer.style.top = `${l.main.y}px`;
      layer.style.width = `${l.main.width}px`;
      layer.style.height = `${l.main.height}px`;
      size = { width: l.main.width, height: l.main.height };
      roomInsets = l.room;
      for (const side of ['top', 'right', 'bottom', 'left'] as const) layer.style.setProperty(`--room-${side}`, `${l.room[side]}px`);
      // Landscape touch controls take the side columns; the HUD moves above the d-pad.
      layer.dataset.controls = l.controls && l.mode === 'landscape' ? 'side' : l.controls ? 'strip' : 'none';
      // Where the HUD's buttons are: in the room's top right corner (landscape without controls), else outside the room.
      layer.dataset.hud = l.mode === 'landscape' && !l.controls ? 'corner' : 'clear';
      fastButton.hidden = !l.controls || !deps.fastForward;
      const compact = l.ui.compact;
      scale = l.ui.dot;
      unit = l.ui.unit;
      layer.dataset.mode = compact ? 'compact' : 'wide';
      layer.style.setProperty('--dot', `${scale}px`);
      layer.style.setProperty('--unit', `${unit}px`);
      // Whole device pixels per DS pixel, capped at 512 × 384 CSS px on big screens.
      // Beside the landscape touch controls the whole card (including its close button) fits between them; it goes in the corner above the buttons.
      const watchHeight = poketch.size(compact ? l.main.width - 16 : Math.min(512, l.main.width * 0.45, l.main.width - l.room.left - l.room.right - 32), compact ? l.main.height * 0.45 : Math.min(384, l.main.height * 0.55));
      const corner = watchCorner(l, watchHeight);
      poketch.el.style.inset = corner ? `${corner.top}px ${corner.right}px auto auto` : '';
      poketch.el.toggleAttribute('data-corner', !!corner);
      drawn = null;
      fitted = null;
      screens.resized();
    },
    frame() {
      const game = deps.game();
      const view = game.app();
      if (view) pruneUi = true;
      const still = view ? settle(view) : null;
      draw(still?.view ?? null);
      if (screens.idle && !poketch.shown && pruneUi) {
        pruneUi = false;
        disposeTrade(art);
        art.prune();
      }
      moveRegistered(screens.host, view, deps.caughtAt);
      letters.show(screens.host, still?.printing ?? null);
      announceFrame(announcer, game, spokenName(deps.root.querySelector('.battle-card:not([hidden]) .bc-button.is-cursor')), performance.now());
      // Walking does not make the menus unavailable (presses are queued), so the HUD doesn't flicker per step.
      const busy = menusShut(game);
      hud.classList.toggle('busy', busy || !!view);
      hud.classList.toggle('in-battle', game.inBattle());
      menuButton.disabled = cheatButton.disabled = busy;
      const cheats = cheatsNow(game.state);
      cheatButton.hidden = !(cheats?.walls || cheats?.noWild);
      watchButton.hidden = !game.poketch();
      const speed = deps.fastForward?.speed() ?? 1;
      const on = speed !== 1;
      fastButton.setAttribute('aria-pressed', String(on));
      fastMark.hidden = !on || !fastButton.hidden;
      for (const e of [fastButton, fastMark]) {
        e.classList.toggle('on', on);
        const label = e.querySelector('.hud-speed')!;
        if (label.textContent !== (on ? `${speed}x` : '')) label.textContent = on ? `${speed}x` : '';
      }
      // How far the row reaches from its edge (style.css: 44 px each, 8 between and at the edge), for a header beside it.
      const count = [...hud.children].filter((e) => !(e as HTMLElement).hidden).length;
      if (count !== hudCount) layer.style.setProperty('--hud-w', `${(hudCount = count) * 52}px`);
      if (poketch.shown && (busy || view)) poketch.show(false);
      poketch.frame();
      if (view?.app === 'trainer-card') pen.frame();
    },
  };
  return api;
}
