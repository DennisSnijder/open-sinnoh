/**
 * The OPTIONS screen's settings, one entry each (options-screen.ts draws and drives them). A setting has an
 * id, its section, a kind (how its row shows and steps), where it is kept, and reads and writes its value
 * through the `SettingsEnv`. The DS options are the OPTIONS app's rows (packages/menus: labels, values and
 * descriptions in the pack's text) and change through the app's taps, so they go through the game's input
 * like a key press and replays record them; the app's own settings apply at once on this device. DATA's
 * rows are actions (a file dialog, a download, a confirmed deletion) run through `AppSettings.data`.
 *
 * One screen serves the title and the game (`SettingsEnv.where`): a setting that does not work where the
 * screen is open stays listed, disabled, with a one-line reason as its description.
 *
 * Adding a setting is one entry in `SETTINGS` (and, for a new app hook, one field of `AppSettings`); `group` names
 * the heading it sits under, and rows of one group stand together in `SETTINGS`.
 */
import { isSavedOption, type DeviceOptions, type GameState, type OptionsView, type Registries } from '@opensinnoh/contracts';
import { frameMode, setFrameMode, setThemeMode, themeMode, WINDOW_FRAMES, type IconName, type ThemeMode } from '@opensinnoh/ui';
import { actionLabel, ACTIONS, bindKey, bindingText, bindPad, DEAD_ZONE_RANGE, FAST_FORWARD_TOGGLE, keyLabel, PAD_LAYOUTS, padLabel, padTable, type Action, type Captured } from '../controls.ts';
import { DialogRefused } from '../file-dialog.ts';
import { chooseFlashing, flashingOn } from '../flashing.ts';
import { chooseMotion, MOTION_MODES, motionMode } from '../reduce-motion.ts';
import { setSuspendOn, suspendOn } from '../suspend.ts';
import { DISCORD, ISSUES, openPage } from '../links.ts';
import { introSkipOn, setIntroSkip } from '../title/intro-skip.ts';
import { controls } from '../input.ts';
import { CONTROL_SIZES, OPACITY_MIN, OPACITY_RANGE, type PhoneSettings } from '../phone.ts';
import { RENDER_SCALES, type RenderScale } from '../layout.ts';
import { zoomLabel, type Zoom } from '../zoom.ts';
import { VISUAL_STYLES, type Visuals, type VisualStyle } from '../visuals.ts';
import { MENU_STYLES, readMenuStyle, storeMenuStyle } from '../menu-style.ts';
import { JOHTO } from '../johto.ts';
import type { Question } from '../question.ts';
import { S, type Strings } from '../strings/index.ts';
import type { UpdateNeeds } from '../update-roms.ts';

/** The pages that a row opens in place of the sections. */
export type SubPage = 'cheats' | 'items';
export type SectionId = 'game' | 'device' | 'controls' | 'data' | 'privacy';
/** A row's heading on its page (`S.options.groups`). */
export type GroupId = keyof Strings['options']['groups'];

/** The sections in page order (L/R and the tabs), with their tab labels. */
export const SECTIONS: readonly { id: SectionId; readonly label: string }[] = (['game', 'device', 'controls', 'data', 'privacy'] as const).map((id) => ({
  id,
  get label() {
    return S.options.section[id];
  },
}));

/**
 * The DATA section's actions (data-actions.ts). Each resolves to a one-line result for the player (shown in the
 * description window; '' for none) or throws an Error whose message is. One that needs a file opens the browser's
 * file dialog.
 */
export interface DataActions {
  /** Downloads the last save. */
  exportSave(): Promise<string>;
  /** Shows what of the last save a Platinum cartridge file (.sav) can hold and what not, then downloads one; null when the game is not Platinum. */
  exportCart: ((sheet: ShowFacts) => Promise<string>) | null;
  /**
   * Asks for a save file and puts it in the game (in a game) or in the save slot (at the title), once `ask` says yes. A
   * cartridge save is shown on a sheet first, with what the player can do with it.
   */
  importSave(ask: (q: Question) => Promise<boolean>, sheet: ShowFacts, askLoss: AskLoss): Promise<string>;
  /** The demo's way to the ROM page (the player's own game); null when this is not the demo. */
  demo: { leave(): Promise<string> } | null;
  /** The imported game's actions; null when the run has no imported ROM (dev packs, the demo). */
  rom: {
    /** Asks for the Platinum ROM and imports it again. */
    reimport(): Promise<string>;
    /** The browser's storage for this site: a status line for the description (two lines), and a request that the browser keeps the data. */
    storage: { line(): string; keep(): Promise<string> };
    /** The HGSS add-on's ROM name, or null when none is imported. */
    addon: string | null;
    addAddon(): Promise<string>;
    /** What goes with it: the names of the mods that are on and need it, and where the save CONTINUE loads is or what it uses of it (null: it goes on without). */
    addonHolds(): Promise<{ mods: string[]; save: { place: string } | { uses: string } | null }>;
    removeAddon(): Promise<string>;
    /** The Platinum ROM kept on this device, for updates: its size (null: none is kept), and its deletion. */
    kept: { size(): string | null; remove(): Promise<string> };
    /** The same for the HeartGold ROM. One that is kept without its add-on is what `addAddon` imports, with no file. */
    keptHeartGold: { size(): string | null; remove(): Promise<string> };
    /** Deletes the imported game data and the kept ROMs (the saves stay). */
    remove(): Promise<string>;
  } | null;
  /**
   * The mods for this game: turning one on or off (it rebuilds the game), installing one from a file (`folders`: the
   * browser can pick a folder) and removing an installed one (turned off first when it is on). At the title (`atTitle`:
   * where the mods that are on are remembered) a change is to that list alone: the page opens again with it, and the
   * save is not touched. `ask`: a question it may have after all, before a save loses something.
   */
  mods: {
    list(): ModRow[];
    atTitle: boolean;
    set(id: string, on: boolean, ask: AskLoss): Promise<string>;
    /** Moves a mod that is on one place earlier (`up`) or later in the load order, which rebuilds the game as `set` does. */
    move(id: string, up: boolean, ask: AskLoss): Promise<string>;
    /** Whether the player's save was made with the mod, or only an earlier save; null when neither was. */
    savedWith(id: string): Promise<'save' | 'earlier' | null>;
    install(from: 'zip' | 'folder', ask: AskLoss): Promise<string>;
    folders: boolean;
    remove(id: string, ask: AskLoss): Promise<string>;
  };
  /**
   * The earlier saves (save-copy.ts), the last one first: whose each is, when it was saved and its mods by name (null:
   * it cannot be read); `restore` puts it back in the save slot and restarts.
   */
  earlier: { save: { player: string; when: string; mods: string } | null; restore(): Promise<string> }[];
}

/** Asks whether a save may lose something. */
export type AskLoss = (q: Question) => Promise<boolean>;

