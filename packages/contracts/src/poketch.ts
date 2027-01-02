/**
 * The Pokétch (contracts 0.21.0; docs/research/poketch.md). The saved part is `GameState.poketch`
 * (decomp `Poketch`); the device itself is a headless model (packages/menus `createPoketch`) that the
 * game steps on every field tick, as the DS runs the Pokétch next to the field. It is not modal: its
 * input is the panel touch (the DS bottom screen) while no script runs. The app draws its `PoketchView`
 * and nothing else, so a replay runs the same headless and in the browser.
 */
import type { ClockTime, Id, JsonValue, Pokemon } from '@opensinnoh/core';
import type { Facing, PoketchAppRecord } from './records.ts';
import type { AudioHost } from './audio.ts';
import { baseNs } from './script-games.ts';
import type { Registries, StubLog } from './runtime.ts';
import type { GameState, PoketchState } from './state.ts';

/** Decomp enum PoketchAppID order (generated/poketch_apps.txt); ids are `<ns>:POKETCH_APPID_<NAME>`. */
export const POKETCH_APPS = [
  'DIGITALWATCH', 'CALCULATOR', 'MEMOPAD', 'PEDOMETER', 'PARTYSTATUS', 'FRIENDSHIPCHECKER', 'DOWSINGMACHINE', 'BERRYSEARCHER',
  'DAYCARECHECKER', 'POKEMONHISTORY', 'COUNTER', 'ANALOGWATCH', 'MARKINGMAP', 'LINKSEARCHER', 'COINTOSS', 'MOVETESTER', 'CALENDAR',
  'DOTART', 'ROULETTE', 'TRAINERCOUNTER', 'KITCHENTIMER', 'COLORCHANGER', 'MATCHUPCHECKER', 'STOPWATCH', 'ALARMCLOCK',
] as const;
export type PoketchAppName = (typeof POKETCH_APPS)[number];

/** Decomp POKETCH_PEDOMETER_MAX: the step count wraps to 0 past it. */
export const POKETCH_PEDOMETER_MAX = 99999;
/** Decomp POKETCH_POKEMONHISTORY_MAX. */
export const POKETCH_HISTORY_MAX = 12;
/** 0.55.0. The longest state a mod app may keep (`PoketchState.appState`), in characters of its JSON. */
export const POKETCH_APP_STATE_CHARS = 64 * 1024;
/** Decomp POKETCH_SCREEN_COLOR_MAX. */
export const POKETCH_COLORS = 8;
/** Decomp sDefaultMapMarkers (poketch.c): the six markers in a row under the map. */
export const POKETCH_DEFAULT_MARKERS: readonly { x: number; y: number }[] = [104, 120, 136, 152, 168, 184].map((x) => ({ x, y: 152 }));
/** The DS bottom screen and the Pokétch's LCD inside it (decomp POKETCH_SCREEN_MIN/MAX_X/Y). */
export const POKETCH_SCREEN = { width: 256, height: 192, lcd: { x: 16, y: 16, width: 192, height: 160 } } as const;

/** A base app id (`<ns>:POKETCH_APPID_<NAME>`, `NAME` in `POKETCH_APPS`): its index, else -1. */
function baseAppIndex(id: Id): number {
  const local = id.slice(id.indexOf(':') + 1);
  return local.startsWith('POKETCH_APPID_') ? (POKETCH_APPS as readonly string[]).indexOf(local.slice('POKETCH_APPID_'.length)) : -1;
}

/** A base app (one of the 25 decomp apps), not a mod's. */
export const isBasePoketchApp = (id: Id): boolean => baseAppIndex(id) >= 0;

/**
 * An app's place in app order: `<ns>:POKETCH_APPID_<NAME>` → its index in `POKETCH_APPS` (0–24); a mod app
 * (0.54.0, a `poketchApps` record) → 25 and on, in registry order. Throws on anything else.
 */
export function poketchAppIndex(id: Id, mods: ReadonlyMap<Id, PoketchAppRecord>): number {
  const base = baseAppIndex(id);
  if (base >= 0) return base;
  if (mods.has(id)) return POKETCH_APPS.length + [...mods.keys()].indexOf(id);
  throw new Error(`unknown Pokétch app id ${id}`);
}

/** A base app's name (`poketchAppIndex` without mods); throws on a mod app. */
export const poketchAppName = (id: Id): PoketchAppName => {
  const i = baseAppIndex(id);
  if (i < 0) throw new Error(`not a base Pokétch app: ${id}`);
  return POKETCH_APPS[i]!;
};
export const poketchAppId = (ns: string, name: PoketchAppName): Id => `${ns}:POKETCH_APPID_${name}` as Id;

