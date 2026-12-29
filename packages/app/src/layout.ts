/**
 * Single-screen layout math (CSS pixels). Pure, so it is unit-tested.
 * - The main (field) view always fills the screen. On a portrait touch device the on-screen controls
 *   take a strip under it; in landscape they float over the bottom corners of the view. Either way the
 *   controls stay clear of the safe-area insets (notch, home indicator), at the sizes `controlMetrics`
 *   gives (style.css draws them at the same sizes).
 * - The DS bottom screen is not a second screen: the touch panel is a card drawn over the field view,
 *   shown only while it has content (e.g. a choice). It sits above the message box area, centred.
 * The panel scale is an integer when that keeps at least 80% of the size that fits, else the fit.
 */
import { PANEL_HEIGHT, PANEL_WIDTH } from '@opensinnoh/contracts';
import { readStored, store } from './device-store.ts';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Layout {
  mode: 'portrait' | 'landscape';
  main: Rect;
  /** Where the panel card goes when it is shown. */
  panel: Rect & { scale: number };
  /**
   * Portrait: the d-pad and the diamond mirrored about the centre line on one row, Select and Start centred under
   * them (on a tablet between them), the whole set centred in its strip (equal drawn margins above and below).
   * Landscape: a column in each bottom corner, the d-pad over Select and the diamond over Start, mirrored.
   */
  controls: ControlRects | null;
  /** The in-game UI's scales (CSS px, whole device pixels): see `uiScales`, computed for `room`. */
  ui: UiScales;
  /**
   * Insets of the main view that menu screens keep clear (CSS px): the side columns of the landscape controls
   * (the d-pad's and the buttons' widths, the same on both sides so a screen centred in the room is centred in
   * the view) and, in portrait, the HUD's row at the top. The HUD buttons sit outside the room: top right, or in
   * landscape with controls top left above the d-pad. The backdrop of a screen still covers the whole view.
   */
  room: Insets;
  /**
   * The part of `main` clear of the notch and the home indicator (the safe-area insets; the controls strip already
   * holds the bottom one). Full-view scenes that compose to the view's edges (the battle) place themselves in it.
   */
  safe: Rect;
}

/**
 * - `unit`: CSS px per DS px for DS-proportioned things (the boards of the DS-art apps, the field windows of
 *   scripts and the mart): `deskScale`, the battle window's rule too; views too small for ×3 with a margin fill
 *   instead (largest whole-device-pixel fit); phones in portrait fit the DS width.
 * - `dot`: CSS px per font pixel on the generic sheets (400 × 300 dots, centred): 3 once the unit is 4, else 2,
 *   or what fits on small views. Both are whole device pixels (the nearest that fits at fractional scaling). Phones in portrait (`compact`) get full-screen sheets at 2.
 */
export interface UiScales {
  dot: number;
  unit: number;
  compact: boolean;
}

/** The generic sheet in dots (4:3, as the DS screen). */
export const SHEET = { width: 400, height: 300 } as const;
const DS = { width: 256, height: 192 } as const;
const UI_MARGIN = 24;
const UNIT_MIN = 3;
const UNIT_HEIGHT_SHARE = 0.72;

/**
 * A DS screen's scale on a desktop: the whole one whose height is nearest to 72 % of the view, at least ×3 (×3 at 900,
 * ×4 from 934 so a maximised browser on a 1080p screen has it too, ×5 at 1440p). The caller keeps it to what fits.
 */
export function deskScale(height: number): number {
  return Math.max(UNIT_MIN, Math.round((height * UNIT_HEIGHT_SHARE) / DS.height));
}

/** The start menu's rows are at least this high (CSS px): a comfortable touch target. */
const MENU_ROW = 40;
/** The start menu in dots: a row, and the window's frame above and below the rows. */
const MENU_DOTS = { row: 24, frame: 16 };

/**
 * The start menu's dot and row height (CSS px) for `rows` entries in `height`: the sheets' dot where it draws them all and
 * no smaller than `MENU_ROW`; else (a phone in landscape, a short one upright) the largest whole-device-pixel dot that does
 * not pass it and fits, and rows of `MENU_ROW` or what fits.
 */