/** What a sheet lists under its line: named values (several lines for a list) and titled lists. */
export interface SheetFacts {
  rows: [label: string, value: string | string[]][];
  lists: { title: string; items: string[] }[];
}

/** Shows a cartridge save's facts on a sheet with a button for each action: the one chosen, null for none. */
export type ShowFacts = (title: string, text: string, actions: readonly string[], facts: SheetFacts) => Promise<number | null>;

/** A mod as its DATA rows show it. */
export interface ModRow {
  id: string;
  name: string;
  version: string;
  author?: string;
  description?: string;
  source: 'bundled' | 'installed' | 'dev';
  on: boolean;
  /** Its place among the player's own mods that are on, in load order, and whether it can change places with the one before and after it (none for a bundled one: those load first). */
  order?: { at: number; of: number; up: boolean; down: boolean };
  /** What it changes that other mods that are on change too, and who wins: a sentence for each. */
  also?: string[];
  /** The add-ons it needs that this game lacks or has at another version (core `AddonNeed`): it cannot be turned on. */
  needs: { id: string; range: string; have: string | null }[];
  /** Not for players (pack-source.ts `ModInfo`): no row, unless it is on. */
  hidden?: true;
}

/** The app's settings hooks (game-view.ts); null where this run has none (no audio). */
export interface AppSettings {
  audio: { get(): { volume: number; muted: boolean }; set(s: { volume: number; muted: boolean }): void } | null;
  /** The field zoom: the setting and the choices for this window, by size (the setting among them). */
  zoom: { get(): Zoom; choices(): Zoom[]; set(zoom: Zoom): void } | null;
  /** The field's 3D resolution (layout.ts `RenderScale`); `matters`: AUTO and FULL differ on this device now. */
  renderScale: { get(): RenderScale; set(scale: RenderScale): void; matters(): boolean } | null;
  /**
   * The visual style and angled camera (visuals.ts); `phone`: a touch screen (Cinematic says it is heavier there);
   * `eased`: the automatic quality step is on (auto-quality.ts), which the style's row says. `pick` is the player's
   * answer to it, for that style, also when it is the one shown already.
   */
  visuals: { get(): Visuals; pick(style: VisualStyle): void; setAngled(on: boolean): void; setRoom(on: boolean): void; phone: boolean; eased(): boolean } | null;
  /** Page fullscreen, where the browser has it and the app is not installed (the HUD's button; a pad reaches this row). */
  fullscreen: { run(): Promise<void>; active(): boolean } | null;
  /** Photo mode (photo/photo-screen.ts): opens it, and says why it cannot where the player is. */
  photo: { open(): Promise<void>; blocked(): string | null } | null;
  /** Whether the running game has the data of the player's HeartGold ROM: its reactions, and Ethan and Lyra. */
  heartGold(): boolean;
  /** The fast-forward speed. */
  speed: { get(): number; choices(): readonly number[]; set(speed: number): void } | null;
  /** The DATA section's actions. */
  data: DataActions;
  /**
   * The running game for the Cheats page (cheats.ts), null where no game is open: `inWall`: the player stands in something
   * solid; `lastSave`: whether this adventure was saved; `keepSave` keeps that save among the earlier ones (false: no room).
   */
  cheats: { state(): GameState; registries(): Registries; inWall(): boolean; lastSave(): Promise<boolean>; keepSave(): Promise<boolean> } | null;
  /** Anonymous error reports on or off. */
  reports: { get(): boolean; set(on: boolean): void } | null;
  /** Whether the player's visits are linked in the counts (telemetry/link.ts). */
  links: { get(): boolean; set(on: boolean): void } | null;
  /**
   * The phone settings of this device (phone.ts); each row is listed only where this device has the feature:
   * `touch` (on-screen controls: a touch screen), `haptics` (`navigator.vibrate`), `wakeLock`.
   */
  phone: { get(): PhoneSettings; set(p: PhoneSettings): void; touch: boolean; haptics: boolean; wakeLock: boolean } | null;
  /** The browser's install prompt, when it has offered one (platform.ts). */
  install: { available(): boolean; run(): Promise<string> } | null;
  /** A new version waits for the restart (platform.ts). */
  update: { waiting(): boolean; needs(): UpdateNeeds; apply(): Promise<void> } | null;
}

export interface SettingsEnv extends AppSettings {
  /** Where the screen is open: from the title (no game running yet) or in the game. */
  where: 'title' | 'game';
  /** Whether there is a save (the open game's, or the one CONTINUE loads): without one, what it keeps has no value to show. */
  hasSave: boolean;
  /** The open OPTIONS app's view. */
  view: OptionsView;
  /** A tap on the OPTIONS app (the next input frame's). */
  tap(id: string): void;
  /** A question in a dialog that opens on its safe answer: true for `yes`. `danger`: that is a destructive action's (the row's by default). */
  ask(q: Question, danger?: boolean): Promise<boolean>;
  /** A line in the description box until the cursor moves. */
  say(text: string): void;
  /** Opens a page of its own over the sections: the Cheats page, or its item picker. Back returns to the one before. */
  goTo(page: SubPage): void;
  /**
   * A small sheet over the screen: `title`, a line, and up to two actions (the first one the primary, or a danger one);
   * resolves with the chosen action's index, or null when it is closed. `icon`: its title's (a mod's); `facts` go under the line.
   */
  choose(title: string, text: string, actions: readonly { label: string; danger?: boolean }[], o?: { icon?: IconName; facts?: SheetFacts }): Promise<number | null>;
}

/**
 * - `choice`: every value on the row, the chosen one marked (the DS's rows); left/right step and wrap.
 * - `toggle`: ON or OFF (the pack's words; index 0 is ON), always drawn as a switch.
 * - `stepper`: one value between arrows (the DS's FRAME row); left/right step and wrap.
 * - `slider`: a number from `range.min` to `range.max` in `range.step`s, drawn as a bar; it does not wrap.
 * - `action`: one button (the first of `values`); A runs `run`, after `confirm`'s question when it has one.
 */
export type SettingKind = 'choice' | 'toggle' | 'stepper' | 'slider' | 'action';