/** A new game's Pokétch (decomp Poketch_Init, minus the Digital Watch it registers: `enable_poketch` and the scripts add apps). */
export function newPoketchState(): PoketchState {
  return { enabled: false, apps: [], current: null, color: 0, steps: 0, alarm: { on: false, hour: 0, minute: 0 }, calendar: { month: 1, marks: 0 }, markers: POKETCH_DEFAULT_MARKERS.map((m) => ({ ...m })), dotArt: null, history: [] };
}

/** Decomp Poketch_RegisterApp (and 0.54.0 `opensinnoh_give_poketch_app`): true when the app was new. The first app becomes the current one. */
export function registerPoketchApp(p: PoketchState, app: Id, mods: ReadonlyMap<Id, PoketchAppRecord>): boolean {
  poketchAppIndex(app, mods);
  if (p.apps.includes(app)) return false;
  p.apps.push(app);
  p.current ??= app;
  return true;
}

/**
 * 0.54.0 (`opensinnoh_take_poketch_app`; the DS never removes an app): the app and its saved state go (0.55.0: and its
 * `appsOff` entry); when it was the
 * current app, the next one in app order is (none: null). True when it was registered.
 */
export function takePoketchApp(p: PoketchState, app: Id, mods: ReadonlyMap<Id, PoketchAppRecord>): boolean {
  poketchAppIndex(app, mods);
  if (!p.apps.includes(app)) return false;
  const next = p.current === app ? nextPoketchApp(p, 1, mods) : p.current;
  p.apps = p.apps.filter((a) => a !== app);
  if (p.appState) delete p.appState[app];
  if (p.appsOff) delete p.appsOff[app];
  p.current = next === app ? null : next;
  return true;
}

/**
 * 0.54.0. Whether a registered app shows now: a base app always; a mod app while its `unlockFlag` is set (when it has
 * one) and the player is in one of its `zones` (when it lists them).
 */
export function poketchAppShown(id: Id, state: GameState, registries: Registries): boolean {
  const app = registries.poketchApps.get(id);
  if (!app) return true;
  if (app.unlockFlag && !(state.flags[app.unlockFlag] ?? registries.flags.get(app.unlockFlag)?.initial ?? false)) return false;
  return !app.zones || app.zones.includes(state.player.zone);
}

/**
 * Decomp Poketch_IncrementAppID / DecrementAppID: the next (or previous) registered app in app order (the base apps,
 * then the mod apps), wrapping, among those `shown` (0.54.0); the current app when no other is.
 */
export function nextPoketchApp(p: PoketchState, dir: 1 | -1, mods: ReadonlyMap<Id, PoketchAppRecord>, shown: (app: Id) => boolean = () => true): Id | null {
  if (p.current === null) return null;
  const at = poketchAppIndex(p.current, mods);
  const order = p.apps.filter((a) => a !== p.current && shown(a)).map((a) => ({ a, i: poketchAppIndex(a, mods) }));
  if (!order.length) return p.current;
  // The distance from the current app's index in the direction of travel, wrapping past the last index.
  const n = POKETCH_APPS.length + mods.size;
  const ahead = (i: number) => (((i - at) * dir) % n + n) % n;
  return order.reduce((best, o) => (ahead(o.i) < ahead(best.i) ? o : best)).a;
}

/**
 * One step of the player (decomp Field_ProcessStep → POKETCH_EVENT_PEDOMETER, sent only while the
 * Pokétch runs: enabled and not hidden; Poketch_SetStepCount only once the Pedometer is registered).
 */
export function countPoketchStep(state: GameState, registries: Registries): void {
  const p = state.poketch;
  if (!poketchRuns(state, registries) || !p.apps.some((a) => a.endsWith(':POKETCH_APPID_PEDOMETER'))) return;
  p.steps = p.steps >= POKETCH_PEDOMETER_MAX ? 0 : p.steps + 1;
}

/** Decomp Poketch_PokemonHistoryEnqueue (SaveData_UpdateCatchRecords, catches, hatches, evolutions): eggs are not recorded. */
export function addPoketchHistory(state: GameState, mon: Pokemon): void {
  if (mon.isEgg) return;
  const h = state.poketch.history;
  if (h.length >= POKETCH_HISTORY_MAX) h.shift();
  h.push({ species: mon.species, form: mon.form });
}