export function startMenuScale(dot: number, rows: number, height: number, dpr: number): { dot: number; row: number } {
  if (MENU_DOTS.row * dot >= MENU_ROW && (MENU_DOTS.row * rows + MENU_DOTS.frame) * dot <= height) return { dot, row: MENU_DOTS.row * dot };
  const fit = Math.min(MENU_ROW / MENU_DOTS.row, height / (MENU_DOTS.row * rows + MENU_DOTS.frame));
  const d = Math.max(1, Math.floor(fit * dpr + 1e-6)) / dpr;
  return { dot: d, row: Math.max(MENU_DOTS.row * d, Math.min(MENU_ROW, Math.floor((height - MENU_DOTS.frame * d) / rows))) };
}

/** The smallest dot the objective above a phone's start menu is still read at. */
const OBJECTIVE_DOT = 1.25;

/** The start menu a step smaller, for the objective to fit above it, its rows still a finger's; null: the objective gives way. */
export function smallerStartMenu(dot: number, dpr: number): { dot: number; row: number } | null {
  const d = (Math.round(dot * dpr) - 1) / dpr;
  return d < OBJECTIVE_DOT ? null : { dot: d, row: Math.max(MENU_DOTS.row * d, MENU_ROW) };
}

export function uiScales(width: number, height: number, dpr: number, portrait: boolean): UiScales {
  const whole = (css: number) => Math.max(1, Math.floor(css * dpr + 1e-6)) / dpr;
  // Pixel text snaps to whole device pixels (pixel-font.ts), so the boxes it fills must too: at 175 % a 2-px dot is
  // 3.5 device px, and text drawn at 4 overflows its box. The nearest whole size when it still fits, else the one below.
  const snap = (css: number, ok: (s: number) => boolean) => {
    const near = Math.max(1, Math.round(css * dpr)) / dpr;
    return ok(near) ? near : whole(css);
  };
  const compact = portrait && width < 700;
  const fit = Math.min((width - 2 * UI_MARGIN) / DS.width, (height - 2 * UI_MARGIN) / DS.height);
  const unit =
    compact ? whole(width / DS.width)
    : fit >= UNIT_MIN ? snap(Math.min(Math.floor(fit), deskScale(height)), (u) => u <= fit)
    : whole(Math.min(width / DS.width, height / DS.height));
  if (compact) return { dot: whole(2), unit, compact };
  const fits = (dot: number) => SHEET.width * dot <= width - 2 * UI_MARGIN && SHEET.height * dot <= height - 2 * UI_MARGIN;
  const dot = unit >= 4 && fits(3) ? snap(3, fits) : fits(2) ? snap(2, fits) : whole(Math.min(width / SHEET.width, height / SHEET.height));
  return { dot, unit, compact };
}

/** Safe-area insets (CSS `env(safe-area-inset-*)`), in CSS pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * The touch controls' spacing in CSS px, measured on what is drawn (a pill's visible capsule, not its 44-px hit
 * area): the margin around the controls, the gap between the d-pad and diamond row and the Select/Start pills,
 * and the gap between the two pills.
 */
export const CONTROL_SPACE = 16;
/** Portrait: the narrowest side margin and the smallest gap between the d-pad and the diamond; below them the set shrinks. */
const CONTROL_MIN_SIDE = 8;
const CONTROL_MIN_GAP = 16;
/** A view whose short side is at least this is a tablet's: its controls are drawn larger, up to `TABLET_SCALE`. */
const TABLET_MIN = 700;
const TABLET_SCALE = 1.4;
/** The smallest scale the portrait fit goes down to (a window narrower than any phone). */
const CONTROL_MIN_SCALE = 0.5;
const CONTROL_FIT_STEP = 0.05;
/** A finger's size (docs/design-system.md): what the layout alone never makes a d-pad key or face button smaller than. */
const FINGER = 44;
/** The d-pad key at size M. */
const KEY = 48;

/**
 * The touch controls' sizes in CSS px at a scale (Options › Device › Control size; 1 is size M): the d-pad key, the
 * face button, the Select/Start pill's hit area and the inset of its drawn capsule. The gaps around a pill's hit area
 * are what is left of `CONTROL_SPACE` once the capsule's insets are taken off, so the drawn gaps stay the same at every
 * size. style.css reads these as `--c-*` variables, so the layout and the drawing never disagree.
 */
export interface ControlMetrics {
  scale: number;
  key: number;
  face: number;
  pillW: number;
  pillH: number;
  /** The drawn capsule's inset inside the pill's hit area, vertical and horizontal. */
  pillInsetY: number;
  pillInsetX: number;
  /** Hit-area gaps: the row above to the pills, and Select to Start. */
  pillGap: number;
  pillSpace: number;
  dpad: { width: number; height: number };
  buttons: { width: number; height: number };
}

