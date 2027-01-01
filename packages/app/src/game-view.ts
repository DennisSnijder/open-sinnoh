/**
 * The game screen: canvases placed by the layout, the 30 Hz loop, the replay bridge, and the saves and packs. The input
 * sources are in input-wiring.ts, Options' DATA in data-actions.ts.
 */
import { DEFAULT_CLOCK, nsOf, PackError, type Button, type ClockTime } from '@opensinnoh/core';
import { baseNs, CONTRACTS_VERSION, DEFAULT_DEVICE_OPTIONS, HGSS_PLAYER_SPRITES, newGameRecord, PANEL_HEIGHT, PANEL_WIDTH, type DeviceOptions, type GameState, type InputFrame, type SaveEnvelope } from '@opensinnoh/contracts';
import { checkSave, NewerSaveError, PackMismatchError, recordsPassed, SaveError, saveFromJson, saveToJson, TEXT_FRAME_DELAY, trustPack, type Game, type NewGameOptions, type PackChange, type TextSpeedOption } from '@opensinnoh/game';
import { checkNewGame, randomSeed, readNewGame, storeNewGame } from './new-game.ts';
import { scoped } from './game-scope.ts';
import { forget, readStored, store } from './device-store.ts';
import { createSession, warmBattleEngine, type Session } from './boot.ts';
import { easeSteps, parseEnhanced, setEnhancedVisuals, setPhotoMode, setRoomCamera, visualStyleConfig, type EnhancedConfig, type PhotoMode } from '@opensinnoh/render';
import { readVisuals, storeVisuals, VISUAL_STYLES, visualStyleChosen, type Visuals } from './visuals.ts';
import { MENU_STYLES, menuStyleChosen, readMenuStyle, storeMenuStyle } from './menu-style.ts';
import { createBridge, type AppBridge } from './bridge.ts';
import type { ReplayRecorder } from './recorder.ts';
import { openFileDialog } from './file-dialog.ts';
import { controls, gamepadFastForward, gamepadPoketch, InputState, onPadGesture, pollGamepads } from './input.ts';
import { computeLayout, easedPixelRatio, readRenderScale, RENDER_SCALES, renderPixelRatio, cardCorner, storeRenderScale, type Insets, type Layout, type Rect, type RenderScale } from './layout.ts';
import { createDataActions } from './data-actions.ts';
import { wireInputs } from './input-wiring.ts';
import { newLoopStats, startLoop, TICK_HZ, type LoopStats } from './loop.ts';
import { CONTROL_SIZES, fullscreenSupported, hapticsSupported, readPhone, ScreenAwake, standalone, storePhone, wakeLockSupported, type PhoneSettings } from './phone.ts';
import { applyUpdate, canInstall, persistQuietly, promptInstall, updateWaiting } from './platform.ts';
import { updateNeeds } from './update-roms.ts';
import { isChunkError, loadChunk } from './chunk.ts';
import { savedGameMessage, saveWriteMessage } from './save-errors.ts';
import { agreeToLoss, COPY_SLOTS, createSaveCopy } from './save-copy.ts';
import { RoomySaveStore } from './save-room.ts';
import { guardPlay, reopen } from './leave-guard.ts';
import { askCalmly, askLeave, askOver, askRetry } from './save-retry.ts';
import { setKnownMods } from './mods-on.ts';
import { beforeTaken } from './one-tab.ts';
import { setPlaying } from './update-toast.ts';
import { icon } from '@opensinnoh/ui';
import { splashDone, splashPhase } from './splash.ts';
import { FAST_SPEEDS, FastForward, readFastSpeed, storeFastSpeed, type FastSpeed } from './speed.ts';
import { devProblems, type PackSource } from './pack-source.ts';
import { parseAt, startAtSave } from './dev-start.ts';
import { AutoQuality, DS_SLOW_MS, qualityOf, readQuality, storedStage, storeQuality } from './auto-quality.ts';
import { clearsWhenWritten } from './canvas-writes.ts';
import { bottomFrame, drawPanel, type DsFrame } from './panel.ts';
import { frontierFrame } from './frontier-scene.ts';
import { cheatNames } from './ui/cheats.ts';
import { mountUi, scriptBusy, type InGameUi } from './ui/index.ts';
import type { PhotoScreen } from './photo/photo-screen.ts';
import type { AppSettings } from './ui/settings.ts';
import { MESSAGE } from './ui/evolution.ts';
import { PixelFont } from './ui/pixel-font.ts';
import { MapPopupLayer, mapPopupScale } from './map-popup.ts';
import { CardStrings } from './battle/strings.ts';
import { mountBattle, type BattleSceneInfo } from './battle/index.ts';
import { createDevice, OPENSINNOH_OPTIONS } from './ui/options.ts';
import { savedOptions } from './ui/options-store.ts';
import { otherAdventure, readPoint, readSave, SAVE_SLOT, SAVES_DB, SUSPEND_SLOT } from './saved-game.ts';
import { createSuspend, suspendOn, type LeftIn } from './suspend.ts';
import type { LookPreview } from './look-preview.ts';
import { showTitle, type ContinueInfo } from './title/index.ts';
import { isLookQuestion, PREVIEW_ZONE, type LookDeps } from './title/look-questions.ts';
import { hasBriefcase, StarterScene } from './starter/index.ts';
import { openAudio, type WebAudio } from './audio.ts';
import { crash, GraphicsLostError } from './telemetry/crash.ts';
import { watchGame } from './telemetry/game.ts';
import { watchPerf } from './telemetry/perf.ts';
import { allowLinks, feature, track } from './telemetry/analytics.ts';
import { linkId } from './telemetry/link.ts';
import { lastSavedBucket, playTimeBucket, playWatcher, saveProps } from './telemetry/progress.ts';
import { mountPerfHud } from './debug/perf.ts';
import { captureError, reportsEnabled, setReportsEnabled, setTag } from './telemetry/index.ts';
import { reportsAnswered } from './telemetry/settings.ts';
import { Stayed } from './title/menu.ts';
import { readAnswered, storeAnswered, type SetupQuestion } from './title/setup.ts';
import { fieldScale, readZoom, stepZoom, storeZoom, zoomChoices, zoomLabel, type Zoom } from './zoom.ts';
import { rememberChecked, wasChecked } from './checked-import.ts';
import { CHECKED_KEY, modsThatMayFail } from './mod-recheck.ts';
import { modsThatLoad, modsToAsk, modsToOpen } from './mods-start.ts';
import { keepOff } from './mods-store.ts';
import { VERSIONS } from './import-kind.ts';
import { S } from './strings/index.ts';

declare global {
  interface Window {
    openSinnohGame?: AppBridge;
    /** Debug/test handle (always present once the game is mounted). */
    openSinnohApp?: { lastInput: InputFrame | null; ticks: number; layout: Layout; overlayFrame(): DsFrame; game: Game; sceneLoading(): boolean; ui: InGameUi; battleScene(): BattleSceneInfo; audio: WebAudio; zoom(): { setting: Zoom; scale: number }; renderScale(): { setting: RenderScale; pixelRatio: number }; loop: LoopStats; hold(): { holding: boolean; ms: number; reason: string }; speed(): { fast: number; latched: boolean; active: boolean; speed: number }; tileAt(x: number, y: number): { x: number; z: number } | null; qualityFrame(ms: number): void; packsChanged(pack: string): void; photo(): PhotoMode | null };
  }
}