/** The flag `hide_poketch` sets (decomp FLAG_POKETCH_HIDDEN: binoculars, the Great Marsh lookout). */
export const POKETCH_HIDDEN_FLAG = 'FLAG_POKETCH_HIDDEN';

/** FLAG_POKETCH_HIDDEN of the base pack (a pack without the flag never hides the Pokétch). */
export function poketchHidden(state: GameState, registries: Registries): boolean {
  const id = `${baseNs(registries)}:${POKETCH_HIDDEN_FLAG}` as Id;
  return state.flags[id] ?? registries.flags.get(id)?.initial ?? false;
}

/** The Pokétch runs (decomp ov5_021EA728: enabled and not hidden; otherwise the bottom screen is blank) and has an app. */
export const poketchRuns = (state: GameState, registries: Registries): boolean => state.poketch.enabled && state.poketch.current !== null && !poketchHidden(state, registries);

// ---------- the model ----------

/** A rectangle in Pokétch screen px (the 256×192 DS bottom screen). */
export interface PoketchRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A sprite on the Pokétch (an OBJ): a cell of a `ui2d` sheet of the base pack (`poketch/<name>`), or
 * an animation of it (NANR sequence `seq`, `t` ticks since it started, at 30 Hz). `x`, `y` is where the
 * cell's origin lies, in screen px.
 */
export interface PoketchSprite {
  sheet: string;
  cell?: number;
  /** `t` counts Pokétch ticks; the NANR's durations are 60 Hz frames and advance by 2 a tick (decomp poketch_animation.c). */
  anim?: { seq: number; t: number };
  x: number;
  y: number;
  /** Flips the cell's image in its box (the decomp toggles each OAM's flip bit; these cells are one OAM). */
  hFlip?: boolean;
  vFlip?: boolean;
  /** Affine OBJs: degrees clockwise and scale, about the sprite position. */
  angle?: number;
  scale?: number;
  /** Drawn with the theme palette's colours 1↔4 and 8↔15 swapped (the app counter, OBJ palette 15). */
  invert?: boolean;
  /** 0.71.0. Drawn under the Pokémon icons instead of over them (the friendship checker's jump shadow). */
  behind?: boolean;
}

/** A rect copied from a one-cell `ui2d` sheet (a BG screen) to the screen: the decomp's tilemap edits. */
export interface PoketchBlit {
  sheet: string;
  from: PoketchRect;
  x: number;
  y: number;
  hFlip?: boolean;
  vFlip?: boolean;
}

/**
 * What the Pokétch shows. Layers, bottom first: `bg` (one-cell sheets drawn at 0, 0), `blits`, `bitmap`,
 * `icons` (the `behind` sprites under them), `sprites` (later on top), `text`. All art is imported in the green palette; the app recolours it
 * to `color` (the theme's second palette with `backlight`).
 */
export interface PoketchView {
  app: Id;
  color: number;
  backlight: boolean;
  /** An LCD palette index filling the LCD under everything (apps without a BG screen); null = the backdrop, colour 0. */
  fill: number | null;
  bg: string[];
  blits: PoketchBlit[];
  /** A pixel layer (memo pad, dot artist, roulette): one hex digit per pixel, an LCD palette index (0 = clear). */
  bitmap: { x: number; y: number; width: number; height: number; scale: number; data: string } | null;
  /**
   * Pokémon icons drawn in the LCD palette (decomp PoketchTask_LoadPokemonIconLuminancePalette: each colour's
   * luma picks theme colour 1, 8, 15 or 4), centred on x, y, `scale` 1.5 or 2; `frame` 0 or 1;
   * `silhouette`: every pixel theme colour 15 (party status: fainted or with a status condition).
   */
  icons: { species: Id; form: number; egg: boolean; x: number; y: number; frame: number; scale: number; hFlip?: boolean; silhouette?: boolean }[];
  /** Later sprites are drawn over earlier ones. */
  sprites: PoketchSprite[];
  /** Text in the system font, ink colour 1 with shadow 8 (decomp TEXT_COLOR(1, 8, 4)); `x` is the left or the centre. */
  text: { text: string; x: number; y: number; align?: 'left' | 'center' }[];
  /** BG and OBJ mosaic size (berry searcher, day-care checker refresh), 0 = off. */
  mosaic: number;
  /** The screen between apps (decomp TASK_CONCEAL/REVEAL_SCREEN): LCD rows covered from the top and bottom, 0–80. */
  cover: number;
  /** The side buttons (decomp poketch_graphics button tilemaps). */
  buttons: { up: 'idle' | 'half' | 'pressed'; down: 'idle' | 'half' | 'pressed' };
  /** The app number shown while skipping apps (decomp TASK_LOAD_APP_COUNTER), or null. */
  counter: number | null;
  /** Where a pointer (keyboard or gamepad) can tap, in screen px; empty = anywhere on the LCD (drawing apps). */
  targets: PoketchRect[];
  /** 0.71.0. Without `targets`: small things a finger beside them takes hold of (the marking map's markers). */
  grabs?: PoketchRect[];
  /** What the app shows, as data (tests, accessibility). */
  info: Record<string, string | number | boolean | null | (string | number | null)[]>;
}