export function controlMetrics(scale = 1): ControlMetrics {
  const key = Math.round(KEY * scale);
  // Not under a finger's size where the key is not (size S is).
  const least = key >= FINGER ? FINGER : 0;
  const face = Math.max(Math.round(46 * scale), least);
  const drawnInset = Math.round(12 * scale);
  // The hit area reaches at most over the drawn gaps (a tablet's large sizes), never past them.
  const pillInsetY = Math.min(CONTROL_SPACE, drawnInset);
  const pillInsetX = Math.round(4 * scale);
  return {
    scale,
    key,
    face,
    // Never under size M's: the words keep their pixel size (style.css).
    pillW: Math.round(72 * Math.max(1, scale)),
    pillH: Math.max(Math.round(44 * scale) - 2 * (drawnInset - pillInsetY), least),
    pillInsetY,
    pillInsetX,
    pillGap: CONTROL_SPACE - pillInsetY,
    pillSpace: CONTROL_SPACE - 2 * pillInsetX,
    dpad: { width: 3 * key, height: 3 * key },
    buttons: { width: 3 * face, height: 3 * face },
  };
}

/**
 * The portrait strip under the field view (plus the bottom safe-area inset): margin, d-pad row, gap, drawn pills, margin.
 * On a tablet the pills stand in the row, between the d-pad and the diamond.
 */
export function controlsStrip(m: ControlMetrics, pillsInRow = false): number {
  const row = Math.max(m.dpad.height, m.buttons.height);
  return pillsInRow ? 2 * CONTROL_SPACE + row : 3 * CONTROL_SPACE + row + m.pillH - 2 * m.pillInsetY;
}
/** The portrait strip at size M. */
export const CONTROLS_STRIP = controlsStrip(controlMetrics(1));

/**
 * Portrait: the side margin of the d-pad (the diamond's mirrors it about the centre line), at most `CONTROL_SPACE`,
 * less on narrow phones to keep `CONTROL_MIN_GAP` between the two (and the pills, where they stand there).
 */
function portraitSide(safeWidth: number, m: ControlMetrics, pillsInRow: boolean): number {
  const gap = CONTROL_MIN_GAP + (pillsInRow ? 2 * m.pillW + m.pillSpace : 0);
  // With the centres mirrored, the gap between them is the width less both margins, 1.5 d-pads and half a diamond.
  return Math.min(CONTROL_SPACE, Math.floor((safeWidth - gap - 1.5 * m.dpad.width - 0.5 * m.buttons.width) / 2));
}

/** The controls at `scale`, or the largest smaller size (in 0.05 steps, not under `min`) that `fits`. */
function fittedMetrics(scale: number, min: number, fits: (m: ControlMetrics) => boolean): ControlMetrics {
  let s = scale;
  while (s > min && !fits(controlMetrics(s))) s = Math.max(min, Math.round((s - CONTROL_FIT_STEP) * 100) / 100);
  return controlMetrics(s);
}

/** Where the touch controls go: each rect is the element's hit area, in whole CSS px. */
export interface ControlRects {
  dpad: Rect;
  buttons: Rect;
  select: Rect;
  start: Rect;
  /** The sizes they are drawn at (the chosen size, or smaller where it does not fit). */
  metrics: ControlMetrics;
}

const PANEL_MAX_WIDTH_SHARE = 0.92;
const PANEL_MAX_HEIGHT_SHARE = 0.6;
/** Panel card centre, as a share of the main view's height (leaves the message box at the bottom visible). */
const PANEL_CENTRE = 0.42;
const EDGE = 8;
/** The gap on both sides of a landscape control column where that wins the menus a step (a phone held sideways). */
const EDGE_TIGHT = 4;
/** The HUD row (style.css: 8 px margin, 44 px buttons, 8 px gap) that portrait menu screens keep clear. */
export const HUD_BAND = 60;

export function panelScale(maxFit: number): number {
  if (!(maxFit > 0)) throw new Error(`panelScale: bad fit ${maxFit}`);
  const whole = Math.floor(maxFit);
  return whole >= 1 && whole / maxFit >= 0.8 ? whole : maxFit;
}