export interface GameOptions {
  replay: boolean;
  /** The game clock in normal play (the device's); undefined in replay mode (the game's frozen clock). */
  clock?: () => ClockTime;
  /** Show the title screen and main menu first (never in replay mode). */
  title: boolean;
  /**
   * OPTIONS > DATA's imported-game actions; null in fixture mode (no re-import/delete). `reimport` goes to the ROM
   * page (the crash screen's button); `importRom` imports the chosen file (`addon`: the HGSS follower add-on) and
   * offers Start playing when it is done (the ROM page's session); `addAddon` is the setup's ADD HEARTGOLD; `addon` is the add-on's ROM name, or null when none;
   * `keptRom`: the size of the Platinum ROM kept on this device (kept-rom.ts), or null, which `forgetRom` deletes;
   * `keptHeartGold` and `forgetHeartGold`: the same for HeartGold's, which `convertHeartGold` imports again.
   * `heartGoldGone`: the add-on was here and an update asks for it again (johto.ts); `goWithoutHeartGold` stops the title saying so.
   */
  imported: { keptRom: number | null; forgetRom(): Promise<void>; keptHeartGold: number | null; forgetHeartGold(): Promise<void>; convertHeartGold(): void; reimport(): void; importRom(file: File, addon: boolean): void; remove(): Promise<void>; addon: string | null; removeAddon(): Promise<void>; addAddon(file: File): void; heartGoldGone: boolean; goWithoutHeartGold(): void } | null;
  /** The demo (main.ts `?demo`): OPTIONS > DATA's way to the ROM page, for the player's own game. */
  demo?: { leave(): void };
  /** Dev packs' `?at=` (`zone,x,z[,facing]`): the new game starts at this tile (dev-start.ts); never with the title or a replay. */
  at?: string;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** The longest the loop holds the game for the battle's art before it stops with an error. */
const HOLD_LIMIT_MS = 5000;
/** How long the game waits for a lost WebGL context to come back (a browser that restores it does so in a second or two). */
const GRAPHICS_LIMIT_MS = 5000;
/**
 * The longest the loop holds the game on a map load's black for the scene in view before it stops with an error (well
 * past a slow phone's cold start, or a machine busy with parallel browser tests).
 */
const REVEAL_LIMIT_MS = 120_000;
/** A photo's longer side, px (or the screen's own, where that is more). */
const PHOTO_LONG_SIDE = 2560;
/** localStorage, until that start: the page opens again to go on with the save, with the mods CONTINUE asked about on. */
const GO_ON_KEY = 'opensinnoh:go-on';
/** DS px to a tile. */
const TILE = 16;
/** A touch on the controls keeps them solid this long, even in a cut-scene that takes no input. */
const CONTROLS_WAKE_MS = 2000;
/** The touch controls hidden for a keyboard or a pad come back this long after a finger lifts: its tap's click comes first. */
const TOUCH_BACK_MS = 100;

function place(el: HTMLElement, r: Rect): void {
  el.style.left = `${r.x}px`;
  el.style.top = `${r.y}px`;
  el.style.width = `${r.width}px`;
  el.style.height = `${r.height}px`;
}

/**
 * The title and its DS screens in the area the field takes: above the portrait controls strip, the whole view in
 * landscape with its windows kept between the control columns (the `--sa*` and `--room-*` its CSS pads by).
 */
function placeTitle(el: HTMLElement, l: Layout): void {
  place(el, l.main);
  const vars: [string, number][] = l.controls ? [['--notch-left', l.safe.x], ['--sal', l.room.left], ['--sar', l.room.right], ['--sab', l.room.bottom], ['--room-top', l.safe.y], ['--room-right', l.room.right], ['--room-bottom', l.room.bottom], ['--room-left', l.room.left]] : [];
  for (const name of ['--notch-left', '--sal', '--sar', '--sab', '--room-top', '--room-right', '--room-bottom', '--room-left']) el.style.removeProperty(name);
  for (const [name, px] of vars) el.style.setProperty(name, `${px}px`);
  // The same word as the in-game layer's (ui/index.ts), for the Options page both show.
  el.dataset.controls = l.controls && l.mode === 'landscape' ? 'side' : l.controls ? 'strip' : 'none';
}

/** The safe-area insets as CSS resolves them, read off a probe padded with `env(safe-area-inset-*)`. */
function safeAreaInsets(probe: HTMLElement): Insets {
  const cs = getComputedStyle(probe);
  return { top: parseFloat(cs.paddingTop), right: parseFloat(cs.paddingRight), bottom: parseFloat(cs.paddingBottom), left: parseFloat(cs.paddingLeft) };
}

export async function mountGame(source: PackSource, opts: GameOptions): Promise<void> {
  splashPhase('graphics');
  const root = $('game');
  const mainCanvas = $<HTMLCanvasElement>('main-canvas');
  const overlay = $<HTMLCanvasElement>('overlay-canvas');
  const battleCanvas = $<HTMLCanvasElement>('battle-canvas');
  const panel = $<HTMLCanvasElement>('panel-canvas');
  const dpad = $('dpad');
  const buttons = $('buttons');
  const selectPill = $('select-pill');
  const startPill = $('start-pill');
  const controlStrip = $('control-strip');
  const controlBoxes = [dpad, buttons, selectPill, startPill];
  for (const d of ['up', 'down', 'left', 'right'] as const) dpad.querySelector(`[data-button="${d}"] .arrow`)!.replaceChildren(icon(d, 32));
  const insetProbe = $('safe-area-probe');
  const overlayCtx = overlay.getContext('2d')!;
  const clearOverlay = clearsWhenWritten(overlayCtx);
  const panelCtx = panel.getContext('2d')!;

  const input = new InputState();
  /** This game's save slot (the demo's saves are its own). */
  const saveSlot = scoped(SAVE_SLOT, source.scope);
  let mods: readonly string[] = source.initialMods;
  /** Why the stored new-game settings were not used (shown as a notice), or ''. */
  let newGameProblem = '';
  const storedNewGame = (fontChars: string): NewGameOptions | undefined => {
    newGameProblem = '';
    try {
      const stored = readNewGame(source.scope);
      return stored === null ? undefined : checkNewGame(stored, fontChars);
    } catch (e) {
      newGameProblem = S.game.namesUnused((e as Error).message);
      return undefined;
    }
  };
  const saves = new RoomySaveStore(SAVES_DB);
  // The suspend point (suspend.ts): kept when the page hides, outside the title; never in replays.
  const suspendSlot = scoped(SUSPEND_SLOT, source.scope);
  const copy = createSaveCopy({ store: saves, slots: COPY_SLOTS.map((slot) => scoped(slot, source.scope)), saveSlot, suspendSlot });
  /** The save as CONTINUE would load it (`checkSave`, migrated) and what its mods lose; throws when it would not load. */
  const fits = (save: unknown) => checkSave(save, session.game.registries, session.game.loadOrder, session.game.labels);
  const loadable = (save: unknown) => fits(save).env;
  const suspend = createSuspend({ game: () => session.game, store: saves, on: () => !opts.replay && !quitting && !resetKept && suspendOn(), slot: suspendSlot, busy: () => (session.game.inBattle() ? 'battle' : session.game.scripts.running() ? 'scene' : null), check: (point) => void loadable(point), aside: (point) => copy.aside(point) });
  /** Every mod's name, by id (`refreshKnownMods`). */
  let modNames: ReadonlyMap<string, string> = new Map();
  /** The bundled adventures that are on, for the reports and the counts; never another mod. */
  let adventures = 'none';
  /** The mods that are on, for the crash screen, a failed start and the reports (mods-on.ts). */
  const refreshKnownMods = async () => {
    const all = await source.mods();
    modNames = new Map(all.map((m) => [m.id, m.name]));
    setKnownMods(all.map((m) => ({ id: m.id, name: m.name, bundled: m.source === 'bundled', on: mods.includes(m.id) })), source.remember ? source.scope : undefined);
    // Never which: a mod that does not come with OpenSinnoh is the player's own.
    setTag('mods', mods.length ? 'yes' : 'no');
    adventures = all.filter((m) => m.source === 'bundled' && mods.includes(m.id)).map((m) => m.id).join(',') || 'none';
    setTag('mods.bundled', adventures);
  };
  /** The player's line for their save that did not open; the reason goes to the console, and one that is no mod's or newer version's to the error reports. */
  const unopened = (e: unknown): string => {
    const line = savedGameMessage(e, modNames);
    console.error(`the save did not open: ${(e as Error).message}`);
    if (!(e instanceof PackMismatchError || e instanceof NewerSaveError)) captureError(e, 'load');
    return line;
  };
  /** Whether the title goes on with the save `json`, asked when what mods kept in it would be left out; throws the player's line when these mods cannot take it. */
  const agreed = (json: string) => {
    let change: PackChange;
    try {
      ({ change } = fits(saveFromJson(json)));
    } catch (e) {
      throw new Error(unopened(e), { cause: e });
    }
    return agreeToLoss({ change, json, packs: session.game.loadOrder.map((p) => `${p.id}@${p.version}`), copy, names: modNames, ask: askOver });
  };
  /** A point that was not written: a full device is the browser's; one that would not load is ours. */
  const notKept = (e: Error) => {
    console.error(`suspend: not kept (${e.message})`);
    if (e instanceof SaveError) captureError(e, 'suspend');
  };
  /**
   * Writes the game's save. Only the player's word (`asked`: SAVE, a script's save question) replaces another adventure's
   * save: the credits' save of a game that was never saved goes to the suspend slot beside it, where CONTINUE finds it.
   */
  const writeSave = async (save: SaveEnvelope, asked: boolean): Promise<void> => {
    const before = asked ? undefined : await saves.get(saveSlot);
    if (before !== undefined && otherAdventure(before, saveToJson(save))) await saves.put(suspendSlot, save);
    // A save this one does not go on from is kept first; with no room for it the game is saved all the same, and it is said.
    else if (!(await copy.replace(save))) ui!.notice(S.modSaves.savedNoCopy);
    refreshCopies().catch((e: Error) => console.error(`the earlier saves were not read again: ${e.message}`));
    if (session.game.resetSave() === save) resetKept = true;
    if (asked) void persistQuietly();
  };
  /** The save a reset goes back to the title with is written: the suspend point, an older moment now, is not. */
  let resetKept = false;
  // The device: stored options and the save slot the start menu's SAVE writes (a failed write is shown).
  let ui: InGameUi | null = null;
  const device = createDevice({
    log: () => session.game.log,
    write: (save, from) => writeSave(save, from !== 'clear'),
    failed: (message) => (ui ? ui.notice(message) : console.error(message)),
    touch: matchMedia('(pointer: coarse)').matches,
    // A replay, and the game it is recorded from, saves in the same number of ticks whatever the disk does.
    waits: () => !opts.replay && !(import.meta.env.DEV && recorder),
  });
  // Replays play as the DS does: the OpenSinnoh additions (some on for players) take the contract default, in memory only.
  if (opts.replay) for (const key of OPENSINNOH_OPTIONS) device.options()[key] = DEFAULT_DEVICE_OPTIONS[key];
  /** Notices from before the UI is up (no sound, a mod app's sandbox that did not load while the game opened). */
  const earlyNotices: string[] = [];
  const tell = (text: string) => (ui ? ui.notice(text) : void earlyNotices.push(text));
  // The synth: the game sends it what to play (output only). The device clock picks day or night music.
  const audio = openAudio(source.assets, {
    silent: (why) => tell(why === 'failed' ? S.game.soundFailed : S.game.soundUnsupported),
    // The music that is on is sent again.
    back: () => (session.game.audioOutput = audio),
  });
  const attachAudio = (s: Session) => {
    audio.bind(s.game.registries, s.game.log);
    s.game.audioOutput = audio;
  };
  /** The dev recorder (recorder.ts, dev builds only); null in production. */
  let recorder: ReplayRecorder | null = null;
  let startingRecording = false;
  // A recording runs on the replay's frozen clock, set before the reset creates the new state (its startDate).
  const sessionClock = import.meta.env.DEV && opts.clock ? () => (startingRecording || (recorder && !recorder.stopped) ? DEFAULT_CLOCK : opts.clock!()) : opts.clock;
  const open = async (withMods: readonly string[], seed: number) => {
    const s = await createSession(await source.load(withMods), source.assets, mainCanvas, seed, storedNewGame, device, sessionClock, (app, e, saved) => {
      console.error(`mod Pokétch app ${app.id} is off:`, e);
      const text = (saved ? S.mods.appOff : S.mods.appStopped)(app.name, e.message);
      if (ui) ui.notice(text);
      else earlyNotices.push(text);
    });
    // Replays print at the default speed; the player's stored text speed applies otherwise.
    if (!opts.replay) s.game.textSpeed = device.options().textSpeed as TextSpeedOption;
    return s;
  };
  /** Why remembered mods were left off, or may not work after an update (shown as a notice), or ''. */
  let modsProblem = '';
  // An update removed the HeartGold import: the title says it is needed for as long as something waits for it.
  const heartGoldGone = opts.imported?.heartGoldGone ?? false;
  const start = source.remember ? await modsToOpen(source, mods, import.meta.env.VITE_OPENSINNOH_RELEASE) : null;
  if (start) {
    mods = start.mods;
    // Before they are tried: "Start without mods" turns off what the list holds.
    start.opened(mods);
    const lacking = start.lacking.filter((m) => source.initialMods.includes(m.id));
    if (lacking.length && !(heartGoldGone && opts.title)) modsProblem = S.mods.leftOffAddon(S.mods.list(lacking.map((m) => m.name)), lacking.length > 1, lacking[0]!.needs[0]!.id);
  }
  await refreshKnownMods();
  if (source.imported && wasChecked(source.imported.key, import.meta.url)) trustPack(source.imported.pack);
  let session: Session;
  try {
    session = await open(mods, opts.replay ? 1 : randomSeed());
  } catch (e) {
    // A remembered mod that no longer loads (an update of OpenSinnoh, two mods that clash) would stop the game from ever
    // opening: it opens with those that do load, and says which failed and why. Those wait.
    if (!(e instanceof PackError) || !mods.length || !start) throw e;
    const { kept, problem } = await modsThatLoad(source, mods);
    modsProblem = [modsProblem, problem].filter(Boolean).join(' ');
    mods = kept;
    await refreshKnownMods();
    session = await open(mods, opts.replay ? 1 : randomSeed());
  }
  if (source.imported && !wasChecked(source.imported.key, import.meta.url) && recordsPassed(source.imported.pack, session.game.registries)) rememberChecked(source.imported.key, import.meta.url);
  /** The mods that waited and are on now. */
  const back = start?.opened(mods) ?? [];
  if (mods.length && source.remember) {
    const stamp = [CONTRACTS_VERSION, ...Object.values(VERSIONS), ...mods].join(' ');
    const key = scoped(CHECKED_KEY, source.scope);
    if (readStored(key) !== stamp) {
      modsProblem = [modsProblem, await modsThatMayFail(source, mods)].filter(Boolean).join(' ');
      store(key, stamp);
    }
  }
  if (opts.at !== undefined) await session.load(startAtSave(session.game, parseAt(opts.at)), 'arrival');
  attachAudio(session);
  // The visual style and angled camera (visuals.ts; the renderer's enhanced visuals): the player's choice, applied
  // live; replays keep the DS look whatever is stored. Dev and test builds also get a hook to set a config directly.
  let visuals: Visuals = readVisuals();
  const lowPower = () => matchMedia('(pointer: coarse)').matches;
  /** The automatic quality step (auto-quality.ts): each style's stored answer, the stages of the style now, how many are taken, and how many of those stay whatever the trial says. The player's style stays stored and shown. */
  const quality = readQuality(visuals.style);
  const qualitySteps = () => easeSteps(visuals.style, lowPower());
  let eased = storedStage(quality[visuals.style] ?? null, qualitySteps());
  let kept = eased;
  const autoQuality = new AutoQuality(opts.replay ? 'off' : (quality[visuals.style] ?? null));
  const applyVisuals = () => {
    setEnhancedVisuals(opts.replay ? null : visualStyleConfig(visuals.style, visuals.angledCamera, lowPower(), eased));
    setRoomCamera(!opts.replay && visuals.roomCamera);
  };
  applyVisuals();
  // A preset or switch list takes this device's power, as the Options' style does.
  if (import.meta.env.DEV) (window as { openSinnohRoomCamera?: typeof setRoomCamera }).openSinnohRoomCamera = setRoomCamera;
  if (import.meta.env.DEV)
    (window as { openSinnohEnhanced?: (c: string | EnhancedConfig | null) => void }).openSinnohEnhanced = (c) => {
      const config = typeof c === 'string' ? parseEnhanced(c) : c;
      setEnhancedVisuals(config && typeof c === 'string' ? { ...config, lowPower: lowPower() } : config);
    };
  if (import.meta.env.DEV && new URLSearchParams(location.search).get('debug') === '1') {
    const { mountDebugPanel } = await import('./debug/panel.ts');
    mountDebugPanel(() => session, () => input.clear('keyboard'));
  }
  // Replays never wait on a chunk mid-run: the battle engine loads up front (normal play loads it on the first battle).
  if (opts.replay) await session.game.loadBattleEngine();
  // Normal play fetches it now too, in the background: a deploy after the page opened can no longer take the
  // chunk away before the first battle (its failure shows at that battle).
  else void session.game.loadBattleEngine().then(() => warmBattleEngine(session.game), () => {});
  let ticks = 0;
  /** The loop holds while the dev packs' reload moves the state over (`reloadPacks`). */
  let holdForReload = false;
  /** The dev server changed a pack: reloaded in place (`reloadPacks`, defined with the mods below). */
  let packsChanged: (pack: string) => void = () => {};
  /** The last tick did not step the field (a menu or app over it): it is drawn at its last tick. */
  let fieldStill = false;
  let lastInput: InputFrame | null = null;
  let panelShown = true;
  /** The briefcase scene, drawn over the field and its boxes while the VM runs it. */
  let starter: StarterScene | null = null;
  const starterLoading = () => starter !== null && !starter.ready;
  /** The field zoom (an app setting of this device) and the scale it gives in the current layout. */
  let zoom: Zoom = readZoom();
  let zoomScale = 1;
  /** The field's 3D resolution (an app setting of this device) and the pixel ratio it gives now. */
  let renderScale: RenderScale = readRenderScale();
  let fieldDpr = 1;
  const setZoom = (next: Zoom, toast: boolean) => {
    zoom = next;
    const err = storeZoom(zoom);
    if (err) session.game.log.stub('ui:zoom-storage', `the zoom is kept for this visit only: ${err}`);
    relayout();
    if (toast) ui!.toast(S.game.zoom(zoom === 'auto' ? S.game.auto : zoomLabel(zoomScale)));
  };

  // The phone settings of this device (phone.ts): control size and opacity, haptics, keeping the screen on.
  const coarse = matchMedia('(pointer: coarse)');
  let phone: PhoneSettings = readPhone();
  const setPhone = (next: PhoneSettings) => {
    const sizeChanged = next.size !== phone.size;
    phone = next;
    const err = storePhone(phone);
    if (err) session.game.log.stub('ui:phone-storage', `the phone settings are kept for this visit only: ${err}`);
    root.style.setProperty('--c-opacity', String(phone.opacity / 100));
    awake.hold(playing && phone.keepAwake && !opts.replay);
    if (sizeChanged) relayout();
  };
  /** The screen stays on while the game is played (the field or a battle runs), not at the title. */
  let playing = false;
  const awake = new ScreenAwake((message) => console.warn(message));
  root.style.setProperty('--c-opacity', String(phone.opacity / 100));
  const setPlayingNow = (on: boolean) => {
    playing = on;
    awake.hold(on && phone.keepAwake && !opts.replay);
    setPlaying(on);
  };

  const linkVisits = (on: boolean) => {
    const err = allowLinks(on);
    if (err) session.game.log.stub('ui:links-storage', `visits stay unlinked: ${err}`);
  };

  /** Fast-forward (presentation only: replays and the bridge never use it). The fast speed is an app setting. */
  const fastForward = new FastForward(readFastSpeed());
  const loopStats = newLoopStats();
  const setFastSpeed = (n: number) => {
    if (!FAST_SPEEDS.includes(n as FastSpeed)) throw new Error(`fast-forward speed ${n} is not one of ${FAST_SPEEDS.join(', ')}`);
    fastForward.fast = n as FastSpeed;
    const err = storeFastSpeed(fastForward.fast);
    if (err) session.game.log.stub('ui:speed-storage', `the fast-forward speed is kept for this visit only: ${err}`);
  };
  const toggleFast = () => {
    fastForward.latched = !fastForward.latched;
    ui!.toast(S.game.speed(fastForward.speed()));
  };
  let fastWas = false;
  /**
   * The loop's speed for this frame: the pad is polled here; holding (not the latch) toasts as it starts. Normal while a
   * held button is told from a press by its ticks: a direction in a menu or a script's list repeats, Y on the field opens
   * the item wheel.
   */
  const loopSpeed = () => {
    pollGamepads(input);
    fastForward.hold('gamepad', gamepadFastForward());
    if (fastForward.active && !fastWas && !fastForward.latched) ui!.toast(S.game.speed(fastForward.fast));
    fastWas = fastForward.active;
    const { game } = session;
    if (input.steering() && (game.app() || game.scripts.view().menu)) return 1;
    if (input.holds('y') && !game.app() && !game.inBattle() && game.state.registeredWheel?.length && device.options().itemWheel === 0) return 1;
    return fastForward.speed();
  };

  // The HUD's button and the OPTIONS row (a pad has no pointer for the HUD).
  const fullscreen =
    fullscreenSupported() && !standalone()
      ? { run: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' })), active: () => document.fullscreenElement !== null }
      : null;

  /** The quality step has eased the DS look's field, which FULL takes back. */
  let fieldEased = false;
  const setVisuals = (v: Visuals) => {
    visuals = v;
    restyled = true;
    relayout();
    const err = storeVisuals(v);
    if (err) session.game.log.stub('ui:visuals-storage', `the visual style is kept for this visit only: ${err}`);
    applyVisuals();
  };

  // The OPTIONS screen's settings, in the game and from the title (ui/settings.ts).
  const appSettings = (): AppSettings => ({
    fullscreen,
    photo: { open: () => openPhoto(), blocked: () => photoBlocked() },
    audio: { get: () => audio.settings(), set: (s) => audio.setSettings(s) },
    zoom: { get: () => zoom, choices: () => zoomChoices(layout.main.width, layout.main.height, zoom), set: (z) => setZoom(z, false) },
    renderScale: {
      get: () => renderScale,
      set: (s) => {
        renderScale = s;
        const err = storeRenderScale(s);
        if (err) session.game.log.stub('ui:render-scale-storage', `the render scale is kept for this visit only: ${err}`);
        relayout();
      },
      matters: () => {
        const [auto, full] = RENDER_SCALES.map((s) => renderPixelRatio(devicePixelRatio || 1, coarse.matches, s));
        // Once it did something it stays listed while the page is open: no row goes away under a press.
        fieldEased ||= visuals.style === 'ds' && eased > 0;
        return auto !== full || fieldEased;
      },
    },
    heartGold: () => session.game.registries.sprites.has(HGSS_PLAYER_SPRITES.walk.male),
    speed: { get: () => fastForward.fast, choices: () => FAST_SPEEDS, set: setFastSpeed },
    visuals: {
      get: () => visuals,
      pick: (style) => {
        // A style picked by hand, also the one shown now, is the player's answer to the step for that style: the full
        // look, not watched again. One that was never eased is watched again on the next visit.
        if ((style === visuals.style && eased) || storedStage(quality[style] ?? null, 1)) {
          quality[style] = 'off';
          storeQuality(quality);
        }
        autoQuality.stop();
        eased = kept = 0;
        setVisuals({ ...visuals, style });
      },
      setAngled: (on) => setVisuals({ ...visuals, angledCamera: on }),
      setRoom: (on) => setVisuals({ ...visuals, roomCamera: on }),
      phone: coarse.matches,
      // Not on the DS look with the render scale on FULL: that is the player's word on the field's sharpness.
      eased: () => eased > 0 && (visuals.style !== 'ds' || easesField()),
    },
    data: dataActions,
    cheats: titleActive ? null : { state: () => session.game.state, registries: () => session.game.registries, inWall: () => !!session.game.world.view().actors[0]?.onTop, ...cheatSave },
    reports: {
      get: reportsEnabled,
      set: (on) => {
        const err = setReportsEnabled(on);
        if (err) session.game.log.stub('ui:reports-storage', `the error reports setting is kept for this visit only: ${err}`);
      },
    },
    links: { get: () => linkId() !== null, set: linkVisits },
    phone: { get: () => phone, set: setPhone, touch: coarse.matches, haptics: hapticsSupported(), wakeLock: wakeLockSupported() },
    install: { available: canInstall, run: promptInstall },
    update: { waiting: updateWaiting, needs: updateNeeds, apply: applyUpdate },
  });

  // In-game UI: draws the open menu app (run by the game) and the Pokétch; taps go into the same input frame.
  const pulse = (button: Button) => {
    input.set('ui', button, true);
    input.set('ui', button, false);
  };
  ui = mountUi({
    root,
    game: () => session.game,
    font: () => session.font,
    assets: () => source.assets,
    pulse,
    tap: (id) => input.tap(id),
    caughtAt: () => battle.scene().caught,
    fieldTile: (x, y) => {
      const r = mainCanvas.getBoundingClientRect();
      return session.renderer.tileAt?.(x - r.left, y - r.top) ?? null;
    },
    // The message box frame is saved with the game (GameState v6 options).
    frame: () => session.game.state.options.frame,
    autoRun: () => device.options().autoRun === 0,
    settings: appSettings,
    fastForward: opts.replay ? null : { toggle: toggleFast, speed: () => fastForward.speed() },
    // Where the browser has page fullscreen (not iPhone Safari: the installed app is its fullscreen) and the app is not installed already.
    fullscreen: fullscreen && { toggle: () => void fullscreen.run().catch((e: Error) => ui!.notice(S.game.fullscreenFailed(e.message))), active: fullscreen.active },
    photo: () => void openPhoto(),
    replay: opts.replay,
  });
  if (device.problem) {
    session.game.log.stub('ui:options-reset', `stored options were invalid (${device.problem}); reset to the defaults`);
    ui.notice(S.game.optionsReset(device.problem));
  }

  const pixelFonts = new WeakMap<object, PixelFont>();
  const battleStrings = new WeakMap<object, CardStrings>();
  const battle = mountBattle({
    root,
    canvas: battleCanvas,
    field: mainCanvas,
    game: () => session.game,
    options: () => device.options(),
    assets: source.assets,
    font: () => session.font,
    pixelFont: () => {
      let p = pixelFonts.get(session.font);
      if (!p) pixelFonts.set(session.font, (p = new PixelFont(session.font)));
      return p;
    },
    strings: () => {
      let s = battleStrings.get(session.game);
      if (!s) battleStrings.set(session.game, (s = new CardStrings(session.game.registries)));
      return s;
    },
    // The card's back button while keys opened the move list: one B press, seen by the next tick.
    pressB: () => {
      input.set('card', 'b', true);
      input.set('card', 'b', false);
    },
  });

  let battleCovers = false;
  /**
   * The field's reveal. A map load (CONTINUE, a loaded save, a new game, a warp) starts the world's fade at full black;
   * the wall-clock loop holds the game there while the scene in view loads (its chunks, models, textures, sprites,
   * weather) and for two complete frames after it: the first draws the whole scene under the black, compiling its
   * programs and uploading its textures; the ticks due over that long frame pass while the second draws, so the fade
   * does not jump. Then the DS fade-in plays over the finished scene. Presentation only: the same ticks run, later
   * (replays never wait).
   */
  let completeFrames = 0;
  const revealing = () => !battleCovers && !session.game.inBattle() && (session.game.world.fadeState()?.alpha ?? 0) >= 1 && !session.game.world.arriving() && (session.renderer.loading() || completeFrames < 2);
  /** The map-name popup's boards, per game (a new session may bring other packs). */
  const popups = new WeakMap<Game, MapPopupLayer>();
  const popupLayer = () => {
    let p = popups.get(session.game);
    if (!p) {
      const game = session.game;
      const font = session.font;
      popups.set(game, (p = new MapPopupLayer(source.assets, () => game.registries, () => font)));
    }
    return p;
  };

  /**
   * Photo mode (photo/photo-screen.ts): while it is open nothing ticks and the renderer draws its camera over the last
   * tick. `photoNext`: asked for on the way to somewhere, it opens at the end of the step.
   */
  let photo: { mode: PhotoMode; screen: PhotoScreen } | null = null;
  let photoNext: typeof PhotoScreen | null = null;
  const photoBlocked = () => (session.game.registries.distortionRooms.has(session.game.state.player.zone) ? S.photo.distortion : null);
  const openPhoto = async () => {
    if (photo || photoNext) return;
    const why = photoBlocked() ?? (scriptBusy(session.game) || session.game.inBattle() ? S.photo.busy : null);
    if (why) return ui!.toast(why, 3000);
    let screen: typeof PhotoScreen;
    try {
      screen = (await loadChunk(() => import('./photo/photo-screen.ts'))).PhotoScreen;
    } catch (e) {
      return ui!.notice(S.photo.failed((e as Error).message));
    }
    // Over OPTIONS the world already stands still.
    if (session.game.app()) startPhoto(screen);
    else photoNext = screen;
  };
  /** Nothing is held: the player stops at the end of the step (a replay's own keys stay). */
  const letGo = () => (opts.replay ? input.clear('keyboard') : input.reset());
  /** Opens photo mode once the player stands still, or says why it does not. */
  const photoTick = () => {
    if (session.game.canSave()) startPhoto(photoNext!);
    else if (scriptBusy(session.game) || session.game.inBattle() || session.game.app()) ui!.toast(S.photo.busy, 3000);
    else return letGo();
    photoNext = null;
  };
  const startPhoto = (Screen: typeof PhotoScreen) => {
    if (!opts.replay) feature('photo_mode');
    const focused = document.activeElement as HTMLElement | null;
    const own = opts.replay ? 'ds' : visuals.style;
    let look = own;
    // The player's own look eases on a slow device while the camera moves; the photo has the whole of it.
    const dress = (stage: number) => (opts.replay && look === own ? applyVisuals() : setEnhancedVisuals(visualStyleConfig(look, visuals.angledCamera, lowPower(), stage)));
    const live = () => dress(look === own ? eased : 0);
    const mode: PhotoMode = { view: null, own: null };
    setPhotoMode(mode);
    letGo();
    root.classList.add('photo-open');
    const screen = new Screen({
      root,
      mode,
      look: own,
      setLook: (style) => {
        look = style;
        live();
      },
      ready: () => !session.renderer.loading(),
      shoot: () => {
        const { width, height } = layout.main;
        const at = (ratio: number) => {
          session.renderer.resize(width, height, ratio, zoomScale);
          session.renderer.render(1, false);
        };
        dress(0);
        at(Math.max(fieldDpr, PHOTO_LONG_SIDE / Math.max(width, height)));
        // The canvas is copied before `toBlob` returns.
        const blob = new Promise<Blob>((done, failed) => mainCanvas.toBlob((b) => (b ? done(b) : failed(new Error('no picture'))), 'image/png'));
        live();
        at(fieldDpr);
        return blob;
      },
      tile: () => TILE * zoomScale,
      close: () => {
        screen.remove();
        photo = null;
        setPhotoMode(null);
        applyVisuals();
        root.classList.remove('photo-open');
        relayout();
        focused?.focus({ preventScroll: true });
      },
    });
    photo = { mode, screen };
    relayout();
  };

  /** CONTINUE went on from before what the player had stopped in: said at the first moment the field is the player's. */
  let backBefore: LeftIn | null = null;
  /** CONTINUE opened a save with cheats on: they are named once, from this tick on. */
  let tellCheats: number | null = null;
  const recorderModule = import.meta.env.DEV ? await import('./recorder.ts') : null;
  const tick = () => {
    if (!opts.replay && gamepadPoketch()) ui!.togglePoketch();
    // The Pokétch card adds its touches (and L/R, touch mode) to the frame; the recorder records what the game gets.
    lastInput = ui!.input(input.frame());
    // Dev builds only: production folds these away.
    if (import.meta.env.DEV && recorder) recorder.frame(lastInput, session.game);
    const world = session.game.world;
    const steps = world.steps();
    session.tick(lastInput);
    fieldStill = session.game.world === world && world.steps() === steps;
    if (!opts.replay) suspend.tick()?.catch(notKept);
    // Once the place's name has gone: on a phone both stand at the top.
    if (backBefore && session.game.canSave() && !session.game.mapPopup()) {
      ui!.toast(S.game.backBefore[backBefore], 4000);
      backBefore = null;
      if (tellCheats !== null) tellCheats = ticks + 5 * TICK_HZ;
    } else if (tellCheats !== null && ticks >= tellCheats && session.game.canSave() && !session.game.mapPopup()) {
      const names = cheatNames(session.game.state);
      if (names.length) ui!.toast(S.cheats.playing(S.mods.list(names)), 5000);
      tellCheats = null;
    }
    if (import.meta.env.DEV && recorder) recorder.observe(session.game);
    ticks++;
    // After the clear's credits the DS resets to the title (decomp OS_ResetSystem): once the clear's save is
    // stored, the page reloads; CONTINUE loads it. Replays read the reset from the snapshot instead.
    if (session.game.hasReset() && !opts.replay && !resetting) {
      resetting = true;
      void leaveWith(session.game.resetSave());
    }
    // The start menu's EXIT (after its save question): back to the title by a reload, as above, without `?continue`
    // (the installed app's shortcut would skip the title again). The suspend point goes first and none is written as the
    // page unloads, so CONTINUE loads the save, not the progress the player left unsaved.
    if (session.game.takeQuitRequest() && !opts.replay && !quitting) {
      quitting = true;
      void suspend
        .loaded()
        .catch((e: Error) => console.error(`suspend: not cleared (${e.message})`))
        .then(openAgain);
    }
  };
  /** Opens the page again at the title, with no suspend point written on the way out and without `?continue`. */
  const openAgain = () => {
    quitting = true;
    toTitle();
  };
  const toTitle = () => {
    const url = new URL(location.href);
    url.searchParams.delete('continue');
    reopen(url);
  };
  /** The reset: back to the title once `save` is written (null: it was refused, and the player told), however often that is tried. */
  const leaveWith = async (save: SaveEnvelope | null) => {
    while (save) {
      try {
        await writeSave(save, false);
        break;
      } catch (e) {
        console.error(`the save before the reset was not written: ${(e as Error).message}`);
        await askRetry(saveWriteMessage(e as Error));
      }
    }
    reopen();
  };
  let resetting = false;
  let quitting = false;

  // Layout. On-screen controls show on touch devices, but while a keyboard or gamepad is used (until the next touch).
  let physicalInput = false;
  let controlsQuiet = false;
  // A hidden or not-yet-laid-out window can report 0×0; lay out at 1×1 until the next resize.
  const viewport = () => [Math.max(1, innerWidth), Math.max(1, innerHeight)] as const;
  let layout = computeLayout(...viewport(), { controls: false });
  let overlayScale = 1;
  /** The title's root while it shows: laid out with the game (placeTitle), the touch controls over it. */
  let titleRoot: HTMLElement | null = null;
  /** The place Rowan shows in his intro: drawn on the field's canvas, which stands under the title meanwhile. */
  let preview: LookPreview | null = null;
  const sizePreview = () => preview?.resize(layout.main.width, layout.main.height, fieldDpr, zoomScale, (MESSAGE.h * layout.ui.unit + layout.room.bottom) / zoomScale);
  let popupScale = 1;
  /** The pixel ratio of the last layout (see `render`). */
  let layoutDpr = 1;
  /** The next frame lays out before it draws (a resized canvas is empty): the quality step changed the field's resolution, or the screen turned. */
  let relayoutNext = false;
  /** The quality step of the visuals now is the field's resolution: the DS look, its RENDER SCALE not set to FULL. */
  const easesField = () => !opts.replay && visuals.style === 'ds' && renderScale === 'auto';
  /** The next frame draws everything, ticked or not: the canvases were cleared or moved. */
  let redraw = true;
  const relayout = () => {
    redraw = true;
    relayoutNext = false;
    const dpr = devicePixelRatio || 1;
    layoutDpr = dpr;
    const controlScale = CONTROL_SIZES[phone.size]!.scale;
    layout = computeLayout(...viewport(), { controls: coarse.matches && !physicalInput && !photo, insets: safeAreaInsets(insetProbe), dpr, controlScale });
    place(mainCanvas, layout.main);
    place(overlay, layout.main);
    place(panel, layout.panel);
    zoomScale = fieldScale(zoom, layout.main.width, layout.main.height);
    fieldDpr = renderPixelRatio(dpr, coarse.matches, renderScale);
    if (easesField() && eased) fieldDpr = easedPixelRatio(fieldDpr, zoomScale);
    session.renderer.resize(layout.main.width, layout.main.height, fieldDpr, zoomScale);
    sizePreview();
    overlay.width = Math.round(layout.main.width * dpr);
    overlay.height = Math.round(layout.main.height * dpr);
    // Script windows share the UI's DS unit (capped on big screens, like the mart and the battle window).
    overlayScale = Math.max(1, Math.round(layout.ui.unit * dpr));
    popupScale = mapPopupScale(overlayScale, layout.main, dpr);
    const k = Math.max(1, Math.ceil(layout.panel.scale * dpr));
    panel.width = PANEL_WIDTH * k;
    panel.height = PANEL_HEIGHT * k;
    panelCtx.setTransform(k, 0, 0, k, 0, 0);
    for (const box of controlBoxes) box.hidden = !layout.controls;
    const strip = innerHeight - layout.main.height;
    controlStrip.hidden = strip <= 0;
    controlStrip.style.height = `${strip}px`;
    if (layout.controls) {
      // style.css draws the controls at the sizes the layout placed (smaller than chosen where they do not fit).
      const c = layout.controls.metrics;
      for (const [name, px] of [['key', c.key], ['face', c.face], ['pill-w', c.pillW], ['pill-h', c.pillH], ['pill-inset-y', c.pillInsetY], ['pill-inset-x', c.pillInsetX]] as const) root.style.setProperty(`--c-${name}`, `${px}px`);
      root.style.setProperty('--c-s', String(c.scale));
      place(dpad, layout.controls.dpad);
      place(buttons, layout.controls.buttons);
      place(selectPill, layout.controls.select);
      place(startPill, layout.controls.start);
    }
    if (titleRoot) placeTitle(titleRoot, layout);
    starter?.resize(layout.safe);
    ui.layout(layout);
    battle.layout(layout);
    if (window.openSinnohApp) window.openSinnohApp.layout = layout;
  };
  /** The overlay's DS frame: a frontier scene's centred in the room, else the field's at the bottom (device px). */
  const overlayFrame = (): DsFrame => {
    if (!session.game.scripts.view().frontier) return bottomFrame(overlay, overlayScale);
    const dpr = devicePixelRatio || 1;
    const r = layout.room;
    return frontierFrame(overlay, { top: Math.round(r.top * dpr), right: Math.round(r.right * dpr), bottom: Math.round(r.bottom * dpr), left: Math.round(r.left * dpr) }, overlayScale);
  };
  addEventListener('resize', relayout);
  // Rotation: a browser may report the old size at the change itself (iOS), so lay out again at the next frame too: in the
  // game before that frame is drawn, as a layout after it would leave its cleared canvases on screen.
  screen.orientation?.addEventListener('change', () => {
    relayout();
    if (titleActive) requestAnimationFrame(relayout);
    else relayoutNext = true;
  });
  coarse.addEventListener('change', relayout);
  let touchBack = 0;
  const sawPhysical = () => {
    clearTimeout(touchBack); // a key right after a tap is the newer of the two
    if (physicalInput) return;
    physicalInput = true;
    relayout();
  };
  const backToTouch = () => {
    if (!physicalInput) return;
    physicalInput = false;
    relayout();
  };
  // Once the finger has lifted and its tap is done: laid out again under it, the button it is on would be gone.
  addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'touch') return;
    clearTimeout(touchBack);
    touchBack = window.setTimeout(backToTouch, TOUCH_BACK_MS);
  }, true);
  addEventListener('keydown', (e) => {
    if (!controls.keyMap()[e.code]) return;
    // Native control activation must not replace its button between keydown and keyup.
    if (e.target instanceof HTMLElement && (e.target.closest('input, textarea, select, dialog') || ((e.code === 'Space' || e.code === 'Enter') && e.target.closest('button:not([data-button])')))) return;
    sawPhysical();
  });
  addEventListener('gamepadconnected', () => {
    sawPhysical();
    ui!.toast(S.game.gamepadHere);
  });
  onPadGesture(() => {
    audio.unlock();
    sawPhysical();
    armBack();
  });

  const wired = wireInputs({
    input,
    root,
    panel,
    mainCanvas,
    overlay,
    battleCanvas,
    dpad,
    session: () => session,
    overlayFrame,
    battleScene: () => battle.scene(),
    atTitle: () => titleActive,
    haptics: () => phone.haptics,
    gamepadGone: (last) => {
      ui!.toast(S.game.gamepadGone);
      if (last) backToTouch();
    },
    stepZoom: (dir) => setZoom(dir === 0 ? 'auto' : stepZoom(zoom, dir, layout.main.width, layout.main.height), true),
    fastForward: opts.replay ? null : { speed: fastForward, toggle: toggleFast },
  });

  /** One display frame's interval, on the automatic quality step's watch (auto-quality.ts). */
  const qualityFrame = (ms: number) => {
    const step = autoQuality.frame(ms, qualitySteps() - eased, visuals.style === 'ds' ? DS_SLOW_MS : undefined);
    if (step === 'keep') {
      quality[visuals.style] = qualityOf(eased, qualitySteps());
      storeQuality(quality);
      if (!kept) ui!.toast(S.game.visualsEased, 6000);
      kept = eased;
    } else if (step) {
      eased = step === 'ease' ? eased + 1 : kept;
      applyVisuals();
      relayoutNext = easesField();
    }
  };
  let frameAt: number | null = null;
  /** `ticks` at the last drawn frame, and whether the held field (`held` in `render`) has its whole picture. */
  let drawnTicks = -1;
  let heldDrawn = false;
  /** The visual style changed under OPTIONS: the new look loads and settles over many frames, so the field is drawn until the screen closes. */
  let restyled = false;
  /** What is on the overlay (`boxesOnly`). */
  let drawnBoxes: string | null = null;
  /**
   * What the overlay draws when only a script's boxes are on it: the same again is not drawn (a message that waits changes
   * with its arrow only). Null when anything else may be there, which is drawn every tick.
   */
  const boxesOnly = (): string | null => {
    const { game } = session;
    const { world } = game;
    const view = game.scripts.view();
    if (opts.replay || starter || view.frontier || view.pokemonPreview || game.mapPopup() || game.blackOutScreen() || world.fadeState() || world.flyScene() || world.undergroundTransition() || world.undergroundView() || world.lookoutView()) return null;
    return JSON.stringify([game.state.options.frame, view]);
  };
  const render = (alpha: number) => {
    // A pixel ratio change alone (another monitor, device emulation) fires no resize, and the canvases would keep
    // the old ratio (the battle scene drawn at the wrong scale): lay out again.
    if (relayoutNext || (devicePixelRatio || 1) !== layoutDpr) relayout();
    if (photoNext) photoTick();
    if (photo) {
      photo.screen.frame();
      session.renderer.render(1, false);
      autoQuality.skip();
      frameAt = null;
      return;
    }
    // What a tick did not change is not drawn again. Only the wall clock's frames: replays and tests step the game by
    // hand, read the canvases at any frame, and must see art the moment it arrives.
    const fresh = opts.replay || redraw || ticks !== drawnTicks;
    drawnTicks = ticks;
    // Once the battle scene covers the field, the field is not drawn (nor loaded) under it. While a battle
    // runs the world does not tick: the field is drawn at its last tick, not interpolated toward it (an
    // alpha between two stale ticks jittered the camera, the encounter "shake"). The same holds for any tick
    // that left the field still (the start menu or an app over it): a walking NPC flickered between two tiles.
    // The DS STEREO/MONO option (saved with the game; decomp Sound_SetPlaybackMode).
    audio.setMono(session.game.state.options.sound === 1);
    // The synth's sequencer follows the game: the speed asked for, or what the machine manages when behind.
    audio.setSpeed(loopStats.behind ? Math.max(1, Math.round(loopStats.effective * 4) / 4) : fastForward.speed());
    battleCovers = battle.covers();
    // The field stands under a windowed battle and under a screen in the map's place (it shows around a DS screen): held
    // once its scene is drawn whole, and drawn again after a layout (which clears the canvas) or a new look.
    const frozen = !opts.replay && (battle.fieldFrozen() || session.game.mapReplaced());
    restyled &&= frozen;
    const held = frozen && heldDrawn && !redraw && !restyled;
    if (!battleCovers && !held) session.renderer.render(session.game.inBattle() || frozen || fieldStill ? 1 : alpha, !fresh);
    heldDrawn = held || (frozen && !battleCovers && fresh && !session.renderer.loading());
    // The count matters only under the full black (`revealing`); elsewhere the scene's loading is not asked for (it
    // builds the world's view again) and the field counts as complete.
    const black = (session.game.world.fadeState()?.alpha ?? 0) >= 1;
    completeFrames = battleCovers || (black && session.renderer.loading()) ? 0 : black ? Math.min(completeFrames + 1, 2) : 2;
    battle.frame(fresh);
    // The overlay draws what the ticks left, but for the Underground radar, whose blips follow the drawn camera.
    // So is a fade: a loaded save closes the screen without a tick, and "reduce flashing" eases white by the frame.
    const boxes = fresh ? boxesOnly() : null;
    if ((fresh && (redraw || boxes === null || boxes !== drawnBoxes)) || session.game.world.undergroundView() || session.game.world.fadeState()) {
      drawnBoxes = boxes;
      clearOverlay();
      if (!starter) session.drawOverlay(overlayCtx, overlayFrame(), zoomScale * (devicePixelRatio || 1), cardCorner(layout));
      if (!battleCovers) {
        // The landscape HUD sits above the d-pad, and may be wider than its column: the signboard starts after both.
        const left = layout.mode === 'landscape' && layout.controls ? Math.max(layout.room.left, layout.safe.x + ui.hudWidth() + 4) : layout.room.left;
        overlayCtx.save();
        const popup = session.game.mapPopup();
        // On a narrow phone the corner buttons reach over it: it comes in under them.
        const under = layout.mode === 'portrait' && popupLayer().width(popup) * popupScale > (layout.main.width - ui.hudWidth()) * (devicePixelRatio || 1);
        overlayCtx.translate(Math.round(left * (devicePixelRatio || 1)), Math.round((under ? layout.room.top : layout.safe.y) * (devicePixelRatio || 1)));
        popupLayer().draw(overlayCtx, popup, popupScale);
        overlayCtx.restore();
      }
      session.drawFade(overlayCtx, overlayFrame(), zoomScale * (devicePixelRatio || 1));
    }
    // The touch panel is a card over the field, shown only while it has something to offer.
    const scriptView = session.game.scripts.view();
    const panelView = scriptView.panel;
    const briefcase = scriptView.starterScene && hasBriefcase(session.game.registries) ? scriptView.starterScene : null;
    if (briefcase) {
      if (!starter) {
        starter = new StarterScene({ parent: root, registries: session.game.registries, ns: baseNs(session.game.registries), assets: source.assets, font: session.font, frames: () => session.frames(), input }, briefcase);
        starter.resize(layout.safe);
      }
      starter.frame(briefcase, scriptView, fresh);
    } else if (starter) {
      starter.dispose();
      starter = null;
    }
    const show = panelView.kind !== 'idle' && !briefcase;
    if (show !== panelShown) {
      panelShown = show;
      panel.style.display = show ? 'block' : 'none';
      if (!show) wired.releasePanel();
    }
    if (show) drawPanel(panelCtx, panelView, wired.panelTouch());
    // A cut-scene that takes no input (a script moving people about, no message, question, menu or battle): the controls fade.
    const game = session.game;
    const sv = game.scripts.view();
    const quiet = game.scripts.running() && !sv.message && !sv.yesNo && !sv.menu && sv.panel.kind === 'idle' && !game.app() && !game.inBattle() && performance.now() - wired.touchedAt() > CONTROLS_WAKE_MS;
    if (quiet !== controlsQuiet) {
      controlsQuiet = quiet;
      for (const box of controlBoxes) box.classList.toggle('quiet', quiet);
    }
    if (fresh) ui.frame();
    redraw = false;
    // Watched: the field at normal speed, with nothing over it that has a cost of its own.
    const now = performance.now();
    if ((visuals.style === 'ds' && !easesField()) || battleCovers || game.inBattle() || game.app() || loopStats.speed !== 1 || game.world.fadeState()) autoQuality.skip();
    else if (frameAt !== null) qualityFrame(now - frameAt);
    frameAt = now;
  };

  window.openSinnohApp = {
    get lastInput() {
      return lastInput;
    },
    get ticks() {
      return ticks;
    },
    get game() {
      return session.game;
    },
    sceneLoading: () => (battleCovers ? false : session.renderer.loading()) || battle.loading() || starterLoading(),
    battleScene: () => battle.scene(),
    layout,
    overlayFrame,
    ui,
    audio: audio as WebAudio,
    zoom: () => ({ setting: zoom, scale: zoomScale }),
    renderScale: () => ({ setting: renderScale, pixelRatio: fieldDpr }),
    loop: loopStats,
    hold: () => (graphicsLost ? { holding: true, ms: held, reason: 'the lost graphics' } : battle.holding() ? { holding: true, ms: held, reason: battle.holdReason() } : starterLoading() ? { holding: true, ms: held, reason: 'the briefcase scene' } : { holding: revealing(), ms: held, reason: revealing() ? 'the field scene' : '' }),
    speed: () => ({ fast: fastForward.fast, latched: fastForward.latched, active: fastForward.active, speed: fastForward.speed() }),
    tileAt: (x, y) => session.renderer.tileAt?.(x, y) ?? null,
    qualityFrame,
    packsChanged: (pack) => packsChanged(pack),
    photo: () => photo && photo.mode,
  };
  // The title screen runs first (its own loop); the field shows and its loop starts once it is left.
  const titleRecord = opts.title ? [...session.game.registries.titleScreens.values()][0] : undefined;
  let titleActive = !!titleRecord;
  root.classList.toggle('at-title', titleActive);
  root.hidden = false;
  relayout();

  // Anything that throws in a tick or frame stops the game: reported, and the crash screen shows it (telemetry/crash.ts).
  // A watchdog that stops the game calls `fatal` too.
  const reimport = opts.imported ? { secondary: { label: S.crash.reimportRom, run: () => opts.imported!.reimport() } } : {};
  const fatal = (e: Error) => {
    stopped = true;
    crash(e, 'loop', {
      ...reimport,
      ...(opts.replay ? {} : { keep: () => (isChunkError(e) || e instanceof GraphicsLostError ? suspend.keep() : suspend.crashed()) }),
    });
  };
  if (!opts.replay) {
    watchPerf(loopStats, mainCanvas, () => ({ renderDpr: fieldDpr, style: visuals.style, eased: eased > 0 }));
    // Analytics: the play heartbeat, how far the save comes and the cheats that are on, checked once a second.
    const play = playWatcher({
      playing: () => (titleActive ? null : session.game.state),
      ticks: () => loopStats.ticks,
      visible: () => document.visibilityState === 'visible',
      fast: () => fastForward.active,
      setup: () => ({ visual_style: visuals.style, menu_style: readMenuStyle(), adventures }),
    });
    setInterval(play.second, 1000);
  }
  if (new URLSearchParams(location.search).has('perf')) mountPerfHud(document.body, { loop: loopStats, renderDpr: () => fieldDpr });
  const watch = watchGame({ game: () => session.game, loop: loopStats, title: () => titleActive, holding: () => battle.holding() });
  // The wall-clock loop holds the game on the cut-in's black screen until the battle's art is in (replays never wait).
  // A hold that does not end (art that never loads) must never leave a silently frozen screen: past
  // HOLD_LIMIT_MS of running wall time (a hidden tab's pause is not counted) the game stops with the reason.
  // Every frame gap counts in full: a loaded machine drawing a few frames a second is still running (a cap per
  // frame made the limit stretch with the frame time, past the point the screen looked frozen). Only a hidden
  // tab's pause (no frames at all) is left out: counting resumes from the first tick after it.
  let held = 0;
  let heldAt: number | null = null;
  let heldFor: 'graphics' | 'battle' | 'starter' | 'field' | null = null;
  document.addEventListener('visibilitychange', () => {
    heldAt = null;
    // A hidden page makes no sound and holds no wake lock (the loop stops itself: loop.ts); showing it again resumes both.
    if (document.visibilityState === 'hidden') {
      audio.suspend();
      awake.hide();
      if (!titleActive && !leaving) suspend.hide().catch(notKept);
    } else {
      audio.resume();
      awake.show();
      // A browser may drop a hidden page's canvases.
      redraw = true;
    }
  });
  // A tab closed or reloaded while it shows: `pagehide` comes before `visibilitychange`, and the page may be gone after it,
  // so the point is written here. Leaving for good (not into the back/forward cache), the save database is closed.
  let leaving = false;
  addEventListener('pagehide', (e) => {
    leaving = true;
    try {
      if (!titleActive) suspend.leave();
    } catch (e) {
      notKept(e as Error);
    }
    if (!e.persisted) saves.close();
  });
  addEventListener('pageshow', () => (leaving = false));
  if (!opts.replay) beforeTaken(async () => void (titleActive || (await suspend.handOver().catch(notKept))));
  // The browser may take the field's WebGL context away (the graphics process died, a phone short of memory) and mostly gives
  // it back, complete. Until then the game holds; past GRAPHICS_LIMIT_MS it stops with a reload.
  let graphicsLost = false;
  mainCanvas.addEventListener('webglcontextlost', () => (graphicsLost = true));
  mainCanvas.addEventListener('webglcontextrestored', () => {
    graphicsLost = false;
    redraw = true;
  });
  // Leaving in play asks first (leave-guard.ts). A Back asks over whatever is open, a menu of the game too: it never stands in
  // for B, or who presses it to leave closes the bag, then runs from a battle.
  /** The question is open, and the game stands still under it. */
  let asking = false;
  /** An error stopped the game. */
  let stopped = false;
  let armBack = () => {};
  if (!opts.replay) {
    let focused: HTMLElement | null = null;
    armBack = guardPlay({
      playing: () => playing && !quitting && !stopped && !root.hidden,
      ask: async (signal) => !resetting && (await askLeave(S.leave[suspend.keeps()], signal)),
      hold: (on) => {
        asking = on;
        if (on) {
          wired.letGo();
          focused = document.activeElement as HTMLElement | null;
        } else heldAt = null;
        root.inert = on;
        if (!on) focused?.focus({ preventScroll: true });
      },
      stopping: () => {
        wired.letGo();
        heldAt = null;
      },
      toTitle,
    });
  }
  const loopTick = () => {
    // The dev packs' reload moves the state to the rebuilt game: nothing may change in between.
    if (holdForReload || asking || (photo && !graphicsLost)) return;
    watch.tick();
    const holding = graphicsLost ? 'graphics' : battle.holding() ? 'battle' : starterLoading() ? 'starter' : revealing() ? 'field' : null;
    if (holding !== heldFor) {
      heldFor = holding;
      held = 0;
      heldAt = null;
    }
    if (!holding) {
      tick();
      return;
    }
    const now = performance.now();
    held += heldAt === null ? 0 : now - heldAt;
    heldAt = now;
    if (holding === 'graphics' && held > GRAPHICS_LIMIT_MS) throw new GraphicsLostError(`the WebGL context was lost and not restored within ${GRAPHICS_LIMIT_MS / 1000} s`);
    if (holding === 'battle' && held > HOLD_LIMIT_MS) throw new Error(`the battle's art did not load within ${HOLD_LIMIT_MS / 1000} s (still loading: ${battle.holdReason()})`);
    if (holding === 'starter' && held > REVEAL_LIMIT_MS) throw new Error(`the briefcase scene did not load within ${REVEAL_LIMIT_MS / 1000} s`);
    if (holding === 'field' && held > REVEAL_LIMIT_MS) throw new Error(`the field's scene did not load within ${REVEAL_LIMIT_MS / 1000} s`);
  };
  const playHooks = { tick: loopTick, render, onError: fatal, speed: loopSpeed };
  if (!titleActive) {
    startLoop(playHooks, !opts.replay, loopStats);
    setPlayingNow(true);
    splashDone(true);
  }
  /** Recording starts from a new game with the replay seed (1) and the default names, as `opensinnoh test` plays it. */
  const recordingTools = recorderModule ? {
    startRecording: async () => {
      recorder?.stop('a new recording started', session.game);
      recorder = null;
      const record = [...session.game.registries.newGame.values()][0]!;
      input.reset();
      startingRecording = true;
      try {
        await session.reset(1, { names: { ...record.names }, gender: record.gender });
      } finally {
        startingRecording = false;
      }
      // Replays print at the default speed.
      session.game.textSpeed = 1;
      ticks = 0;
      recorder = recorderModule.ReplayRecorder.start(session.game, [`Recorded in the app (${session.game.loadOrder.map((p) => `${p.id}@${p.version}`).join(', ')}), seed 1, from a new game.`]);
    },
    recording: () => (recorder ? recorder.text(session.game.state) : null),
  } : undefined;
  if (recorderModule && recordingTools) recorderModule.attachRecorderMenu({ start: recordingTools.startRecording, recording: recordingTools.recording, stopped: () => recorder?.stopped ?? null });
  if (opts.replay) {
    const bridge = createBridge({
      input,
      session: () => session,
      tick,
      reset: async (seed) => {
        input.clear('bridge');
        await session.reset(seed ?? 1);
        ticks = 0;
      },
      recordingTools,
      setOption: (key, value) => device.setOption(key, value),
    });
    window.openSinnohGame = bridge;
    bridge.ready = true;
  }

  // The packs: OPTIONS > DATA's mods (data-actions.ts) and the dev server's edits rebuild the game.
  /** The rebuilt game (`fresh`, with the `next` mods) takes the old one's place. */
  const swapIn = async (fresh: Session, next: readonly string[]) => {
    recorder?.stop('the packs changed', session.game);
    if (opts.replay) await fresh.game.loadBattleEngine();
    else warmBattleEngine(fresh.game);
    mods = next;
    const notKept = source.remember?.(next);
    if (notKept) console.warn(`the mods that are on were not kept for the next visit: ${notKept}`);
    const old = session;
    old.game.audioOutput = null;
    session = fresh;
    attachAudio(session);
    old.dispose();
    await refreshKnownMods();
    relayout();
  };
  /**
   * The dev server's pack edits (packages/cli plugin.ts `opensinnoh:packs-changed`): the packs are read again and the
   * game is rebuilt where the player stands, the next time it could be saved (no script, menu or battle). The current
   * state goes over as a save, so the save rules for mods apply; when it does not fit the edited packs, or `opensinnoh
   * check` finds an error in them (a script that names a text that is not there would stop the game when it runs), the old
   * game goes on and a notice says why. Replays never reload.
   */
  const changedPacks = new Set<string>();
  let reloading = false;
  const reloadPacks = async (): Promise<void> => {
    if (reloading || !changedPacks.size) return;
    if (titleActive || !session.game.canSave()) return void setTimeout(() => void reloadPacks(), 250);
    reloading = true;
    const names = [...changedPacks].join(', ');
    // The other mods too: one whose last edit was refused is read again with this one.
    const read = new Set([...mods, ...changedPacks]);
    changedPacks.clear();
    let fresh: Session | null = null;
    try {
      fresh = await open(mods, randomSeed());
      const problems = await devProblems([...read]);
      if (problems) throw new Error(problems);
      // The packs were read while the game ran on: the state goes over once the game can be saved again.
      while (!session.game.canSave()) await new Promise((r) => setTimeout(r, 100));
      holdForReload = true;
      await fresh.load(session.save());
      await swapIn(fresh, mods);
      fresh = null;
      ui!.toast(S.game.packsReloaded(names), 2000);
    } catch (e) {
      fresh?.dispose();
      console.error(e);
      ui!.notice(S.game.packsNotReloaded(names, (e as Error).message));
    } finally {
      holdForReload = false;
      reloading = false;
      // Edits saved during the reload go in the next one.
      void reloadPacks();
    }
  };
  packsChanged = (pack) => {
    if (opts.replay) throw new Error('a replay never reloads its packs');
    changedPacks.add(pack);
    void reloadPacks();
  };
  if (import.meta.hot && !opts.replay) import.meta.hot.on('opensinnoh:packs-changed', (data: { pack: string }) => packsChanged(data.pack));
  const { actions: dataActions, refresh: refreshData, refreshCopies, cheatSave } = createDataActions({
    source,
    saves,
    saveSlot,
    copy,
    modNames: () => modNames,
    openAgain,
    imported: opts.imported,
    demo: opts.demo,
    stored: async () => [await saves.get(saveSlot), titleActive ? await readPoint(saves, suspendSlot) : undefined].filter((json) => json !== undefined),
    session: () => session,
    mods: () => mods,
    atTitle: () => titleActive,
    notice: (text) => ui!.notice(text, 'info'),
    loadedSave: () => suspend.loaded(),
    place: () => suspend.place(),
    open: (next) => open(next, opts.replay ? 1 : randomSeed()),
    swapIn,
  });
  refreshData().catch((e: Error) => ui!.notice(S.game.modsUnreadable(e.message)));
  if (newGameProblem) ui.notice(newGameProblem);
  // At the title the menu says it, before CONTINUE.
  if (modsProblem && !titleRecord) ui.notice(modsProblem);
  for (const text of earlyNotices.splice(0)) ui.notice(text);

  /** The setup's questions not yet answered on this device and where each answer is kept (title/setup.ts). */
  const setupDeps = () => {
    const answered = readAnswered();
    const questions: SetupQuestion[] = [];
    if (!answered.includes('reports') && !reportsAnswered()) questions.push('reports');
    if (opts.imported && !opts.imported.addon && !answered.includes('addon')) questions.push('addon');
    if (!answered.includes('textSpeed')) questions.push('textSpeed');
    if (!answered.includes('visualStyle') && !visualStyleChosen()) {
      questions.push('visualStyle');
      // A new device only: a player past the setup finds it in Options.
      if (!menuStyleChosen()) questions.push('menuStyle');
    }
    const stored = (q: SetupQuestion) => {
      const err = storeAnswered(q);
      if (err) session.game.log.stub('ui:setup-storage', `the setup's answers are kept for this visit only: ${err}`);
    };
    // Rowan asks how the game should look, in his intro, where the player sees it (title/look-questions.ts); a base
    // without him, or without the town he shows, asks here.
    const looks = questions.filter(isLookQuestion);
    const { registries } = session.game;
    const rowan = !newGameRecord(registries).intro && registries.zones.has(`${baseNs(registries)}:${PREVIEW_ZONE}`);
    return {
      questions: questions.filter((q) => !rowan || !isLookQuestion(q)),
      look: rowan ? looks : [],
      textSpeed: () => device.options().textSpeed,
      textDelay: (speed: number) => TEXT_FRAME_DELAY[speed as TextSpeedOption],
      answer(q: SetupQuestion, choice: number) {
        if (q === 'reports') {
          const err = setReportsEnabled(choice === 0);
          if (err) session.game.log.stub('ui:reports-storage', `the error reports setting is kept for this visit only: ${err}`);
          linkVisits(choice === 0);
        } else if (q === 'textSpeed') {
          device.setOption('textSpeed', choice);
          session.game.textSpeed = choice as TextSpeedOption;
        } else if (q === 'visualStyle') {
          visuals = { ...visuals, style: VISUAL_STYLES[choice]! };
          const err = storeVisuals(visuals);
          if (err) session.game.log.stub('ui:visuals-storage', `the visual style is kept for this visit only: ${err}`);
          applyVisuals();
        } else if (q === 'menuStyle') {
          const err = storeMenuStyle(MENU_STYLES[choice]!);
          if (err) session.game.log.stub('ui:menu-style-storage', `the menu style is kept for this visit only: ${err}`);
        }
        stored(q);
        // Counted with its last question, on a device that had not chosen a style (a player past the setup is asked less).
        if (q === looks.at(-1) && looks.includes('visualStyle')) track('setup_answered', { visual_style: visuals.style, angled_camera: visuals.angledCamera, menu_style: readMenuStyle() });
      },
      pickAddon: () => pickHeartGold(() => stored('addon')),
    };
  };
  /** The add-on import path (main.ts): the ROM page's session, then Start playing; from the kept ROM when there is one. False when the browser refused the dialog. */
  const pickHeartGold = (chosen: () => void): boolean => {
    if (opts.imported!.keptHeartGold !== null) return opts.imported!.convertHeartGold(), true;
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.nds,application/octet-stream', hidden: true });
    // In the page while its dialog is open: Safari can drop one that is not, with the file.
    document.body.append(input);
    input.addEventListener('cancel', () => input.remove());
    input.addEventListener('change', () => {
      input.remove();
      const file = input.files?.[0];
      if (!file) return;
      chosen();
      opts.imported!.addAddon(file);
    });
    return openFileDialog(input);
  };

  const lookDeps = (setup: ReturnType<typeof setupDeps>): LookDeps => ({
    questions: setup.look,
    now: (q) => (q === 'textSpeed' ? setup.textSpeed() : q === 'visualStyle' ? VISUAL_STYLES.indexOf(visuals.style) : MENU_STYLES.indexOf(readMenuStyle())),
    answer: setup.answer,
    showStyle(i) {
      const style = VISUAL_STYLES[i]!;
      setEnhancedVisuals(visualStyleConfig(style, visuals.angledCamera, lowPower(), storedStage(quality[style] ?? null, easeSteps(style, lowPower()))));
    },
    async preview() {
      const p = await session.lookPreview();
      preview = p;
      sizePreview();
      return {
        ...p,
        dispose() {
          preview = null;
          p.dispose();
        },
      };
    },
    showPlace(on) {
      titleRoot!.toggleAttribute('data-place', on);
      if (on) titleRoot!.prepend(mainCanvas);
      else {
        root.prepend(mainCanvas);
        applyVisuals();
      }
    },
    log: session.game.log,
  });

  /** What is off while HeartGold is missing, by name; '' when nothing waits for it. */
  const withoutHeartGold = () => {
    const { followers, character } = device.options();
    return S.mods.list([...(start?.lacking ?? []).map((m) => m.name), ...(followers === 0 ? [S.modStart.followers] : []), ...(character === 1 ? [S.modStart.look] : [])]);
  };
  /** CONTINUE with a save made with mods that are off, though not by the player: on with them, and the page opens again and goes on; or without, for good. */
  const askForMods = async (json: string, saved: string | undefined) => {
    if (!start) return;
    const { ask, next } = await modsToAsk(source, mods, json, saved);
    if (!ask.length) return;
    const yes = await askCalmly(S.modStart.turnOn(ask.map((m) => m.name)));
    if (yes === null) throw new Stayed(S.modSaves.stayed);
    if (!yes) return keepOff(ask.map((m) => m.id), source.scope);
    const err = source.remember!(next);
    if (err) throw new Error(S.game.notRemembered(err));
    store(GO_ON_KEY, '1');
    openAgain();
    await new Promise(() => {});
  };

  if (titleRecord) {
    const goOn = readStored(GO_ON_KEY) !== null;
    if (goOn) forget(GO_ON_KEY);
    const setup = setupDeps();
    // The title's CONTINUE shows (and loads) the save, or the suspend point when it is newer.
    await suspend.arrive();
    const real = await saves.get(saveSlot);
    const saved = await suspend.pick(real);
    let save: ContinueInfo | null = null;
    /** What that save holds of the options. */
    let saveOptions: Partial<DeviceOptions> = {};
    let saveProblem = '';
    let titleNote = '';
    if (saved !== undefined) {
      try {
        // Only the info panel is read here; Continue loads (and fully validates) the save.
        // An early save has no list of species seen and no play time yet (Continue migrates it); one of a cartridge played no tick here.
        const s = (saveFromJson(saved) as { state?: Partial<GameState> } | null)?.state;
        if (typeof s?.names?.player !== 'string' || (s.gender !== 'male' && s.gender !== 'female') || typeof s.tick !== 'number' || !Array.isArray(s.badges) || typeof s.pokedex?.obtained !== 'boolean')
          throw new SaveError('it has no player data');
        // MYSTERY GIFT edits the real save (never the suspend point), so it shows by that save's state.
        saveOptions = savedOptions(s.options);
        save = { player: s.names.player, gender: s.gender, minutes: s.playTime ? s.playTime.hours * 60 + s.playTime.minutes : Math.floor(s.tick / 1800), badges: s.badges.filter((b) => nsOf(b) === baseNs(session.game.registries)).length, pokedex: s.pokedex.obtained ? ((s.pokedex.seen as readonly unknown[] | undefined)?.length ?? 0) : null, mysteryGift: s.mysteryGift?.unlocked === true && real !== undefined && saved === real };
      } catch (e) {
        saveProblem = unopened(e);
      }
      // A new game's suspend point over an older adventure's save: the card shows the new one, the line says where the other is.
      if (save && real !== undefined && otherAdventure(saved, real)) {
        const name = (JSON.parse(real) as { state: { names?: { player?: unknown } } }).state.names?.player;
        if (typeof name === 'string') titleNote = S.title.unsavedAdventure(name);
      } else if (save && real !== undefined && readSave(saved)!.ticks < (readSave(real)?.ticks ?? 0)) titleNote = S.title.laterPlay;
    }
    const ahead = await copy.ahead(saved);
    if (ahead !== null) titleNote ||= S.modSaves.waits(ahead);
    if (back.length) titleNote = [S.modStart.back(S.mods.list(back.map((id) => modNames.get(id)!)), back.length > 1), titleNote].filter(Boolean).join(' ');
    await showTitle({
      record: titleRecord,
      scope: source.scope,
      registries: session.game.registries,
      ns: baseNs(session.game.registries),
      assets: source.assets,
      font: session.font,
      input,
      poll: () => pollGamepads(input),
      save,
      saveProblem: [modsProblem, saveProblem].filter(Boolean).join(' '),
      saveNote: saveProblem ? '' : titleNote,
      heartGold: heartGoldGone ? { off: withoutHeartGold, add: () => pickHeartGold(() => {}), forget: opts.imported!.goWithoutHeartGold } : null,
      newGameDefaults: { names: { ...session.game.state.names }, gender: session.game.state.gender },
      continueGame: async () => {
        // Read again: MYSTERY GIFT may have written the save since the title opened. A newer suspend point wins, once.
        const save = await saves.get(saveSlot);
        const json = (await suspend.pick(save))!;
        await askForMods(json, save);
        // One that will not load (a mod that is off) throws here and the point stays.
        if (!(await agreed(json))) throw new Stayed(S.modSaves.stayed);
        await suspend.loaded(loadable(saveFromJson(json)), json !== save);
        await session.load(json);
        backBefore = suspend.before();
        tellCheats = 0;
        // The title's CONTINUE (not a plain load): the roamers scatter, as on the DS.
        session.game.onContinue();
        ticks = 0;
        const { state } = session.game;
        track('game_continue', { ...saveProps(state), play_time: playTimeBucket(state.playTime), last_saved: lastSavedBucket(readSave(json)!.savedAt, new Date()) });
      },
      mysteryGiftSave: async () => {
        const json = (await saves.get(saveSlot))!;
        if (!(await agreed(json))) throw new Stayed(S.modSaves.stayed);
        const env = loadable(saveFromJson(json));
        // The screen edits `env.state`: checked again before it replaces the save.
        return { state: env.state, write: () => copy.replace(loadable({ ...env, savedAt: new Date().toISOString() })).then(
            () => {},
            (e: Error) => {
              throw new Error(saveWriteMessage(e), { cause: e });
            },
          ) };
      },
      today: () => session.game.clock().date,
      newGame: async (form) => {
        const settings = checkNewGame(form, session.messageChars);
        // The place CONTINUE would have gone on from, when it was never saved: this game's own will take its slot.
        const save = await saves.get(saveSlot);
        const last = await suspend.pick(save);
        if (last !== undefined && last !== save)
          await copy.settle(last).catch((e: Error) => {
            throw new Error(saveWriteMessage(e), { cause: e });
          });
        storeNewGame(settings, source.scope);
        newGameProblem = '';
        await session.reset(randomSeed(), settings);
        await suspend.loaded();
        ticks = 0;
        track('game_new', { first: last === undefined });
      },
      // The device's options as the game lists them; what a save keeps is CONTINUE's, shown muted (with no save, nothing is shown there).
      options: {
        host: {
          options: () => ({ ...device.options(), ...session.game.state.options, ...saveOptions }),
          setOption: (key, value) => {
            device.setOption(key, value);
            if (key === 'textSpeed') session.game.textSpeed = value as TextSpeedOption;
          },
        },
        settings: appSettings,
      },
      sound: session.game.sound,
      // Nothing was played yet: the suspend point stays as it is.
      onError: (e) => crash(e, 'title', { ...reimport, atTitle: true }),
      tickSound: () => session.game.sound.tick(),
      log: session.game.log,
      frame: () => session.game.state.options.frame,
      setup,
      look: lookDeps(setup),
      autoContinue: new URLSearchParams(location.search).has('continue') || goOn,
      mounted: (el) => {
        titleRoot = el;
        relayout();
        // The title draws its first frame next (from black): the splash fades out over its fade in.
        splashDone(true);
      },
    });
    titleActive = false;
    titleRoot = null;
    input.clear('keyboard');
    root.classList.remove('at-title');
    relayout();
    // The game's first picture (black still) stands where the title was: the loop draws only at the next display frame.
    try {
      render(1);
    } catch (e) {
      return fatal(e as Error);
    }
    startLoop(playHooks, true, loopStats);
    setPlayingNow(true);
  }
}