export interface Setting {
  id: string;
  section: SectionId;
  /** Its heading on the page (`grouped`); a row without one stays under the row before it. */
  group?: GroupId;
  kind: SettingKind;
  /** `save`: in the game's save (GameState options); `device`: this device's localStorage; `none`: nothing is kept (an action, fullscreen). */
  storage: 'save' | 'device' | 'none';
  /** Whether this run has the setting (the app's hooks can be absent). */
  available(env: SettingsEnv): boolean;
  label(env: SettingsEnv): string;
  /** The message window's text while the row is focused (`\n` breaks lines). */
  description(env: SettingsEnv): string;
  /** What the row always shows under its label, on a phone too (an adventure of OpenSinnoh's: what it is). */
  told?(env: SettingsEnv): string;
  /** The value names (not for sliders). */
  values(env: SettingsEnv): string[];
  /** The value: an index into `values`, or the slider's number. */
  get(env: SettingsEnv): number;
  set(env: SettingsEnv, value: number): void;
  /**
   * One step left (−1) or right (+1). Absent: `set` the next value. The DS options step with the app's
   * relative tap, so two presses in a row are two steps even before the app has drawn the first.
   */
  step?(env: SettingsEnv, delta: 1 | -1): void;
  range?: { min: number; max: number; step: number };
  /** Why the setting does not work where the screen is open (the description window's text), or null when it does. */
  disabled?(env: SettingsEnv): string | null;
  /**
   * Why the row is shown muted while its action still runs (the description window's text), or null: an installed mod
   * that cannot be turned on yet, whose sheet still removes it.
   */
  muted?(env: SettingsEnv): string | null;
  /** What an action's row says of its subject, beside the button (an installed mod: ON or OFF). */
  state?(env: SettingsEnv): string;
  /** An action's work: its result line for the player (or a thrown Error's message). A switch that asks before it turns has one too. */
  run?(env: SettingsEnv): Promise<string>;
  /** An action's question before it runs (the player can decline), or null. */
  confirm?(env: SettingsEnv): Question | null;
  /** A destructive action: a danger button, and its question's `yes` too. */
  danger?(env: SettingsEnv): boolean;
}

const THEMES: readonly ThemeMode[] = ['system', 'dark', 'light'];

/** The OPTIONS app's row for a DS option. */
function dsRow(env: SettingsEnv, key: keyof DeviceOptions): { row: OptionsView['rows'][number]; index: number } {
  const index = env.view.rows.findIndex((r) => r.key === key);
  if (index < 0) throw new Error(`ui: the OPTIONS app has no ${key} row`);
  return { row: env.view.rows[index]!, index };
}

/** A DS option (the app's row): the DS's saved ones go in the save (game.ts), text speed and the modern options stay on the device. */
function dsOption(key: keyof DeviceOptions, section: SectionId, kind: 'choice' | 'toggle' | 'stepper', group: GroupId, extra: Partial<Setting> = {}): Setting {
  const storage = isSavedOption(key) ? 'save' : 'device';
  return {
    id: key,
    section,
    group,
    kind,
    storage,
    available: () => true,
    disabled: (env) => (storage === 'save' && env.where === 'title' ? S.options.needsGame : null),
    label: (env) => dsRow(env, key).row.label,
    description: (env) => dsRow(env, key).row.description,
    values: (env) => dsRow(env, key).row.values,
    get: (env) => dsRow(env, key).row.value,
    set: (env, v) => env.tap(`value:${dsRow(env, key).index}:${v}`),
    step: (env, delta) => env.tap(`step:${dsRow(env, key).index}:${delta}`),
    ...extra,
  };
}

/** ON and OFF in the pack's words (menus `onOff`, as the row of our own option FOLLOWERS has them: 0 on, 1 off). */
export const onOff = (env: SettingsEnv) => dsRow(env, 'followers').row.values;

/** A row with one button (DATA's, unless `extra` says otherwise). */
export function action(id: string, label: () => string, button: (env: SettingsEnv) => string, description: (env: SettingsEnv) => string, run: Setting['run'], extra: Partial<Setting> = {}): Setting {
  return {
    id,
    section: 'data',
    kind: 'action',
    storage: 'none',
    available: () => true,
    label,
    description,
    values: (env) => [button(env)],
    get: () => 0,
    set: () => {},
    run,
    ...extra,
  };
}

/** The Controls row waiting for a key or a pad button (its button says so), or null. */
let binding: Action | null = null;

/** Binds what the player pressed to an action; the result line says what became of the action that had it. */
function bindCaptured(action: Action, got: Captured): string {
  const { result, error } = controls.edit((b) => (got.kind === 'key' ? bindKey(b, action, got.code) : bindPad(b, got.raw, got.face, action, got.token)));
  const b = controls.bindings;
  const what = got.kind === 'key' ? keyLabel(got.code) : padLabel(got.token, got.raw, got.face);
  let text = S.options.bound(actionLabel(action), what);
  const { holder } = result;
  if (holder && result.swapped) text += S.options.swapped(actionLabel(holder), got.kind === 'key' ? b.keys[holder].map(keyLabel).join(', ') : padLabel((got.raw ? b.raw : b.pad)[holder], got.raw, got.face));
  else if (holder) text += S.options.taken(actionLabel(holder), what);
  return error ? S.options.keptForVisit(text, error) : text;
}

/** The bindings are listed once a key or a pad was used, or the player asked for them; then for as long as the page is open. */
let bindingsListed = false;

/** A touch screen without either: one row stands for the bindings and what else is about keys and pads. */
function bindingsFolded(env: SettingsEnv): boolean {
  bindingsListed ||= controls.physical || !controls.atDefaults;
  return !!env.phone?.touch && !bindingsListed;
}

/** What to press for fast-forward, in the controls the player used last. */
function speedText(): string {
  const { bindings, device, face, padRaw } = controls;
  if (device === 'touch') return S.options.speedText;
  const token = padTable(bindings, padRaw, face).fast;
  if (device === 'pad' && token) return S.options.speedTextHeld(padLabel(token, padRaw, face), null);
  return S.options.speedTextHeld(bindings.keys.fast.map(keyLabel).join(', ') || S.controls.unbound, keyLabel(FAST_FORWARD_TOGGLE));
}

/** Why a row that only the data of a HeartGold ROM makes work is off, and where to add one. */
const needsHeartGold = (env: SettingsEnv) => (env.heartGold() ? null : S.options.needsAddon(hasRom(env)));

/** Where the bindings' groups start (the rows after each stay in it). */
const BIND_GROUPS: Partial<Record<Action, GroupId>> = { up: 'dpad', a: 'face', l: 'other' };

/** A Controls row: one action's keys and gamepad button; A, then press the new key or button. */
function bindRow(a: (typeof ACTIONS)[number]): Setting {
  const group = BIND_GROUPS[a.id];
  return {
    id: `bind/${a.id}`,
    section: 'controls',
    ...(group ? { group } : {}),
    kind: 'action',
    storage: 'device',
    available: (env) => !bindingsFolded(env),
    label: () => actionLabel(a.id),
    description: () => (binding === a.id ? S.options.bindWaiting : S.options.bindText),
    values: () => [binding === a.id ? S.options.pressKey : bindingText(controls.bindings, a.id, controls.padRaw, controls.face)],
    get: () => 0,
    set: () => {},
    run: async () => {
      binding = a.id;
      try {
        const got = await controls.capture(window, () => (typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : []));
        return got ? bindCaptured(a.id, got) : '';
      } finally {
        binding = null;
      }
    },
  };
}