export function computeLayout(width: number, height: number, opts: { controls: boolean; insets?: Insets; dpr?: number; controlScale?: number }): Layout {
  const mode = height > width ? 'portrait' : 'landscape';
  const insets = opts.insets ?? NO_INSETS;
  const safeWidth = width - insets.left - insets.right;
  const portraitControls = opts.controls && mode === 'portrait';
  const across = Math.max(insets.left, insets.right);
  const chosen = opts.controlScale ?? 1;
  const tablet = Math.min(width, height) >= TABLET_MIN;
  const wanted = tablet ? chosen * TABLET_SCALE : chosen;
  // Landscape: a control column and a gap on both its sides, and the menus' scales between the two columns.
  const column = (m: ControlMetrics, gap: number) => across + gap + Math.max(m.dpad.width, m.pillW) + gap;
  const between = (m: ControlMetrics, gap: number) => uiScales(width - 2 * column(m, gap), height - insets.top - insets.bottom, opts.dpr ?? 1, false);
  const roomy = between(controlMetrics(chosen), EDGE);
  // A phone's columns give way where the DS screens between them are drawn a step larger for it: narrower gaps, and size M
  // down to a finger's size (S and L are the player's choice and stay).
  const least = !tablet && chosen === 1 ? FINGER / KEY : chosen;
  const tight = between(controlMetrics(least), EDGE_TIGHT);
  const gap = !tablet && tight.unit > roomy.unit ? EDGE_TIGHT : EDGE;
  const base = gap === EDGE_TIGHT ? tight : roomy;
  const m = portraitControls
    ? // Size L on a 320-px phone is M.
      fittedMetrics(wanted, CONTROL_MIN_SCALE, (c) => portraitSide(safeWidth, c, tablet) >= CONTROL_MIN_SIDE)
    : // A tablet's larger controls never make the menus between them smaller.
      fittedMetrics(wanted, gap === EDGE_TIGHT ? least : chosen, (c) => between(c, gap).unit >= base.unit && between(c, gap).dot >= base.dot);
  const strip = portraitControls ? controlsStrip(m, tablet) + insets.bottom : 0;
  const main: Rect = { x: 0, y: 0, width, height: height - strip };

  const scale = panelScale(Math.min((main.width * PANEL_MAX_WIDTH_SHARE) / PANEL_WIDTH, (main.height * PANEL_MAX_HEIGHT_SHARE) / PANEL_HEIGHT));
  const pw = Math.round(PANEL_WIDTH * scale);
  const ph = Math.round(PANEL_HEIGHT * scale);
  const y = Math.min(Math.max(EDGE, Math.round(main.height * PANEL_CENTRE - ph / 2)), Math.max(EDGE, main.height - ph - EDGE));
  const panel = { x: Math.round((width - pw) / 2), y, width: pw, height: ph, scale };

  let controls: ControlRects | null = null;
  if (opts.controls) {
    const row = Math.max(m.dpad.height, m.buttons.height);
    // The row's top and the d-pad's left edge; everything on the right mirrors the left about `centre2 / 2`.
    let top: number, left: number, centre2: number;
    if (portraitControls) {
      top = main.height + CONTROL_SPACE;
      left = insets.left + portraitSide(safeWidth, m, tablet);
      centre2 = 2 * insets.left + safeWidth;
    } else {
      // The pills' drawn bottom sits CONTROL_SPACE above the bottom inset; both sides keep the larger side inset.
      top = height - insets.bottom - controlsStrip(m) + CONTROL_SPACE;
      left = across + gap;
      centre2 = width;
    }
    const dpad = { x: left, y: top + Math.round((row - m.dpad.height) / 2), ...m.dpad };
    const buttons = { x: Math.round((2 * centre2 - 2 * left - m.dpad.width - m.buttons.width) / 2), y: top + Math.round((row - m.buttons.height) / 2), ...m.buttons };
    const pill = { y: portraitControls && tablet ? top + Math.round((row - m.pillH) / 2) : top + row + m.pillGap, width: m.pillW, height: m.pillH };
    // Portrait: the pair centred on the centre line; landscape: Select centred under the d-pad.
    const selectX = portraitControls ? Math.round((centre2 - 2 * m.pillW - m.pillSpace) / 2) : Math.round(left + (m.dpad.width - m.pillW) / 2);
    const startX = portraitControls ? selectX + m.pillW + m.pillSpace : centre2 - selectX - m.pillW;
    controls = { dpad, buttons, select: { x: selectX, ...pill }, start: { x: startX, ...pill }, metrics: m };
  }
  const side = controls && mode === 'landscape' ? column(m, gap) : 0;
  // The room also keeps clear of the notch and the home indicator: the HUD row sits below the top inset, and with
  // no controls strip (which already holds the bottom inset) the bottom inset is kept clear too.
  const room: Insets = {
    top: mode === 'portrait' ? Math.max(EDGE, insets.top) + HUD_BAND - EDGE : insets.top,
    right: Math.max(side, across),
    bottom: strip ? 0 : insets.bottom,
    left: Math.max(side, across),
  };
  const ui = uiScales(main.width - room.left - room.right, main.height - room.top - room.bottom, opts.dpr ?? 1, mode === 'portrait');
  const safe: Rect = { x: insets.left, y: insets.top, width: width - insets.left - insets.right, height: main.height - insets.top - (strip ? 0 : insets.bottom) };
  return { mode, main, panel, controls, ui, room, safe };
}