/** What the game gives the Pokétch each tick. */
export interface PoketchTick {
  /** The panel touch (DS bottom-screen px) while no script runs and no panel choice is up; else null. */
  touch: { x: number; y: number } | null;
  /** A script or field task runs: the Pokétch ignores touches (decomp PoketechSystem_IsRunningTask). */
  busy: boolean;
  /** The player moved this tick (decomp POKETCH_EVENT_PLAYER_MOVED). */
  moved: boolean;
}

export interface PoketchModel {
  step(tick: PoketchTick): void;
  /**
   * 0.71.0. The field map was left and is back (a battle, a full-screen app, a warp): the DS shuts the Pokétch down
   * with the map and starts the current app again, which keeps only its short-term memory (PoketchMemory).
   */
  reload(): void;
  view(): PoketchView;
}

export interface PoketchDeps {
  registries: Registries;
  state: GameState;
  log: StubLog;
  /** The game's main PRNG (the decomp's MTRNG_Next): the coin toss, roulette and friendship checker roll on it. */
  rng(): number;
  /** The game clock (watches, calendar, alarm). */
  clock(): import('@opensinnoh/core').ClockTime;
  /** Sound effects and cries; absent headless without sound. */
  sound?: AudioHost;
  /** 0.31.0. The live Poké Radar chain (`World.radarChain`; the Trainer Counter). Absent: none runs. */
  radarChain?(): { species: import('@opensinnoh/core').Id; count: number } | null;
  /** 0.157.0. The level no Pokémon grows past (`CreateScriptRunner`'s), for the Day-Care Checker. Absent: none. */
  levelCap?(): number | undefined;
  /** 0.54.0. The mod apps' code (game `loadModCode`); absent when the packs have no `poketchApps`. */
  modApps?: PoketchModHost;
}

// ---------- mod apps (0.54.0) ----------

/** A mod app's module in the sandbox. `call` throws on any failure of the mod (packages/sandbox `SandboxError`). */
export interface PoketchModCode {
  call(fn: string, ...args: JsonValue[]): JsonValue | undefined;
}

export interface PoketchModHost {
  /** The app's module, or null once it failed (off until the game is reloaded). Throws when the code is not loaded. */
  code(app: Id): PoketchModCode | null;
  /** A call failed or returned something that is not a view or state: the app is off and the player is told why. */
  failed(app: Id, error: Error): void;
}

/**
 * What a mod app's `step(state, input)` gets each tick it runs: the LCD touch (screen px, as the base apps get it) and a
 * read-only snapshot of the game, limited to what a watch could know plus the mod's own data: the clock, the step
 * count (RECORD_STEPS), the party, where the player stands, the mod's own flags and vars (its namespace) and the
 * current zone's objects the mod added (all of its own zone's; in another zone those whose script is the mod's), with
 * `shown` false while the object's hide flag is set.
 */
export interface PoketchModInput {
  touch: { x: number; y: number } | null;
  /** The touch went down this tick. */
  tapped: boolean;
  /** A script or field task runs (no touch reaches the app). */
  busy: boolean;
  clock: ClockTime;
  steps: number;
  party: { species: Id; form: number; egg: boolean; hp: number; maxHp: number }[];
  zone: Id;
  player: { x: number; z: number; facing: Facing };
  flags: Record<string, boolean>;
  vars: Record<string, number>;
  objects: { localId: number; x: number; z: number; shown: boolean }[];
}

/** What a mod app's `view(state)` returns: the drawable part of `PoketchView` (every field optional, empty by default). */
export type PoketchModView = Partial<Pick<PoketchView, 'fill' | 'bg' | 'blits' | 'bitmap' | 'sprites' | 'text' | 'targets' | 'info' | 'backlight'>>;

export type CreatePoketch = (deps: PoketchDeps) => PoketchModel;