/** The second line of the CONTROLLER row's description: what AUTO found. */
function autoLine(): string {
  const found = controls.detected;
  if (found === null) return S.options.autoFollows;
  return found === 'generic' ? S.options.autoNoName : S.options.autoFound(found.toUpperCase());
}

/** Rows that need the imported ROM (not in dev-pack runs). */
const hasRom = (env: SettingsEnv) => !!env.data.rom;

export const SETTINGS: readonly Setting[] = [
  // GAME: the DS's own six, in the DS's order.
  dsOption('textSpeed', 'game', 'choice', 'platinum'),
  dsOption('sound', 'game', 'choice', 'platinum'),
  dsOption('battleScene', 'game', 'toggle', 'platinum'),
  dsOption('battleStyle', 'game', 'choice', 'platinum'),
  dsOption('buttonMode', 'game', 'choice', 'platinum'),
  dsOption('frame', 'game', 'stepper', 'platinum'),
  // Following Pokémon, how a stopped one stands, and talking to it. The game's own texts for these name the add-on by
  // an older name, and changing them would need everyone's ROM again: these are ours.
  dsOption('followers', 'game', 'toggle', 'followers', { description: (env) => (env.heartGold() ? S.options.followersAll : S.options.followersFew(hasRom(env))) }),
  dsOption('followerStyle', 'game', 'choice', 'followers'),
  dsOption('followerTalk', 'game', 'toggle', 'followers', { description: () => S.options.followerTalkText, disabled: needsHeartGold }),
  // The QoL additions that change what the game offers (OpenSinnoh, not Platinum; docs/decisions.md).
  dsOption('repelPrompt', 'game', 'toggle', 'additions'),
  dsOption('statView', 'game', 'toggle', 'additions'),
  dsOption('summaryRename', 'game', 'toggle', 'additions'),
  dsOption('dexNameSearch', 'game', 'toggle', 'additions'),
  dsOption('spiritombVendors', 'game', 'toggle', 'additions'),
  dsOption('objective', 'game', 'toggle', 'additions'),
  // The modern trade-evolution rule.
  dsOption('tradeEvolution', 'game', 'toggle', 'additions'),
  // The modern comforts, off until the player turns them on: HMs without teaching them, HM moves that can be forgotten, experience for catching and for all, a level cap.
  dsOption('fieldHms', 'game', 'toggle', 'additions'),
  dsOption('forgetHms', 'game', 'toggle', 'additions'),
  dsOption('catchExp', 'game', 'toggle', 'additions'),
  dsOption('expAll', 'game', 'toggle', 'additions'),
  dsOption('levelCap', 'game', 'toggle', 'additions'),
  // Naming keyboard: lowercase after the first capital.
  dsOption('autoLowercase', 'game', 'toggle', 'additions'),
  // Repeat play: NEW GAME offers to skip Rowan's intro once this device has finished it (OpenSinnoh, title/intro-skip.ts).
  {
    id: 'introSkip',
    group: 'additions',
    section: 'game',
    kind: 'toggle',
    storage: 'device',
    available: () => true,
    label: () => S.options.introSkip,
    description: () => S.options.introSkipText,
    values: onOff,
    get: () => (introSkipOn() ? 0 : 1),
    set: (_env, v) => {
      const err = setIntroSkip(v === 0);
      if (err) console.warn(`intro skip: the setting is not stored: ${err}`);
    },
  },
  // The way to the Cheats page (OpenSinnoh, not Platinum): what it changes is one save's.
  action('cheats', () => S.cheats.title, () => S.cheats.open, () => S.cheats.rowText, async (env) => {
    env.goTo('cheats');
    return '';
  }, { section: 'game', group: 'cheats', disabled: (env) => (env.cheats ? null : S.options.needsGame) }),
  // DEVICE: this device's zoom (`lantern-nds:zoom`): Auto, or a whole scale this window can show.
  {
    id: 'zoom',
    group: 'display',
    section: 'device',
    kind: 'stepper',
    storage: 'device',
    available: (env) => !!env.zoom,
    label: () => S.options.zoom,
    description: () => S.options.zoomText,
    values: (env) => env.zoom!.choices().map((z) => (z === 'auto' ? S.options.auto : zoomLabel(z))),
    get: (env) => env.zoom!.choices().indexOf(env.zoom!.get()),
    set: (env, v) => env.zoom!.set(env.zoom!.choices()[v]!),
  },
  // The field's 3D resolution (`lantern-nds:render-scale`): Auto caps phones at 2 device px per CSS px. Listed where it does something.
  {
    id: 'renderScale',
    group: 'display',
    section: 'device',
    kind: 'choice',
    storage: 'device',
    available: (env) => !!env.renderScale?.matters(),
    label: () => S.options.renderScale,
    description: () => S.options.renderScaleText,
    values: () => [S.options.auto, S.options.full],
    get: (env) => RENDER_SCALES.indexOf(env.renderScale!.get()),
    set: (env, v) => env.renderScale!.set(RENDER_SCALES[v]!),
  },
  // The visual style (`lantern-nds:visual-style`, visuals.ts): the DS look, or the enhanced visuals. Presentation only.
  {
    id: 'visualStyle',
    group: 'display',
    section: 'device',
    kind: 'choice',
    storage: 'device',
    available: (env) => !!env.visuals,
    label: () => S.options.visualStyle,
    description: (env) =>
      env.visuals!.eased()
        ? S.options.visualStyleEased
        : env.visuals!.get().style === 'cinematic' && env.visuals!.phone
          ? S.options.visualStyleHeavy
          : S.options.visualStyleText,
    values: () => S.options.styles,
    get: (env) => VISUAL_STYLES.indexOf(env.visuals!.get().style),
    set: (env, v) => env.visuals!.pick(VISUAL_STYLES[v]!),
  },
  // The menu style (`lantern-nds:menu-style`, menu-style.ts): the same menus in OpenSinnoh's own style. Presentation only.
  {
    id: 'menuStyle',
    section: 'device',
    group: 'display',
    kind: 'choice',
    storage: 'device',
    available: () => true,
    label: () => S.options.menus,
    description: () => (readMenuStyle() === 'modern' ? S.options.menusModern : S.options.menusOriginal),
    values: () => S.options.menuStyles,
    get: () => MENU_STYLES.indexOf(readMenuStyle()),
    set: (_env, v) => {
      const err = storeMenuStyle(MENU_STYLES[v]!);
      if (err) console.warn(`menus: the setting is kept for this visit only: ${err}`);
    },
  },
  // The angled camera (`lantern-nds:angled-camera`): outdoors only, the DS camera in caves, buildings and fog.
  {
    id: 'angledCamera',
    group: 'display',
    section: 'device',
    kind: 'toggle',
    storage: 'device',
    available: (env) => !!env.visuals,
    label: () => S.options.angledCamera,
    description: () => S.options.angledCameraText,
    values: onOff,
    get: (env) => (env.visuals!.get().angledCamera ? 0 : 1),
    set: (env, v) => env.visuals!.setAngled(v === 0),
  },
  // The room camera (`opensinnoh:room-camera`): in a wide window the view stops at a room's side walls.
  {
    id: 'roomCamera',
    group: 'display',
    section: 'device',
    kind: 'toggle',
    storage: 'device',
    available: (env) => !!env.visuals,
    label: () => S.options.roomCamera,
    description: () => S.options.roomCameraText,
    values: onOff,
    get: (env) => (env.visuals!.get().roomCamera ? 0 : 1),
    set: (env, v) => env.visuals!.setRoom(v === 0),
  },
  // Reduce motion (`lantern-nds:reduce-motion`, reduce-motion.ts): the system's setting, or always. Presentation only.
  {
    id: 'reduceMotion',
    group: 'display',
    section: 'device',
    kind: 'choice',
    storage: 'device',
    available: () => true,
    label: () => S.options.reduceMotion,
    description: () => S.options.reduceMotionText,
    values: () => S.options.motionModes,
    get: () => MOTION_MODES.indexOf(motionMode()),
    set: (_env, v) => {
      const err = chooseMotion(MOTION_MODES[v]!);
      if (err) console.warn(`motion: the setting is kept for this visit only: ${err}`);
    },
  },
  // Reduce flashing (`lantern-nds:reduce-flashing`, flashing.ts): follows reduce motion until chosen. Presentation only.
  {
    id: 'reduceFlashing',
    group: 'display',
    section: 'device',
    kind: 'toggle',
    storage: 'device',
    available: () => true,
    label: () => S.options.reduceFlashing,
    description: () => S.options.reduceFlashingText,
    values: onOff,
    get: () => (flashingOn() ? 0 : 1),
    set: (_env, v) => {
      const err = chooseFlashing(v === 0);
      if (err) console.warn(`flashing: the setting is kept for this visit only: ${err}`);
    },
  },
  // Page fullscreen: the browser's, so nothing is stored; a refusal is said in the description box.
  {
    id: 'fullscreen',
    group: 'display',
    section: 'device',
    kind: 'toggle',
    storage: 'none',
    available: (env) => !!env.fullscreen,
    label: () => S.options.fullscreen,
    description: () => S.options.fullscreenText,
    values: onOff,
    get: (env) => (env.fullscreen!.active() ? 0 : 1),
    set: (env) => void env.fullscreen!.run().catch((e: Error) => env.say(e.message)),
  },
  // The screen stays on while the game is played (`lantern-nds:phone`), where the browser can do that.
  {
    id: 'keepAwake',
    group: 'display',
    section: 'device',
    kind: 'toggle',
    storage: 'device',
    available: (env) => !!env.phone?.wakeLock,
    label: () => S.options.keepAwake,
    description: () => S.options.keepAwakeText,
    values: onOff,
    get: (env) => (env.phone!.get().keepAwake ? 0 : 1),
    set: (env, v) => env.phone!.set({ ...env.phone!.get(), keepAwake: v === 0 }),
  },
  // Photo mode, for a keyboard and a gamepad (the corner button's): over this screen, and back to it.
  {
    id: 'photo',
    group: 'display',
    section: 'device',
    kind: 'action',
    storage: 'none',
    available: (env) => !!env.photo,
    label: () => S.options.photo,
    description: () => S.options.photoText,
    values: () => [S.options.photoOpen],
    get: () => 0,
    set: () => {},
    disabled: (env) => (env.where === 'title' ? S.options.photoAtTitle : env.photo!.blocked()),
    run: (env) => env.photo!.open().then(() => ''),
  },
  // This device's volume and mute (WebAudio settings, `lantern-nds:audio`).
  {
    id: 'volume',
    group: 'sound',
    section: 'device',
    kind: 'slider',
    storage: 'device',
    available: (env) => !!env.audio,
    label: () => S.options.volume,
    description: () => S.options.volumeText,
    values: () => [],
    get: (env) => env.audio!.get().volume,
    set: (env, volume) => env.audio!.set({ ...env.audio!.get(), volume }),
    range: { min: 0, max: 100, step: 10 },
  },
  {
    id: 'mute',
    group: 'sound',
    section: 'device',
    kind: 'toggle',
    storage: 'device',
    available: (env) => !!env.audio,
    label: () => S.options.mute,
    description: () => S.options.muteText,
    values: onOff,
    get: (env) => (env.audio!.get().muted ? 0 : 1),
    set: (env, v) => env.audio!.set({ ...env.audio!.get(), muted: v === 0 }),
  },
  // The fast-forward speed (`lantern-nds:speed`).
  {
    id: 'speed',
    group: 'play',
    section: 'device',
    kind: 'choice',
    storage: 'device',
    available: (env) => !!env.speed,
    label: () => S.options.speed,
    description: speedText,
    values: (env) => env.speed!.choices().map((n) => `${n}x`),
    get: (env) => env.speed!.choices().indexOf(env.speed!.get()),
    set: (env, v) => env.speed!.set(env.speed!.choices()[v]!),
  },
  // The player's look in the field: Platinum's, or HeartGold's Ethan or Lyra (our texts, as the Followers').
  dsOption('character', 'device', 'choice', 'play', { description: () => S.options.characterText, values: () => S.options.characters, disabled: needsHeartGold }),
  // OpenSinnoh's own screens: light or dark by the system, or always one (`lantern-nds:theme`, @opensinnoh/ui).
  {
    id: 'theme',
    group: 'appearance',
    section: 'device',
    kind: 'choice',
    storage: 'device',
    available: () => true,
    label: () => S.options.theme,
    description: () => S.options.themeText,
    values: () => S.options.themes,
    get: () => THEMES.indexOf(themeMode()),
    set: (_env, v) => setThemeMode(THEMES[v]!),
  },
  // The frame of OpenSinnoh's own windows (`lantern-nds:ui-frame`, @opensinnoh/ui); the game's message box keeps FRAME.
  {
    id: 'uiFrame',
    group: 'appearance',
    section: 'device',
    kind: 'choice',
    storage: 'device',
    available: () => true,
    label: () => S.options.windows,
    description: () => S.options.windowsText,
    values: () => WINDOW_FRAMES.map((f) => S.options.frames[f]!),
    get: () => WINDOW_FRAMES.indexOf(frameMode()),
    set: (_env, v) => setFrameMode(WINDOW_FRAMES[v]!),
  },
  // The touch controls (this device, `lantern-nds:phone`): their size and how opaque they are.
  {
    id: 'controlSize',
    group: 'touch',
    section: 'device',
    kind: 'choice',
    storage: 'device',
    available: (env) => !!env.phone?.touch,
    label: () => S.options.controlSize,
    description: () => S.options.controlSizeText,
    values: () => CONTROL_SIZES.map((c) => c.label),
    get: (env) => env.phone!.get().size,
    set: (env, v) => env.phone!.set({ ...env.phone!.get(), size: v }),
  },
  {
    id: 'controlOpacity',
    group: 'touch',
    section: 'device',
    kind: 'slider',
    storage: 'device',
    available: (env) => !!env.phone?.touch,
    label: () => S.options.controlOpacity,
    description: () => S.options.controlOpacityText,
    values: () => [],
    get: (env) => env.phone!.get().opacity,
    set: (env, opacity) => env.phone!.set({ ...env.phone!.get(), opacity: Math.max(OPACITY_MIN, opacity) }),
    range: OPACITY_RANGE,
  },
  {
    id: 'haptics',
    group: 'touch',
    section: 'device',
    kind: 'toggle',
    storage: 'device',
    available: (env) => !!env.phone?.touch && env.phone.haptics,
    label: () => S.options.haptics,
    description: () => S.options.hapticsText,
    values: onOff,
    get: (env) => (env.phone!.get().haptics ? 0 : 1),
    set: (env, v) => env.phone!.set({ ...env.phone!.get(), haptics: v === 0 }),
  },
  // CONTROLS: running without B and the item wheel on a held Y (OpenSinnoh), then this device's keyboard and gamepad bindings (`lantern-nds:controls`, controls.ts).
  dsOption('autoRun', 'controls', 'toggle', 'play'),
  dsOption('itemWheel', 'controls', 'toggle', 'play'),
  ...ACTIONS.map(bindRow),
  {
    id: 'bindings',
    group: 'setup',
    section: 'controls',
    kind: 'action',
    storage: 'none',
    available: bindingsFolded,
    label: () => S.options.bindings,
    description: () => S.options.bindingsText,
    values: () => [S.options.bindingsShow],
    get: () => 0,
    set: () => {},
    run: async () => {
      bindingsListed = true;
      return '';
    },
  },
  {
    id: 'padLayout',
    group: 'setup',
    section: 'controls',
    kind: 'stepper',
    storage: 'device',
    available: (env) => !bindingsFolded(env),
    label: () => S.options.controller,
    description: () => S.options.controllerText(autoLine()),
    values: () => PAD_LAYOUTS.map((l) => l.toUpperCase()),
    get: () => PAD_LAYOUTS.indexOf(controls.bindings.layout),
    set: (_env, v) => void controls.setLayout(PAD_LAYOUTS[v]!),
  },
  {
    id: 'deadZone',
    group: 'setup',
    section: 'controls',
    kind: 'slider',
    storage: 'device',
    available: (env) => !bindingsFolded(env),
    label: () => S.options.deadZone,
    description: () => S.options.deadZoneText,
    values: () => [],
    get: () => controls.bindings.deadZone,
    set: (_env, v) => void controls.setDeadZone(v),
    range: { ...DEAD_ZONE_RANGE, step: 10 },
  },
  {
    id: 'resetControls',
    group: 'setup',
    section: 'controls',
    kind: 'action',
    storage: 'none',
    available: (env) => !bindingsFolded(env),
    label: () => S.options.resetControls,
    description: () => S.options.resetControlsText,
    values: () => [S.options.reset],
    get: () => 0,
    set: () => {},
    confirm: () => (controls.atDefaults ? null : S.options.resetControlsConfirm),
    run: async () => {
      const error = controls.reset();
      return error ? S.options.keptForVisit(S.options.controlsReset, error) : S.options.controlsReset;
    },
  },
  // DATA: the save file, the imported game, the optional HeartGold ROM (Johto and the followers' art), and the mods.
  action('exportSave', () => S.options.exportSave, () => S.options.export, () => S.options.exportSaveText, (env) => env.data.exportSave(), { group: 'saves' }),
  action('exportCart', () => S.options.exportCart, () => S.options.export, () => S.options.exportCartText, (env) => reasonOnSheet(env, S.options.exportRefused, () => env.data.exportCart!(showFacts(env))), { group: 'saves', available: (env) => env.data.exportCart !== null }),
  action(
    'importSave',
    () => S.options.importSave,
    () => S.options.chooseFile,
    (env) => (env.where === 'title' ? S.options.importSaveTitle : S.options.importSaveGame),
    (env) => reasonOnSheet(env, S.options.importRefused, () => env.data.importSave((q) => env.ask(q), showFacts(env), askLoss(env))),
    { group: 'saves' },
  ),
  // The suspend point (suspend.ts): the game is kept when the app is hidden; CONTINUE picks up there once.
  {
    id: 'suspend',
    group: 'saves',
    section: 'data',
    kind: 'toggle',
    storage: 'device',
    available: () => true,
    label: () => S.options.suspend,
    description: () => S.options.suspendText,
    values: onOff,
    get: () => (suspendOn() ? 0 : 1),
    set: (_env, v) => {
      const err = setSuspendOn(v === 0);
      if (err) console.warn(`suspend: the setting is not stored: ${err}`);
    },
  },
  action('install', () => S.options.install, () => S.options.installButton, () => S.options.installText, (env) => env.install!.run(), { group: 'app', available: (env) => !!env.install?.available() }),
  action(
    'update',
    () => S.options.update,
    () => S.options.restart,
    (env) => {
      const needs = env.update?.needs();
      return needs?.converts ? S.options.updateTextConverts(needs.roms) : needs?.roms.length ? S.options.updateTextRom : S.options.updateText;
    },
    async (env) => {
      await env.update!.apply();
      return S.options.restarting;
    },
    { group: 'app', available: (env) => !!env.update?.waiting(), confirm: (env) => {
      if (env.where !== 'game') return null;
      const { roms, converts } = env.update!.needs();
      return roms.length ? S.options.updateConfirmRom(roms) : converts ? S.options.updateConfirmConverts : S.options.updateConfirm;
    } },
  ),
  action('ownGame', () => S.options.ownGame, () => S.options.romPage, () => S.options.ownGameText, (env) => env.data.demo!.leave(), { group: 'gameData', available: (env) => !!env.data.demo }),
  action('storage', () => S.options.storage, () => S.options.keepData, (env) => env.data.rom!.storage.line(), (env) => env.data.rom!.storage.keep(), { group: 'gameData', available: hasRom }),
  action(
    'keptRom',
    () => S.options.keptRom,
    () => S.options.delete,
    (env) => S.options.keptRomText(env.data.rom!.kept.size()),
    (env) => env.data.rom!.kept.remove(),
    { group: 'gameData', available: hasRom, disabled: (env) => (env.data.rom!.kept.size() ? null : S.options.keptRomText(null)), danger: () => true, confirm: () => S.options.keptRomConfirm },
  ),
  action(
    'keptHeartGold',
    () => S.heartGoldCopy.row,
    () => S.options.delete,
    (env) => S.heartGoldCopy.rowText(env.data.rom!.keptHeartGold.size()),
    (env) => env.data.rom!.keptHeartGold.remove(),
    { group: 'gameData', available: (env) => !!env.data.rom && (!!env.data.rom.addon || !!env.data.rom.keptHeartGold.size()), disabled: (env) => (env.data.rom!.keptHeartGold.size() ? null : S.heartGoldCopy.rowText(null)), danger: () => true, confirm: () => S.heartGoldCopy.confirm },
  ),
  action('reimport', () => S.options.reimport, () => S.options.chooseRom, () => S.options.reimportText, (env) => env.data.rom!.reimport(), { group: 'gameData', available: hasRom }),
  action(
    'addon',
    () => S.options.addon,
    (env) => (env.data.rom!.addon ? S.options.remove : S.options.add),
    (env) => (env.data.rom!.addon ? S.options.addonOn(env.data.mods.list().some((m) => m.id === JOHTO && m.on)) : env.data.rom!.keptHeartGold.size() ? S.heartGoldCopy.addText : S.options.addonOff),
    async (env) => {
      const rom = env.data.rom!;
      if (!rom.addon) return rom.addAddon();
      const { mods, save } = await rom.addonHolds();
      return (await env.ask(S.options.addonConfirm(S.mods.list(mods), mods.length > 1, save))) ? rom.removeAddon() : '';
    },
    { group: 'gameData', available: hasRom, danger: (env) => !!env.data.rom!.addon },
  ),
  action(
    'deleteRom',
    () => S.options.deleteRom,
    () => S.options.delete,
    () => S.options.deleteRomText,
    (env) => env.data.rom!.remove(),
    { group: 'gameData', available: hasRom, danger: () => true, confirm: () => S.options.deleteRomConfirm },
  ),
  // PRIVACY: anonymous error reports (`lantern-nds:error-reports`).
  {
    id: 'reports',
    section: 'privacy',
    kind: 'toggle',
    storage: 'device',
    available: (env) => !!env.reports,
    label: () => S.options.reports,
    description: () => S.options.reportsText,
    values: onOff,
    get: (env) => (env.reports!.get() ? 0 : 1),
    set: (env, v) => env.reports!.set(v === 0),
  },
  // A word of its own: reports without links, or links without reports (`lantern-nds:linked-visits`).
  {
    id: 'links',
    section: 'privacy',
    kind: 'toggle',
    storage: 'device',
    available: (env) => !!env.links,
    label: () => S.options.links,
    description: () => S.options.linksText,
    values: onOff,
    get: (env) => (env.links!.get() ? 0 : 1),
    set: (env, v) => env.links!.set(v === 0),
  },
  // Where to tell the developer what went wrong (links.ts), as on the crash screen.
  action('contact', () => S.options.contact, () => S.options.contactOpen, () => S.options.contactText, async (env) => {
    const places = [['Discord', DISCORD], ['GitHub', ISSUES]] as const;
    const picked = await env.choose(S.options.contact, S.options.contactText, places.map(([label]) => ({ label })), { icon: 'shield' });
    return picked === null ? '' : S.options.contactDone(openPage(places[picked]![1]), places[picked]![1]);
  }, { section: 'privacy', available: (env) => !!env.reports }),
];