/** How far X (the diamond's top) may lie over the open Pokétch's lower edge, as a share of its height: the watch's frame, hardly its screen. */
const WATCH_UNDER_X = 0.15;

/** The Underground's map card and the view's edges (CSS px): no more, as X comes right under it on a phone. */
const CARD_MARGIN = 4;

/**
 * The open Pokétch's place with the landscape controls: the view's top right corner, above the diamond, where it leaves
 * the player in sight. Null without them, and where it would reach further down under X (large buttons on a small
 * phone): there it keeps its place beside the diamond (ui.css).
 */
export function watchCorner(l: Layout, height: number): { top: number; right: number } | null {
  if (l.mode !== 'landscape' || !l.controls) return null;
  const free = l.controls.buttons.y - l.safe.y - height;
  if (free < -height * WATCH_UNDER_X) return null;
  return { top: l.safe.y + Math.min(EDGE, Math.max(0, Math.floor(free / 2))), right: Math.max(EDGE, l.main.width - l.safe.x - l.safe.width) };
}

/**
 * The Underground's map: with the landscape controls in the top right corner, clear of the HUD's buttons and the d-pad, and
 * at most its height over X; without them in the top left one (`right` null). `top`: clear of the safe area either way.
 */
export function cardCorner(l: Layout): Corner {
  const top = l.safe.y + CARD_MARGIN;
  if (l.mode !== 'landscape' || !l.controls) return { top, right: null, height: Infinity };
  return { top, right: l.main.width - l.safe.x - l.safe.width + CARD_MARGIN, height: l.controls.buttons.y - top };
}
export interface Corner {
  top: number;
  right: number | null;
  height: number;
}

/**
 * Render scale (Options › Device): the field's 3D drawing buffer, in device px per CSS px. Auto caps it at
 * `RENDER_DPR_CAP` on coarse pointers (a phone at DPR 3 fills 2.25× the pixels of DPR 2 for little visible
 * gain, and its GPU is the likely bottleneck); Full always uses the device's ratio. The 2D layers (boxes,
 * menus, the battle) keep whole device pixels either way. An app setting of this device (localStorage).
 */
export type RenderScale = 'auto' | 'full';
export const RENDER_SCALES: readonly RenderScale[] = ['auto', 'full'];
export const RENDER_DPR_CAP = 2;
export const RENDER_SCALE_KEY = 'lantern-nds:render-scale'; // pre-rename name, kept: players' stored data uses it

export function renderPixelRatio(dpr: number, coarse: boolean, scale: RenderScale): number {
  return scale === 'auto' && coarse ? Math.min(dpr, RENDER_DPR_CAP) : dpr;
}

/**
 * The DS look eased (auto-quality.ts): the field at half the sharpness, in whole buffer px per DS px so its pixels stay
 * even. `zoom` is CSS px per DS px; never under one buffer px, nor over `ratio`.
 */
export function easedPixelRatio(ratio: number, zoom: number): number {
  return Math.min(ratio, Math.max(1, Math.round((ratio * zoom) / 2)) / zoom);
}

/** The stored render scale (device data): missing or unreadable is Auto. */
export function readRenderScale(): RenderScale {
  return readStored(RENDER_SCALE_KEY) === 'full' ? 'full' : 'auto';
}

/** Stores the render scale; returns the error message when storage refuses (private mode). */
export function storeRenderScale(scale: RenderScale): string | null {
  return store(RENDER_SCALE_KEY, scale);
}