/** Why a file cannot be used or made takes more than the help line's room: a sheet with the whole reason. */
async function reasonOnSheet(env: SettingsEnv, title: string, run: () => Promise<string>): Promise<string> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof DialogRefused) throw e;
    await env.choose(title, (e as Error).message, [{ label: S.options.ok }], { icon: 'file' });
    return '';
  }
}
const showFacts = (env: SettingsEnv): ShowFacts => (title, text, actions, facts) => env.choose(title, text, actions.map((label) => ({ label })), { icon: 'file', facts });
/** The question before a save loses something (`AskLoss`), in OPTIONS' own dialog. */
const askLoss =
  (env: SettingsEnv): AskLoss =>
  (q) =>
    env.ask(q, true);

/** A row per mod that comes with OpenSinnoh, always in one order: a switch, which asks first, with what the adventure is under its name. */
function adventureSettings(env: SettingsEnv, toggle: (e: SettingsEnv, id: string) => Promise<string>, fixed: (e: SettingsEnv) => string | null): Setting[] {
  const ours = env.data.mods.list().filter((m) => m.source === 'bundled').sort((a, b) => (a.id < b.id ? -1 : 1));
  return ours.map((mod) =>
    action(`mod/${mod.id}`, () => mod.name, () => '', () => S.options.adventureText(mod.version), (e) => toggle(e, mod.id), {
      group: 'adventures',
      kind: 'toggle',
      values: () => [S.options.on, S.options.off],
      get: (e) => (e.data.mods.list().find((m) => m.id === mod.id)!.on ? 0 : 1),
      told: () => S.options.adventures[mod.id] ?? mod.description ?? '',
      available: () => !mod.hidden || mod.on,
      disabled: (e) => (mod.needs[0] ? S.options.modNeeds(mod.needs[0]) : fixed(e)),
    }),
  );
}

/**
 * The rows after the fixed ones: the adventures that come with OpenSinnoh, then the player's own mods: installing one
 * from a .zip (and a folder, where the browser picks one), then
 * per mod its row (`mod/<id>`: a tap id splits on colons) with its origin, version, author and what it adds. A dev server's with only
 * turning it on or off to do is a switch, which asks first. Any other says ON or OFF beside MANAGE, which opens a sheet of
 * what can be done with it (TURN ON/OFF; MOVE UP and MOVE DOWN while another of them is on, which stand in load order; REMOVE
 * for an installed one) and says what it changes that another mod changes too. At the title the same rows change only which mods are on (`DataActions`); dev
 * packs, whose mods the page's address names, are changed in a game only. A mod that needs an add-on this game lacks
 * is muted and says which and how to add it: one of ours or a dev server's does nothing, an installed one's sheet only
 * removes it.
 */
function modSettings(env: SettingsEnv): Setting[] {
  const now = (e: SettingsEnv, id: string) => e.data.mods.list().find((m) => m.id === id)!;
  const install: Setting[] = [
    action('installMod', () => S.options.installMod, () => S.options.chooseZip, () => S.options.installModText, (e) => e.data.mods.install('zip', askLoss(e)), { group: 'mods' }),
    action('installModFolder', () => S.options.installFolder, () => S.options.chooseFolder, () => S.options.installFolderText, (e) => e.data.mods.install('folder', askLoss(e)), {
      group: 'mods',
      available: (e) => e.data.mods.folders,
    }),
  ];
  /** Turning the mod on or off, after its question. */
  const toggle = async (e: SettingsEnv, id: string) => {
    const on = now(e, id).on;
    const question = e.where === 'title' ? (on ? S.options.modConfirmOffTitle : S.options.modConfirmOnTitle) : on ? S.options.modConfirmOff : S.options.modConfirmOn;
    return (await e.ask(question)) ? e.data.mods.set(id, !on, askLoss(e)) : '';
  };
  const move = (up: boolean) => async (e: SettingsEnv, id: string) =>
    (await e.ask(e.where === 'title' ? S.options.modConfirmMoveTitle : S.options.modConfirmMove)) ? e.data.mods.move(id, up, askLoss(e)) : '';
  /** Removing it, after a question that says when a save of the player's still wants it. */
  const remove = async (e: SettingsEnv, id: string) => {
    const { name, on } = now(e, id);
    const saved = on ? null : await e.data.mods.savedWith(id);
    const question = saved ? S.options.removeModConfirmSaved(name, saved === 'earlier') : on && e.where === 'title' ? S.options.removeModConfirmTitle(name) : S.options.removeModConfirm(name, on);
    return (await e.ask(question, true)) ? e.data.mods.remove(id, askLoss(e)) : '';
  };
  const fixed = (e: SettingsEnv) => (e.where === 'title' && !e.data.mods.atTitle ? S.options.modTitle : null);
  const rows = [...adventureSettings(env, toggle, fixed), ...install];
  for (const mod of env.data.mods.list()) {
    if (mod.source === 'bundled') continue;
    const line = () => S.options.modLine(mod.version, mod.author, mod.source as 'installed' | 'dev', mod.description);
    const state = (e: SettingsEnv) => {
      const { on, order } = now(e, mod.id);
      return !on ? S.options.off : order && order.of > 1 ? S.options.onAt(order.at, order.of) : S.options.on;
    };
    const needs = mod.needs[0] ? S.options.modNeeds(mod.needs[0]) : null;
    const installed = mod.source === 'installed';
    const inOrder = !!mod.order && mod.order.of > 1 && !fixed(env);
    const manage = async (e: SettingsEnv) => {
      const { on, order, also } = now(e, mod.id);
      const actions: { label: string; danger?: boolean; run(e: SettingsEnv, id: string): Promise<string> }[] = [
        ...(!needs && !fixed(e) ? [{ label: on ? S.options.turnOff : S.options.turnOn, run: toggle }] : []),
        ...(inOrder && order!.up ? [{ label: S.options.moveUp, run: move(true) }] : []),
        ...(inOrder && order!.down ? [{ label: S.options.moveDown, run: move(false) }] : []),
        ...(installed ? [{ label: S.options.remove, danger: true, run: remove }] : []),
      ];
      const text = [line(), ...(needs ? [needs.replace(/\s*\n\s*/g, ' ')] : []), ...(inOrder ? [S.options.modOrder(order!.at, order!.of, order!.up || order!.down)] : []), ...(also ?? [])].join(' ');
      const picked = await e.choose(mod.name, text, actions);
      return picked === null ? '' : actions[picked]!.run(e, mod.id);
    };
    const switched: Partial<Setting> = { kind: 'toggle', values: () => [S.options.on, S.options.off], get: (e) => (now(e, mod.id).on ? 0 : 1) };
    const managed = installed || inOrder;
    rows.push(
      action(`mod/${mod.id}`, () => mod.name, () => S.options.manage, line, managed ? manage : (e) => toggle(e, mod.id), {
        group: 'mods',
        ...(managed ? { state } : switched),
        // An installed one that is on is turned off before it is removed, so where the title cannot do that the row does nothing.
        disabled: (e) => (installed ? (now(e, mod.id).on ? fixed(e) : null) : (needs ?? fixed(e))),
        ...(installed ? { muted: () => needs } : {}),
      }),
    );
  }
  return rows;
}

/** A row for each save that something took the place of (save-copy.ts), the last one first. */
function earlierSettings(env: SettingsEnv): Setting[] {
  return env.data.earlier.map(({ save, restore }, i) =>
    action(
      i === 0 ? 'earlierSave' : `earlierSave/${i + 1}`,
      () => S.modSaves.row(i + 1),
      () => S.modSaves.restore,
      () => (save ? S.modSaves.rowText(save.player, save.when, save.mods) : S.modSaves.rowUnreadable),
      () => restore(),
      { group: 'saves', confirm: () => (save ? S.modSaves.confirm(save.player, save.when, save.mods) : S.modSaves.confirmUnreadable) },
    ),
  );
}

/** Every setting this run has: the earlier saves under the save's rows, the mods last in DATA (both change as the game is played). */
export function allSettings(env: SettingsEnv): Setting[] {
  const saves = SETTINGS.findIndex((s) => s.id === 'suspend');
  const after = SETTINGS.findIndex((s) => s.section === 'privacy');
  return [...SETTINGS.slice(0, saves), ...earlierSettings(env), ...SETTINGS.slice(saves, after), ...modSettings(env), ...SETTINGS.slice(after)];
}

/** The sections this run has settings for, each with its settings in order; on a touch screen DEVICE starts with the touch controls. */
export function pages(env: SettingsEnv, all: readonly Setting[] = allSettings(env)): { section: (typeof SECTIONS)[number]; settings: Setting[] }[] {
  const touch = (s: Setting) => !!env.phone?.touch && s.group === 'touch';
  const settings = [...all.filter(touch), ...all.filter((s) => !touch(s))];
  return SECTIONS.map((section) => ({ section, settings: settings.filter((s) => s.section === section.id && s.available(env)) })).filter((p) => p.settings.length);
}

/** A page's rows under their headings, in page order, with a line under a heading that has one; '' is none (a page of one row needs no heading). */
export function grouped(settings: readonly Setting[]): { label: string; note: string; settings: Setting[] }[] {
  const out: { id: GroupId | undefined; label: string; note: string; settings: Setting[] }[] = [];
  for (const s of settings) {
    const last = out.at(-1);
    if (last && (s.group === undefined || s.group === last.id)) last.settings.push(s);
    else out.push({ id: s.group, label: s.group ? S.options.groups[s.group] : '', note: s.group === 'adventures' ? S.options.adventuresNote : '', settings: [s] });
  }
  return out;
}

/** One step of a setting: choices wrap, a slider stops at its ends; an action only runs on A. */
export function stepSetting(env: SettingsEnv, s: Setting, delta: 1 | -1): void {
  if (s.run) return;
  if (s.disabled?.(env)) return;
  if (s.step) return s.step(env, delta);
  const v = s.get(env);
  if (s.kind === 'slider') {
    const r = s.range!;
    const next = Math.min(r.max, Math.max(r.min, v + delta * r.step));
    if (next !== v) s.set(env, next);
    return;
  }
  const n = s.values(env).length;
  s.set(env, (v + delta + n) % n);
}
