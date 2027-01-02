/**
 * Game composition: packs → registries/labels, GameState, VM + world, the fixed 30 Hz tick, saves.
 * Headless: no DOM. The app (packages/app) renders `world` and `scripts.view()` and drives input.
 */
import { nsOf, undergroundDaily, checkClock, dailyEvents, DEFAULT_CLOCK, elapseHoneyTrees, elapsePokerus, fieldSeed, hasFieldSystems, newDailyRandom, emptyBag, emptyDaycare, evolutionTarget, Prng, withClock, type VillaDaily, type Button, type ClockTime, type Id, type LabelOverride, type LoadedPacks, type PackData } from '@opensinnoh/core';
import {
  BOX_SIZE,
  DEFAULT_DEVICE_OPTIONS,
  dexOf,
  levelEvolutionTrigger,
  DEFAULT_WALLPAPERS,
  PLAY_HOURS_MAX,
  firstFreeBox,
  newPoketchState,
  newMapHistory,
  newRoamerState,
  poketchRuns,
  markSeen,
  newGameRecord,
  newFashionCase,
  newSealCase,
  newTvState,
  tvDaily,
  tvTimeSlot,
  DRESS_UP_PHOTOS,
  trainerIdFor,
  type AppHost,
  type AppModel,
  type AppResult,
  type AppView,
  type Battle,
  type BattleChoice,
  type BattleLogEntry,
  type BattleOutcome,
  type BattleResult,
  type BattleSetup,
  type CreateApp,
  type CreateBattle,
  type CreateContestMoveAnimation,
  type CreatePoketch,
  type CreateScriptRunner,
  type CreateWorld,
  type DeviceOptions,
  type GameSnapshot,
  type FrontierRun,
  type GameState,
  type InputFrame,
  type Labels,
  type MapEntry,
  type MapPopupView,
  type BlackOutView,
  inHgssLook,
  isSavedOption,
  fillVars,
  parseTextMarkup,
  type PoketchModel,
  type PoketchView,
  type PoketchAppRecord,
  type NewGame,
  type Registries,
  type SaveEnvelope,
  type SaveWrite,
  type ScriptRunner,
  type WildBattleMode,
  type EvolutionMode,
  type World,
  type AudioOutput,
  JOURNAL_EVENT,
  journalDate,
  journalOpensOnContinue,
  journalOwned,
  openJournalPage,
  type JournalDate,
  journalEvent,
  levelCap,
  levelledTrainers,
  blackOutZone,
  cheatsNow,
  gameTables,
  scriptGame,
} from '@opensinnoh/contracts';
import { countBattle, elapseBerryMinutes, frontierState, leaveUnionRoomOfOldSave, newBerryPatches, recordBattle, shayminClockRevert, shayminToLand, tarnishBadges } from '@opensinnoh/services';
import { repelPrompt } from './repel-prompt.ts';
import { followerTalk } from './follower-talk.ts';
import { clearPartnerTrainer, partnerOfOldSave } from './partner.ts';
import { flagSeen } from './battle-dex.ts';
import { exitLocation, fieldMoveError, fieldMoveStart, flyDestination, isTaskMove, lastCenterCheck, systemFlag, teleportDestination, usableFieldMoves } from './field-moves.ts';
import { applyButtonMode, InputState } from './input.ts';
import { fieldItemCheck, unregisterGoneItems, useFieldItem, useRegisteredItem, type FieldItemDeps } from './field-items.ts';
import { MapPopupState } from './map-popup.ts';
import { moments } from './moments.ts';
import { loadGamePacks, objectsOf, savedPacks } from './packs.ts';
import { canonicalSave, checkSave, cloneState, type PackChange } from './save.ts';
import { createSaveMoments, type SaveMoment } from './save-moment.ts';
import { encounterSeed } from './save-migrations.ts';
import { SoundSystem } from './sound.ts';
import { applyBattleResult } from './battle-result.ts';
import { battleBgm, redHp, SEQ_SE_DP_HINSI, victoryBgm, type BattleMusic } from './battle-music.ts';
import { clockChanged, newGameTime, updateGameTime } from './game-time.ts';
import { CountingStubLog } from './stub-log.ts';
import { ModApps, type ModFileReader, type SandboxLoader } from './mod-apps.ts';
import { clearGameSave, continueAtStart, formDetectionOfOldSave, journalOfOldSave, SAVED_AT, saveScreenStep, startClearGame, startLeagueClear, type ClearPhase } from './clear-game.ts';

export interface NewGameOptions {
  names: { player: string; rival: string };
  gender: 'male' | 'female';
}

/** Text speed option (decomp enum OptionsTextSpeed): slow, mid, fast. */
export type TextSpeedOption = 0 | 1 | 2;
/** Frames per character for each option (decomp Options_TextFrameDelay: TEXT_SPEED_SLOW 8, NORMAL 4, FAST 1). */
export const TEXT_FRAME_DELAY: Record<TextSpeedOption, number> = { 0: 8, 1: 4, 2: 1 };

export interface GameOptions {
  packs: readonly PackData[];
  createWorld: CreateWorld;
  createScriptRunner: CreateScriptRunner;
  /** The battle engine (packages/battle), given directly (headless) … */
  createBattle?: CreateBattle;
  /** … or loaded on the first battle (the app's lazy chunk). The game does not tick while it loads. */
  loadBattle?: () => Promise<CreateBattle>;
  /**
   * The contests' move animations (packages/battle `createContestMoveAnimation`), given directly (headless) or loaded
   * with the battle engine's chunk: the contest app does not tick while it loads. Without either, acts have none.
   */
  createContestAnimation?: CreateContestMoveAnimation;
  loadContestAnimation?: () => Promise<CreateContestMoveAnimation>;
  /**
   * The menu apps (packages/menus `createApp`). With it, X or Start on an idle field opens the start
   * menu and script ops open apps; without it the game has no menus and a script that opens an app throws.
   */
  createApp?: CreateApp;
  /**
   * The device: its stored options and where the start menu's SAVE writes. Default: options in memory
   * (the DS defaults) and a save that is only validated (headless runs have no save slot).
   */
  device?: GameDevice;
  seed: number;
  /** Overrides the newGame record's names and gender (the naming screen). */
  newGame?: NewGameOptions;
  log?: CountingStubLog;
  /** Clock for `savedAt` only; never used by game logic. */
  now?: () => string;
  /** The device's text speed option (default mid, the DS default). Not saved: replays print at mid. */
  textSpeed?: TextSpeedOption;
  /**
   * The game clock (the DS RTC): the app passes the device's local time; default frozen at DEFAULT_CLOCK
   * (headless runs, tests and replays). Game logic reads the clock only through this.
   */
  clock?: () => ClockTime;
  /** Where the sound system sends what to play (the app's AudioWorklet synth); none headless. */
  audio?: AudioOutput;
  /**
   * The Pokétch (packages/menus `createPoketch`): stepped on every field tick while it runs (enabled, an
   * app registered, not hidden), with the panel touch. Without it the game has no Pokétch device (its state
   * still counts steps).
   */
  createPoketch?: CreatePoketch;
  /**
   * 0.54.0. Reads a mod file (an `AssetRef`) as text: the mod Pokétch apps' code (`poketchApps`), loaded by
   * `loadModCode`. Needed only when the packs have such an app.
   */
  modFiles?: ModFileReader;
  /**
   * 0.55.0. Loads the sandbox the mod Pokétch apps' code runs in (packages/sandbox: `loadWorkerSandboxEngine` in the
   * browser, which bounds a call's time; `loadSandboxEngine` headless). Needed only when the packs have such an app.
   */
  modSandbox?: SandboxLoader;
  /**
   * Milliseconds (`performance.now`), to turn off a mod Pokétch app that slows the game down all the time, for this
   * session (mod-apps.ts `APP_TIME`). Only for normal play: without it (headless, replays) nothing depends on real time.
   */
  modClock?: () => number;
  /**
   * 0.54.0. A mod Pokétch app failed and is off (the app tells the player). Default: console.error. 0.55.0: `saved`, off
   * in the save (`PoketchState.appsOff`) until its mod is updated; else off for this session (the browser stopped a call,
   * the sandbox could not load, or the app was slow all the time).
   */
  modAppFailed?: (app: PoketchAppRecord, error: Error, saved: boolean) => void;
}

export interface GameDevice {
  options(): DeviceOptions;
  setOption(key: keyof DeviceOptions, value: number): void;
  /** Writes a save the game made and checked (`checkSave`). The write to wait for; nothing when it is written at once. */
  persist(save: SaveEnvelope, from: SaveFrom): SaveWrite | void;
  /**
   * A save failed its check and is not written, so the last one stays: reports `error` and returns the player's words.
   * The SAVE screen (`menu`) shows them; for the others the device does.
   */
  saveRefused(error: Error, from: SaveFrom): string;
}

/** What made a save: the start menu's SAVE, a script (`try_save_game`, after its question), or the game clear (unasked). */
export type SaveFrom = 'menu' | 'script' | 'clear';

/** Device options in memory (the contract defaults, or these), saves validated only (headless runs). */
export function memoryDevice(set: Partial<DeviceOptions> = {}): GameDevice {
  const options = { ...DEFAULT_DEVICE_OPTIONS, ...set };
  return {
    options: () => options,
    setOption: (key, value) => void (options[key] = value),
    persist: () => {},
    saveRefused: (error) => error.message,
  };
}

/** A tick with nothing pressed (the field while a talk holds the player). */
const NO_INPUT: InputFrame = { held: [], pressed: [], touch: null };
/** The item wheel (OpenSinnoh): Y held this many ticks on the idle field opens it. */
const WHEEL_HOLD = 8;

/** decomp SEQ_SE_DP_WIN_OPEN: the start menu opening (FieldSystem_ShowStartMenu → StartMenu_Init). */
const SEQ_SE_DP_WIN_OPEN = 1533;
/** Decomp FLAG_ON_CYCLING_ROAD, and SEQ_PL_BICYCLE, which its script plays there (set_cycling_bgm). */
const FLAG_ON_CYCLING_ROAD = 2452;
const SEQ_PL_BICYCLE = 1189;

/** Buttons that open the start menu on an idle field (decomp FieldInput: X; Start too, here). */
const OPENS_MENU = ['x', 'start'] as const;
/**
 * Apps drawn over the running field map (decomp field tasks: the start menu, the save prompt, the shop, the
 * Underground's menus; OpenSinnoh's item wheel). Every other app replaces the field map (FieldMap_Exit), which stops
 * the weather's sound.
 */
const FIELD_APPS: ReadonlySet<string> = new Set(['start-menu', 'save', 'mart', 'ug-menu', 'ug-vendor', 'ug-trap', 'ug-base', 'ug-pc', 'item-wheel']);
/** The blackout screen's fades (decomp sub_020529C4: StartScreenFade 8 steps of 1 frame each way; ExecScreenFade runs once a tick). */
const BLACK_OUT_FADE = 8;
/** The screen stays black this many ticks after a lost battle for its script to call the blackout; one that goes on instead (a mod's) gets the field back. */
const BLACK_OUT_CALL = 10;
/** FieldTask_BlackOutFromBattle: Sound_FadeOutBGM(0, 20). */
const BLACK_OUT_BGM_FADE = 20;

/** Decomp: after a win, a catch or a flight, the Pokémon that levelled may evolve before the field returns. */
const evolves = (outcome: BattleOutcome): boolean => outcome === 'won' || outcome === 'caught' || outcome === 'fled';

export interface Game {
  readonly registries: Registries;
  readonly labels: Labels;
  readonly loadOrder: LoadedPacks['order'];
  readonly overrides: readonly LabelOverride[];
  readonly log: CountingStubLog;
  /** The live, mutable state shared by the VM and the world. */
  readonly state: GameState;
  readonly world: World;
  readonly scripts: ScriptRunner;
  /** Battles so far (real, and the VM's logged stubs). Not saved: a new game clears it, loading a save keeps it. */
  readonly battles: readonly BattleLogEntry[];
  /** The running battle (battle mode: the field and VM do not tick), null in the field or while the engine loads. */
  readonly battle: Battle | null;
  /** A battle was started and has not ended (it may still be loading its engine). */
  inBattle(): boolean;
  /** The start menu's EXIT asked to go back to the title screen (after its save question): true once, then cleared. */
  takeQuitRequest(): boolean;
  /** The setup of the battle started and not ended (the app preloads its art from it), else null. */
  battleSetup(): BattleSetup | null;
  /** Answers the running battle's prompt (`Battle.choose`); throws when no battle waits. */
  battleChoose(choice: BattleChoice): void;
  /**
   * Wild encounters battle (default), flee without a battle (replay `wild flee`), or battle
   * and are fought by the replay's waits (`wild auto`; the game itself treats it as `battle`). `reset` restores `battle`.
   */
  wildBattles: WildBattleMode;
  /** How the replay's waits treat the evolution scene (replay `evolve …`; `reset` restores `manual`). Not game logic. */
  evolutions: EvolutionMode;
  /**
   * 0.54.0. Resolves once the mod Pokétch apps' code is loaded (the sandbox and each app's module; at once without
   * such apps). Call it before the game ticks: a mod app that runs before throws. Replays and the app await it.
   */
  loadModCode(): Promise<void>;
  /** Resolves once the battle engine (and the contests' move animations) are loaded (starting the load if needed); replays call it up front. */
  loadBattleEngine(): Promise<void>;
  press(button: Button): void;
  release(button: Button): void;
  touch(x: number, y: number): void;
  untouch(): void;
  /** Taps an element of the open menu app on the next tick (`InputFrame.tap`). */
  tap(id: string): void;
  /** The open menu app's view, or null: built once a tick, so ask again after one. While an app is open the field and the VM do not step. */
  app(): AppView | null;
  /** The open app stands in the field map's place (decomp FieldMap_Exit), not over it: nothing on the map moves until it closes. */
  mapReplaced(): boolean;
  /** The map-name popup over the field, or null (not saved). */
  mapPopup(): MapPopupView | null;
  /** The blackout screen (0.19.0), or null. */
  blackOutScreen(): BlackOutView | null;
  /**
   * What stands between a battle and the field, from the first tick of the battle's exit until it is on the screen (the
   * evolution: until its scene is over): the screen stays black for it. Null when the field comes back, and for the
   * Battle Frontier's battles, whose own scene goes on.
   */
  afterBattle(): 'evolution' | 'blackout' | null;
  /** What the Pokétch shows, or null while it does not run (not enabled, no app, hidden) or the game has none. */
  poketch(): PoketchView | null;
  /** One 30 Hz tick: input → triggers → vm.step → world.step. */
  tick(): void;
  /** One tick with an input frame sampled elsewhere (the app's own input sources); same order as `tick`. */
  step(frame: InputFrame): void;
  advance(ticks: number): void;
  snapshot(): GameSnapshot;
  /** No script runs, the world is idle and no menu app is open. */
  canSave(): boolean;
  /** Throws while a script runs, the world is busy or a menu app is open. */
  save(): SaveEnvelope;
  /**
   * A place to go on from while the player walks without a pause, so that `canSave` is never true after a tick: the state
   * now when it can be saved, else as it was between two steps since the last call, else null (ask again later).
   * A plain copy: `canonicalSave` before it is written.
   */
  moment(): SaveEnvelope | null;
  /**
   * `moment`, read, checked and written a little each tick (save-moment.ts): `read` it once a tick until it is whole. The
   * game reads the rest itself before it runs anything that may change what is not read yet. `again`: also reads what only
   * an app, a script or a battle can change when none has run since the last moment, as one that is written does.
   */
  readMoment(again?: boolean): SaveMoment | null;
  /**
   * The Battle Frontier challenge under way as the player would go on with it now (docs/decisions.md), whole; null outside
   * one. A new one each time the challenge has got further.
   */
  challengeMoment(): SaveMoment | null;
  /** A save of this game as a moment of it. */
  momentOf(save: SaveEnvelope): SaveMoment;
  /**
   * Validates strictly (shape, pack set, ids) and re-enters the saved map as a loaded save (decomp
   * FieldTask_LoadSavedGameMap). `arrival` enters it as a map change instead (the replay `warp` setup). Says which mods
   * the save took on or left behind (save.ts `savePackChange`).
   */
  load(envelope: unknown, entry?: MapEntry): PackChange;
  /**
   * The player's CONTINUE from the title, after `load` (decomp FieldTask_LoadSavedGameMap): the roamers scatter
   * (World `continued`). Replays and their save round trips load without it.
   */
  onContinue(): void;
  /**
   * 0.30.0. Opens Mystery Gift over the idle field: the screen the title's MYSTERY GIFT runs on the save, for replays
   * (`open mystery-gift`), which cannot reach the title. Throws when a script, an app or the world is busy.
   */
  openMysteryGift(): void;
  /** Fresh new game (same packs), with a new seed and new names/gender if given (kept for later resets). */
  reset(seed?: number, newGame?: NewGameOptions): void;
  /**
   * The save `clear_game` wrote (what the title's CONTINUE loads after the reset), or null. Once the clear's
   * credits end the game has reset (snapshot `reset`): it no longer ticks until a load or a new game.
   */
  resetSave(): SaveEnvelope | null;
  /** The clear's credits have ended: the game has reset (snapshot `reset`). */
  hasReset(): boolean;
  /** The text speed option; applies from the next message. */
  textSpeed: TextSpeedOption;
  /** The game clock now (the option's clock, or the frozen one `setClock` set). */
  clock(): ClockTime;
  /**
   * Freezes the clock at a date (`yyyy-mm-dd`) and/or time (`hh:mm`, seconds 0); the other part stays as
   * the clock reads now. Kept until the next `reset`, which restores the option's clock (replay `date`/`time`).
   */
  setClock(date?: string, time?: string): void;
  /** The sound system (contracts `AudioHost`); deterministic, it runs headless too. */
  readonly sound: SoundSystem;
  /** Where the sound system sends what to play (set by the app once its audio exists). */
  audioOutput: AudioOutput | null;
  /**
   * Uses a party Pokémon's field move as from the party menu (decomp FieldMoves_SetUsableMoves, then the
   * `FIELD_MOVES` script, which starts on the next tick). Throws when it is not usable now. Fly needs the Town Map's
   * chosen location (`TownMap.locations` index); Fly and Teleport start the world's field task.
   */
  useFieldMove(slot: number, move: Id, location?: number): void;
  /** The field moves usable now, per party slot (what the party menu would offer). */
  usableFieldMoves(): { slot: number; move: Id }[];
}

/**
 * A new game's state. The weather is the start zone's header weather (the world resolves yearly values on
 * entry). The trainer id comes from the seed through its own mix (decomp: a random u32 at new game), so
 * the main stream starts where it always did. The clock fields start at `now` (decomp GameTime_Clear); the
 * daily random takes the field stream's first draw (decomp InitializeNewSave: RecordMixedRNG's
 * player override seeded from MTRNG_Next).
 */
export function newGameState(record: NewGame, registries: Pick<Registries, 'zones' | 'texts'>, order: Readonly<GameState['packs']>, seed: number, options?: NewGameOptions, now: ClockTime = DEFAULT_CLOCK): GameState {
  const zone = registries.zones.get(record.zone);
  if (!zone) throw new Error(`newGame ${record.id}: unknown zone ${record.zone}`);
  const boxes = record.boxNames.map((text, i) => {
    const name = registries.texts.get(text);
    if (!name) throw new Error(`newGame ${record.id}: unknown box name text ${text}`);
    return { name: name.text, wallpaper: i % DEFAULT_WALLPAPERS, slots: Array.from({ length: BOX_SIZE }, () => null) };
  });
  const fieldRng = new Prng(fieldSeed(seed));
  const dailyRandom = newDailyRandom(fieldRng.next());
  return {
    schemaVersion: 27,
    packs: order.map((p) => ({ ...p })),
    names: { ...(options?.names ?? record.names) },
    gender: options?.gender ?? record.gender,
    trainerId: trainerIdFor(seed),
    flags: {},
    vars: {},
    party: [],
    boxes,
    currentBox: 0,
    money: record.money,
    bag: emptyBag(record.pockets),
    player: { zone: record.zone, x: record.x, z: record.z, y: 0, facing: record.facing },
    objects: [],
    hasPartner: false, runningShoes: false,
    follower: null,
    rng: new Prng(seed).save(),
    fieldRng: fieldRng.save(),
    seed,
    encounterRng: new Prng(encounterSeed(seed)).save(),
    badges: [],
    pokedex: { obtained: false, national: false, seen: [], caught: [], forms: {} },
    poketch: newPoketchState(),
    playerState: 'walk',
    cyclingGear: 0,
    weather: zone.weather,
    specialLocation: null,
    previousZone: null,
    platformLift: null,
    mapFeatures: null,
    gameTime: { ...newGameTime(now), dailyRandom },
    tick: 0,
    startDate: now.date,
    playTime: { hours: 0, minutes: 0, seconds: 0 },
    coins: 0,
    registeredItem: null,
    wallpapersUnlocked: 0,
    repel: 0,
    poisonSteps: 0,
    mapHistory: newMapHistory(),
    records: { score: 0, hallOfFame: null, timesLinked: 0, linkBattleWins: 0, linkBattleLosses: 0, linkTrades: 0, counts: {} },
    signature: null,
    options: savedOptions(DEFAULT_DEVICE_OPTIONS),
    daycare: emptyDaycare(),
    roamers: newRoamerState(),
    hallOfFame: { total: 0, entries: [] },
    berryPatches: record.berries ? newBerryPatches(record.berries) : [],
    poffins: [],
    fashionCase: newFashionCase(),
    sealCase: newSealCase(),
    contestPhotos: [null, null, null, null, null],
    journal: [],
    tv: newTvState(),
    dressUpPhotos: Array.from({ length: DRESS_UP_PHOTOS.count }, () => null),
    unlockedToughWords: 0,
    mailbox: [],
  };
}

/** The options saved with the game (all but text speed). */
export function savedOptions(o: DeviceOptions): GameState['options'] {
  return { sound: o.sound, battleScene: o.battleScene, battleStyle: o.battleStyle, buttonMode: o.buttonMode, frame: o.frame };
}

/** Decomp PlayTime_IncrementOneSecond: stops at 999:59:59. */
export function addPlaySecond(p: GameState['playTime']): void {
  if (p.hours >= PLAY_HOURS_MAX && p.minutes === 59 && p.seconds === 59) return;
  if (++p.seconds < 60) return;
  p.seconds = 0;
  if (++p.minutes < 60) return;
  p.minutes = 0;
  p.hours++;
}

/**
 * A part of the game that may come in a chunk of its own (`from`), loaded once however often it is asked for. A failed
 * load is forgotten when the next one starts, so a dropped connection costs nothing once it is back.
 */
function lazyPart<T>(name: string, given: T | undefined, from: (() => Promise<T>) | undefined) {
  let part: T | null = given === undefined ? null : given;
  let loading: Promise<void> | null = null;
  let error: Error | null = null;
  return {
    load(): Promise<void> {
      if (part || !from) return Promise.resolve();
      error = null;
      return (loading ??= from().then(
        (p) => void (part = p),
        (e: unknown) => {
          error = e instanceof Error ? e : new Error(String(e));
          loading = null;
          throw error;
        },
      ));
    },
    /** The part, or null while it loads. Throws when the load failed (a stale build after a deploy): never a frozen game. */
    get(): T | null {
      if (error) throw new Error(`${name} failed to load: ${error.message}`, { cause: error });
      return part;
    },
  };
}

export function createGame(options: GameOptions): Game {
  const { registries, labels, loaded } = loadGamePacks(options.packs);
  const records = [...registries.newGame.values()];
  if (records.length !== 1) throw new Error(`expected exactly one newGame record, found ${records.length}`);
  const record = records[0]!;
  const ns = nsOf(record.id);
  const log = options.log ?? new CountingStubLog();
  const modApps = new ModApps([...registries.poketchApps.values()], options.modFiles, options.modSandbox, options.modAppFailed ?? ((app, e) => console.error(`mod Pokétch app ${app.id} is off: ${e.message}`)), options.modClock);
  // eslint-disable-next-line no-restricted-syntax -- a save's `savedAt`: the machine's clock, which the game never reads.
  const now = options.now ?? (() => new Date().toISOString());
  const input = new InputState();
  let seed = options.seed;
  let newGameOptions = options.newGame;
  let state!: GameState;
  /**
   * With the item wheel on (OpenSinnoh), the ticks Y has been held since its press on the idle field (null: not held).
   * Nothing else runs meanwhile, and no save falls inside it.
   */
  let yHeld: number | null = null;
  let world!: World;
  let scripts!: ScriptRunner;
  let battles: BattleLogEntry[] = [];
  let textSpeed: TextSpeedOption = options.textSpeed ?? 1;
  const engine = lazyPart('battle engine', options.createBattle, options.loadBattle ?? (() => Promise.reject(new Error('this game has none (GameOptions.createBattle or loadBattle)'))));
  /** The contests' move animations (null without either option: acts have none), in the battle engine's chunk when the game loads it lazily. */
  const contestAnimation = options.createContestAnimation || options.loadContestAnimation ? lazyPart('contest animations', options.createContestAnimation, options.loadContestAnimation) : null;
  /** The battle started by `FieldHost.startBattle`: its setup and seed, and the engine's battle once created. */
  let battle: { setup: BattleSetup; seed: number; run: Battle | null; redHp: { flag: number; delay: number }; decided?: true } | null = null;
  let lastResult: BattleResult | null = null;
  /** The tick a battle ended on whose loss its script answers with the blackout, or null. */
  let lostAt: number | null = null;
  let wildBattles: WildBattleMode = 'battle';
  let evolutions: EvolutionMode = 'manual';
  /**
   * The blackout after a lost battle: the warp, the black screen (`screen`: its ticks, fading out once A/B), the recover script.
   * Not saved (saves need an idle field).
   */
  let blackOut: { phase: 'pending' | 'screen' | 'warping'; label: Id; text: string; t: number; out: boolean } | null = null;
  const device = options.device ?? memoryDevice();
  const fieldHms = () => device.options().fieldHms === 0;
  const capNow = () => (device.options().levelCap === 0 ? levelCap(registries, state) : undefined);
  /**
   * The open menu app; `script` when a script op waits on it, `evolution` for the evolution scene after a
   * battle. Not saved (saves happen without one).
   * `journalRoll`: the journal the load opened (Journal_CheckOpenOnContinue); today's page opens when it closes.
   */
  let app: { model: AppModel; name: string; script: boolean; evolution?: true; underground?: true; journalRoll?: JournalDate; settled?: AppResult } | null = null;
  /** The game clear (clear-game.ts): its phase and whether its credits may be skipped. Not saved (it ends in a reset). */
  let clear: ClearPhase | null = null;
  /** The save the clear wrote (kept across the reset for CONTINUE; null when it failed its check); also the Battle Tower's save before its reset. */
  let clearSave: SaveEnvelope | null = null;
  /** A save exists for this game (loaded from one, or written since): `check_save_type`'s answer. */
  let hasSave = false;
  /** The last save written (the one CONTINUE loads after a script's reset, BT_FUNC_RESET_SYSTEM). */
  let lastSave: SaveEnvelope | null = null;
  /** Writes the game's save. One that would not load again is refused (it throws the player's words), and the save in the slot stays. */
  const persist = (env: SaveEnvelope, from: SaveFrom): SaveWrite | void => {
    try {
      checkSave(env, registries, loaded.order, labels);
    } catch (e) {
      throw new Error(device.saveRefused(e as Error, from), { cause: e });
    }
    const write = device.persist(env, from);
    hasSave = true;
    lastSave = env;
    return write;
  };
  /** After a battle: the party slots still to check for a level-up evolution (decomp leveledUpMonsMask). */
  let evolving: number[] = [];
  /** A battle was lost, and its script has not blacked out yet, nor ended. */
  let afterLoss = false;
  /** X/Start arrived mid-step: the start menu opens once the field is idle (as on the DS). */
  let pendingMenu = false;
  /** The Pokétch device (not saved: a load or new game starts it afresh, as the DS's power-on does). */
  let poketch: PoketchModel | null = null;
  /** The field map's loads the Pokétch has seen, and whether a battle or a full-screen app replaced the map since. */
  let poketchLoads = 0;
  let fieldReplaced = false;
  /** The open app's view this tick, once asked for (`Game.app`): a big one (the Pokédex's rows) is a millisecond's work, and many ask. */
  let appView: AppView | null = null;
  const popup = new MapPopupState();
  /** The mods' scripts at a step, a catch and a battle's end. */
  const modMoments = moments({ registries, state: () => state, scripts: () => scripts });
  /** The zone and map-load count after the last tick: a new load is a warp, a new zone alone a crossing. */
  let seen: { zone: Id; loads: number } | null = null;
  const zoneOf = (id: Id) => {
    const z = registries.zones.get(id);
    if (!z) throw new Error(`unknown zone ${id}`);
    return z;
  };
  const watchZone = () => {
    const now = { zone: state.player.zone, loads: world.loads };
    const before = seen;
    seen = now;
    // FieldSystem_InitFlagsOnMapChange, FieldSystem_InitFlagsWarp: a flute's effect ends with the zone.
    if (before && (before.loads !== now.loads || before.zone !== now.zone)) delete state.flute;
    // The binoculars' temporary map changes request no location name (Task_GreatMarshLookout uses FieldTransition_StartMap).
    if (world.lookoutView()) return now.loads;
    // A lift or a waterfall between the Distortion World's floors shows no name (FieldMap_ChangeZoneDistortionWorld).
    const floor = before && registries.distortionRooms.get(before.zone);
    if (floor && (floor.next === now.zone || floor.previous === now.zone)) return now.loads;
    // The ways into and out of the Underground ask for none either: the DS does so only in its warp and fly transitions
    // (FieldSystem_RequestLocationName), not in FieldTask_MapChangeToUnderground and _FromUnderground.
    const under = newGameRecord(registries).underground?.zone;
    if (under && (now.zone === under || before?.zone === under)) {
      popup.hide();
      return now.loads;
    }
    if (before?.loads !== now.loads) popup.arrived(zoneOf(now.zone));
    else if (before.zone !== now.zone) popup.crossed(zoneOf(before.zone), zoneOf(now.zone));
    return now.loads;
  };
  const optionClock = options.clock ?? (() => DEFAULT_CLOCK);
  /** The clock game logic reads; `setClock` freezes it, a reset restores the option's. */
  let clockSource = optionClock;
  const clock = (): ClockTime => checkClock(clockSource());
  let sound!: SoundSystem;
  /** A battle or victory music pick as a sequence: Platinum's by decomp number, HeartGold's by id. */
  const musicSequence = (m: BattleMusic): Id | null => (typeof m === 'number' ? sound.sequenceBySource(m) : m);
  const newSound = (output: AudioOutput | null) =>
    new SoundSystem({
      registries,
      log,
      hour: () => state.gameTime.now.hour,
      field: () => ({ surfing: state.playerState === 'surf', cycling: state.playerState === 'cycle', radar: !blackOut && world.radarPatches() !== null }),
      flag: (id) => {
        const f = registries.flags.get(id);
        if (!f) throw new Error(`sound: unknown flag ${id}`);
        return state.flags[id] ?? f.initial;
      },
      output,
    });
  sound = newSound(options.audio ?? null);
  /** The zone and map load the sound system last saw (zone BGM changes). */
  let heard = { zone: '' as Id, loads: -1 };
  /** A map load plays the zone's BGM; walking into another zone fades to its BGM (decomp field_bgm.c). */
  const hearZone = (loads: number) => {
    if (loads !== heard.loads) sound.playForZone(state.player.zone);
    else if (state.player.zone !== heard.zone) sound.zoneChanged(state.player.zone);
    heard = { zone: state.player.zone, loads };
  };

  /** The game owns the PRNG; its state lives in `state.rng` so saves and replays carry it. */
  const rng = () => {
    const prng = Prng.from(state.rng);
    const value = prng.next();
    state.rng = prng.save();
    return value;
  };

  const wire = (next: GameState) => {
    state = next;
    input.clear();
    yHeld = null;
    app = null;
    clear = null;
    resumed = false;
    evolving = [];
    afterLoss = false;
    pendingMenu = false;
    momentAsked = false;
    momentKept = reading = challenge = null;
    poketch = null;
    // Fresh sandboxes for the mod apps' code: nothing of a module's own variables carries into a new game or a save.
    modApps.reset();
    pendingFieldMove = null;
    pendingCenter = false;
    modMoments.clear();
    popup.hide();
    seen = null;
    const battleLog = (entry: Omit<BattleLogEntry, 'tick'>) => void battles.push({ tick: state.tick, ...entry });
    battle = null;
    lastResult = null;
    lostAt = null;
    blackOut = null;
    // The sound system is not saved: a new game or a loaded save starts from silence (decomp: the field
    // map load plays the zone's BGM).
    sound = newSound(sound.output);
    sound.output?.send({ op: 'stop-all' });
    heard = { zone: '' as Id, loads: -1 };
    // The in-script save (CommonScript_SaveGame) and the Battle Tower's reset (BattleTower_ResetSystem: OS_ResetSystem,
    // so CONTINUE loads the save just written, as after the clear).
    const saves = {
      exists: () => hasSave,
      write: () => {
        try {
          return persist(envelope(), 'script') ?? true;
        } catch (e) {
          log.stub('save:script-save-failed', `the in-script save failed: ${(e as Error).message}`);
          return false;
        }
      },
      reset: () => {
        if (!lastSave) throw new Error('reset: no save was written to continue from');
        clearSave = lastSave;
        clear = { phase: 'reset', skippable: false };
      },
      keep: (run: FrontierRun | null) => {
        challenge = run && saveMoment(inChallenge(run), afterLastSave());
        while (challenge && !challenge.read());
      },
    };
    scripts = options.createScriptRunner({ registries, labels, state, field: () => world, rng, textSpeed: () => TEXT_FRAME_DELAY[textSpeed], fieldHms, levelCap: capNow, log, battleLog, clock, audio: sound, saves });
    const start = (asked: BattleSetup) => {
      const setup = asked.wild.length && asked.kind !== 'tutorial' && cheatsNow(state)?.shiny ? { ...asked, wild: asked.wild.map((w) => (w.roamer ? w : { ...w, shiny: true as const })) } : asked;
      if (battle) throw new Error('startBattle: a battle is already running');
      lastResult = null;
      // HeartGold's base has no record tables yet.
      if (record.gameRecords && !setup.frontier) countBattle(state, registries, setup.kind);
      if (setup.kind === 'wild' && wildBattles === 'flee') {
        log.stub('battle:wild-flee', 'replay "wild flee": the wild Pokémon is met and the player flees without a battle');
        battleLog({ kind: 'wild', trainers: [], species: setup.wild.map((w) => w.species), result: 'fled' });
        const roamer = setup.wild[0]!.roamer;
        lastResult = { outcome: 'fled', turns: 0, ballsThrown: 0, defeated: 0, party: state.party, money: state.money, bag: state.bag, caught: null, seen: [], levelled: [], ...(roamer && { roamer: { hp: roamer.hp, status: roamer.status } }) };
        return;
      }
      readOn();
      // Decomp: a wild Pokémon is seen when the battle starts.
      for (const w of setup.wild) markSeen(state, w.species, null);
      battle = { setup, seed: rng(), run: null, redHp: { flag: 0, delay: 0 } };
      // EncEffects_BGM: the battle BGM starts with the encounter effect; the field BGM pauses. A static encounter's own music wins.
      sound.playBattleBgm(setup.music ?? musicSequence(battleBgm(setup, registries, state.player.zone)));
      // A load that fails shows at the next battle tick.
      engine.load().catch(() => {});
    };
    // FieldTask_BlackOutFromBattle: FieldBGM_Stop, and the map's song once its text has closed (`blackOutStep`).
    const mapLoaded = (zone: Id, loads: number) => {
      if (blackOut) sound.stopAllSequences();
      else sound.playForZone(zone);
      heard = { zone, loads };
    };
    const worldDeps = { audio: sound, mapLoaded, registries, state, scripts, log, battleLog, battles: { start, done: () => lastResult, blackOut: startBlackOut }, clock, followers: () => device.options().followers === 0, followerWalkInPlace: () => device.options().followerStyle === 1, autoRun: () => device.options().autoRun === 0, fieldHms, hgssCharacter: () => device.options().character === 1, stepMoment: () => modMoments.stepped() };
    world = options.createWorld(worldDeps);
  };

  /**
   * The people mods brought to the player's map since the save (local ids). A loaded map has only the people it was saved
   * with, and its transition script, which may show or hide them, does not run (World `enter`). So the map is entered on a
   * copy of `next`, as if the player came back to it, and `next` gets these people's hide flags from there and nothing else:
   * the player's place, everyone else and the scenes stay as saved. What the save says of an updated mod's people stays too.
   */
  const newcomers = (next: GameState, change: PackChange): Set<number> => {
    const idsOf = (mods: readonly string[]) => new Set(mods.map((m) => m.slice(0, m.indexOf('@'))));
    const [added, updated] = [idsOf(change.added), idsOf(change.updated)];
    const { id, events } = zoneOf(next.player.zone);
    const mods = options.packs.filter(({ manifest: m }) => m.base !== undefined && (added.has(m.id) || updated.has(m.id)));
    const people = new Set(mods.flatMap((p) => [...objectsOf(p, id)]));
    const flags = events.objects.flatMap(({ localId, hideFlag: f }) => (f && people.has(localId) && (added.has(nsOf(f)) || (updated.has(nsOf(f)) && !(f in next.flags))) ? [f] : []));
    if (!flags.length) return people;
    const output = sound.output;
    sound.output = null;
    wire(cloneState(next));
    world.enter('arrival');
    for (const f of flags) {
      const hidden = state.flags[f];
      if (hidden === undefined) delete next.flags[f];
      else next.flags[f] = hidden;
    }
    sound.output = output;
    return people;
  };

  /**
   * Goes on with the Frontier challenge in a kept place. The field is entered as from a save, but as no time has passed
   * for the challenge, nothing a CONTINUE does to a game (the days gone by, the journal) comes before it.
   */
  const goOn = (next: GameState, run: FrontierRun) => {
    wire(next);
    resumed = true;
    world.enter('load');
    const { battle: fought } = run;
    if (fought) lastResult = { ...fought, ballsThrown: 0, defeated: 0, money: state.money, bag: state.bag, caught: null, seen: [], levelled: [] };
    hearZone(watchZone());
    scripts.challenge!.resume(run);
  };

  const startNew = () => {
    battles = [];
    wire(newGameState(record, registries, savedPacks(loaded.order), seed, newGameOptions, clock()));
    if (record.label) scripts.runImmediate({ label: record.label, zone: record.zone, source: 'new-game' });
    world.enter('arrival');
    hearZone(watchZone());
  };

  /** The blackout spawn: the last one entered by a warp, else the default (spawn 1). */
  const startBlackOut = () => {
    if (blackOut) throw new Error('blackOut: a blackout is already under way');
    modMoments.clear();
    blackOut = { phase: 'pending', label: blackOutZone(registries, state).blackOut.label, text: '', t: 0, out: false };
  };
  /** decomp sub_02052AA4: the blackout scene's message 3 (a Pokémon Center), or 4 at the default spawn (home). */
  const blackOutText = (home: boolean): string => {
    const bank = registries.textBanks.get(`${ns}:TEXT_BANK_BLACK_OUT_SCENE` as Id);
    const id = bank?.messages[home ? 4 : 3];
    const text = id && registries.texts.get(id);
    if (!text) throw new Error(`blackOut: the ${ns} pack has no TEXT_BANK_BLACK_OUT_SCENE message ${home ? 4 : 3}`);
    let out = '';
    for (const t of fillVars(parseTextMarkup(text.text), (n) => [{ kind: 'chars', value: n === 0 ? state.names.player : '' }])) {
      if (t.kind === 'chars') out += t.value;
      else if (t.kind === 'newline' || t.kind === 'clear' || t.kind === 'scroll') out += '\n';
    }
    return out;
  };
  /**
   * One field tick of the blackout (decomp FieldTask_BlackOutFromBattle): once the scripts are done, the warp under
   * a black screen while the music fades out, then its text (faded in over 8 DS frames, A or B, faded out over 8), then
   * the map's song and the recover script at the spawn, which fades the field in.
   */
  const blackOutStep = (frame: InputFrame) => {
    if (!blackOut || scripts.running()) return;
    if (blackOut.phase === 'pending') {
      const zone = blackOutZone(registries, state);
      clearPartnerTrainer(registries, state);
      sound.fadeOutBgm(0, BLACK_OUT_BGM_FADE);
      world.fade('out', 0, 'black');
      world.warp(zone.id, zone.blackOut.x, zone.blackOut.z, 'up');
      // Home is the base game's default spawn; an add-on numbers its own spawns.
      Object.assign(blackOut, { phase: 'screen', text: blackOutText(zone.blackOut.spawn === 1 && nsOf(zone.id) === nsOf(record.id)), t: 0, out: false });
      return;
    }
    if (world.arriving()) return;
    if (blackOut.phase === 'screen') {
      blackOut.t++;
      if (!blackOut.out && blackOut.t > BLACK_OUT_FADE && (frame.pressed.includes('a') || frame.pressed.includes('b'))) {
        blackOut.out = true;
        blackOut.t = 0;
      } else if (blackOut.out && blackOut.t >= BLACK_OUT_FADE) blackOut.phase = 'warping';
      return;
    }
    if (!world.warpDone()) return;
    const label = blackOut.label;
    blackOut = null;
    sound.playForZone(state.player.zone);
    scripts.start({ label, zone: state.player.zone, source: 'blackout' });
  };

  const blackOutView = (): BlackOutView | null => {
    if (blackOut?.phase !== 'screen') return null;
    const k = Math.min(1, blackOut.t / BLACK_OUT_FADE);
    return { text: blackOut.text, alpha: blackOut.out ? 1 - k : k, waiting: !blackOut.out && blackOut.t > BLACK_OUT_FADE };
  };

  /** The player stands, and what the last step set off has been looked at. */
  const fieldIdle = () => !scripts.running() && world.idle() && !world.eventDue() && !blackOut;
  /** Why the game cannot be saved now, or null: a battle, an app, a talk and the held Y (the item wheel) live outside the state. */
  const saveBlock = (): string | null => {
    if (battle) return 'during a battle';
    if (scripts.running()) return 'while a script is running';
    if (!fieldIdle()) return 'while the world is busy (step, warp, fade, movement or a blackout)';
    if (app) return 'while a menu is open';
    if (talk.active()) return 'while a Pokémon is talked to';
    if (yHeld !== null) return 'while Y is held';
    if (modMoments.waiting()) return "while a mod's script is about to start";
    return null;
  };
  const canSave = () => saveBlock() === null;
  /** `Game.moment`: asked for, and the state at the first moment since then that could be saved. */
  let momentAsked = false;
  let momentKept: SaveMoment | null = null;
  /** Whether the moment asked for reads everything (`readMoment`). */
  let readAgain = true;
  /** The last moment, whole or not, while no app, script or battle has run since. */
  let reading: SaveMoment | null = null;
  const saveMoment = createSaveMoments(registries, loaded.order, labels);
  /** `Game.challengeMoment`. */
  let challenge: SaveMoment | null = null;
  /** The game loaded a challenge: CONTINUE changes nothing of it (`onContinue`). */
  let resumed = false;
  const inChallenge = (run: FrontierRun): GameState => ({ ...state, frontier: { ...frontierState(state), run } });
  /** Now, and later than the last save even within its millisecond: of two moments of one tick CONTINUE takes the later. */
  const afterLastSave = (): string => {
    const [at, saved] = [now(), Date.parse(lastSave?.savedAt ?? '')];
    return Date.parse(at) <= saved ? new Date(saved + 1).toISOString() : at;
  };
  /** An app, a script or a battle is about to run: what it may change is read first. */
  const readOn = () => {
    while (reading && !reading.read());
    reading = null;
  };
  const read = (): SaveMoment => {
    const still = readAgain ? null : reading;
    readOn();
    const run = scripts.challenge?.idle();
    return (reading = saveMoment(run ? inChallenge(run) : state, now(), still));
  };
  const envelope = (): SaveEnvelope => canonicalSave({ format: 'lantern-nds-save', version: 1, savedAt: now(), state: cloneState(state) });
  /** A script or one of its boxes owns the screen: the start menu is unavailable (not just mid-step). */
  const scriptBusy = () => {
    if (scripts.running()) return true;
    const v = scripts.view();
    return v.panel.kind !== 'idle' || !!v.message || !!v.yesNo || !!v.menu;
  };
  /** A field move chosen in the party menu: it starts once the app has closed (decomp: back to the field first). */
  let pendingFieldMove: { slot: number; move: Id; location?: number } | null = null;
  /**
   * Starts a usable field move: its FIELD_MOVES script (or Chatter's), or the field task of Fly, Teleport, Dig or Sweet
   * Scent. Fly, Teleport and Dig get off the bike in their map change, which also ends the bike's BGM.
   */
  const runFieldMove = (slot: number, move: Id, location?: number) => {
    if (!isTaskMove(move)) {
      scripts.start(fieldMoveStart(registries, state, slot, move, fieldHms()));
      return;
    }
    const error = fieldMoveError(registries, state, slot, move, fieldHms());
    if (error) throw new Error(`${move} cannot be used here (${error})`);
    // The journal's field-move entries (FIELD_MOVE_*): Sweet Scent and Dig on the map used, Fly on the destination
    // (StartMenu_FlyTask), Teleport on the map it lands on (CreateJournalEntryForTeleport after ChangeMap).
    const mapOf = (zone: Id) => registries.zones.get(zone)!.sourceIndex ?? 0;
    if (move.endsWith(':MOVE_SWEET_SCENT')) {
      journalEvent(registries, state, JOURNAL_EVENT.sweetScent, mapOf(state.player.zone));
      return world.sweetScent(slot);
    }
    if (move.endsWith(':MOVE_FLY')) {
      if (location === undefined) throw new Error('Fly needs the Town Map\'s location');
      const dest = flyDestination(registries, location);
      journalEvent(registries, state, JOURNAL_EVENT.fly, mapOf(dest.zone));
      world.fly(slot, dest);
    } else if (move.endsWith(':MOVE_DIG')) {
      journalEvent(registries, state, JOURNAL_EVENT.dig, mapOf(state.player.zone));
      world.teleport(slot, exitLocation(state)!, 'dig');
    } else {
      const dest = teleportDestination(registries, state);
      journalEvent(registries, state, JOURNAL_EVENT.teleport, mapOf(dest.zone));
      world.teleport(slot, dest);
    }
  };
  /** The Cheats page's "Last Pokémon Center": left for once the menus have closed. */
  let pendingCenter = false;
  /** A field item used from the bag: its use runs once the app has closed (decomp FieldSystem_StartFieldMap, then the use). */
  let pendingFieldItem: Id | null = null;
  const onDaily = (days: number) => daysPassed(registries, state, days);
  const onMinutes = (minutes: number) => timedEvents(registries, state, minutes, clock());
  const fieldItems = () => ({ registries, state, world, scripts, sound, log, ns, openApp: (request: Parameters<FieldItemDeps['openApp']>[0]) => openApp(request, false) });
  // Follower talk (OpenSinnoh, with the HGSS add-on's data): the field's own task while it runs.
  const talk = followerTalk({ registries, state: () => state, world: () => world, scripts: () => scripts, sound, rng, ns, on: () => device.options().followerTalk === 0 });
  const repel = repelPrompt({ registries, state: () => state, scripts: () => scripts, ns, on: () => device.options().repelPrompt === 0 });
  /** The wild Pokémon defeated since the last map change (battle-result.ts `BattleField`). */
  const wildDefeats: { world: unknown; loads: number; count: number } = { world: null, loads: -1, count: 0 };
  const countDefeat = () => {
    const loads = world.loads;
    if (loads !== wildDefeats.loads || world !== wildDefeats.world) Object.assign(wildDefeats, { world, loads, count: 0 });
    return ++wildDefeats.count;
  };
  const host: AppHost = {
    // The DS options in SAVED_OPTIONS are saved with the game (GameState v6); text speed and the modern options are the device's.
    options: () => ({ ...device.options(), ...state.options }),
    // The device hears every change (it stores text speed and reports what is not applied yet).
    setOption(key, value) {
      device.setOption(key, value);
      if (key === 'textSpeed') game.textSpeed = value as TextSpeedOption;
      else if (isSavedOption(key)) state.options[key] = value;
    },
    // The start menu opens only on an idle field, so its SAVE needs no further check (the app is not saved).
    save: () => persist(envelope(), 'menu'),
    get sound() {
      return sound;
    },
    fieldMoveCheck: (slot, move) => {
      const error = fieldMoveError(registries, state, slot, move, fieldHms());
      if (error === 'unsupported') log.stub(`menus:field-move:${move}`, `${move} from the party menu is not implemented yet`);
      return error;
    },
    useFieldMove(slot, move, location) {
      pendingFieldMove = { slot, move, ...(location !== undefined ? { location } : {}) };
    },
    fieldReturn: () => scripts.fieldReturn(),
    lastCenterCheck: () => lastCenterCheck(registries, state),
    goToLastCenter: () => void (pendingCenter = true),
    fieldItemCheck: (item) => fieldItemCheck(fieldItems(), item),
    useFieldItem(item) {
      pendingFieldItem = item;
    },
    clock,
    undergroundAhead: () => world.undergroundAhead(),
    undergroundMiningRand: () => world.undergroundMiningRand(),
    undergroundDecoration: (view) => world.undergroundDecoration(view),
    shopCamera: (x) => world.shakeCamera(x),
    savePose: (on) => world.savePose(on),
    undergroundTrapShadow: (size) => world.undergroundTrapShadow(size),
    undergroundCavern: () => world.undergroundCavern(),
    undergroundPlace: () => world.undergroundPlace(),
    spiritombVendors: () => device.options().spiritombVendors === 0,
    get contestAnimation() {
      return contestAnimation?.get() ?? undefined;
    },
  };
  const openApp = (request: Parameters<CreateApp>[0], script: boolean) => {
    if (!options.createApp) throw new Error(`no menu apps in this game (createApp): cannot open ${request.app}`);
    // The contest waits for its animations' chunk (`step`); a load that failed before is tried again.
    if (request.app === 'contest') contestAnimation?.load().catch(() => {});
    app = { model: options.createApp(request, { registries, state, log, host }), name: request.app, script };
    appView = null;
    fieldReplaced ||= !FIELD_APPS.has(request.app);
  };
  /**
   * Decomp BATTLE_STATE_CHECK_EVOLUTION (Battle_FindEvolvingPartyMember): the next party member that
   * levelled in the battle and can evolve now opens the evolution scene (B cancels, "What?" first). False
   * when none is left: the field takes over (its BGM comes back).
   */
  const nextEvolution = (): boolean => {
    while (evolving.length) {
      const slot = evolving.shift()!;
      const mon = state.party[slot];
      if (!mon) throw new Error(`battle: levelled party slot ${slot} is empty`);
      const found = evolutionTarget(dexOf(registries), mon, levelEvolutionTrigger(registries, state, clock(), device.options().tradeEvolution === 0));
      if (!found) continue;
      if (!options.createApp) {
        log.stub('evolution:no-apps', 'this game has no menu apps (createApp): evolutions after a battle are skipped');
        evolving = [];
        return false;
      }
      openApp({ app: 'evolution', slot, target: found.target, method: found.method, source: 'battle' }, false);
      app!.evolution = true;
      return true;
    }
    return false;
  };
  const afterBattle = (): 'evolution' | 'blackout' | null => {
    if (blackOut?.phase === 'pending') return 'blackout';
    if (lostAt !== null && scripts.running() && state.tick - lostAt < BLACK_OUT_CALL) return 'blackout';
    if (app?.evolution) return 'evolution';
    const result = battle?.run?.ending();
    if (!result || battle!.setup.frontier) return null;
    const { kind } = battle!.setup;
    if (result.outcome === 'lost' || result.outcome === 'draw') return kind === 'tutorial' || kind === 'first' ? null : 'blackout';
    const trigger = levelEvolutionTrigger(registries, state, clock(), device.options().tradeEvolution === 0);
    return options.createApp && evolves(result.outcome) && result.levelled.some((slot) => evolutionTarget(dexOf(registries), result.party[slot]!, trigger)) ? 'evolution' : null;
  };
  /**
   * The start menu (decomp FieldSystem_ShowStartMenu, FieldInput): X or Start, or a script's request once
   * it has ended, opens it when the field is idle; a press during a step waits for the step's end. Returns
   * true when it opened (the frame is consumed).
   */
  const startMenu = (frame: InputFrame): boolean => {
    if (!options.createApp) return false;
    if (scriptBusy()) {
      pendingMenu = false;
      return false;
    }
    if (scripts.takeStartMenuRequest() || frame.pressed.some((b) => (OPENS_MENU as readonly string[]).includes(b))) pendingMenu = true;
    if (!pendingMenu || !world.idle()) return false;
    pendingMenu = false;
    // The Underground's own menu (UndergroundMan_OpenMenu → UndergroundMenu_Start, which plays the sound itself).
    if (inUnderground()) {
      openApp({ app: 'ug-menu' }, false);
      app!.underground = true;
      return true;
    }
    openApp({ app: 'start-menu' }, false);
    sound.playSeBySource(SEQ_SE_DP_WIN_OPEN);
    return true;
  };
  const inUnderground = () => newGameRecord(registries).underground?.zone === state.player.zone;

  /**
   * Y on the idle field (decomp FieldInput registeredItem): the registered item's use; the frame is consumed. With the
   * item wheel, Y held for WHEEL_HOLD ticks opens the wheel (when it has items) and a shorter press uses the
   * registered item as the DS does, when Y is let go.
   */
  const registeredItem = (frame: InputFrame): boolean => {
    if (yHeld !== null) {
      if (!frame.held.includes('y')) {
        yHeld = null;
        useRegisteredItem(fieldItems());
      } else if (++yHeld >= WHEEL_HOLD && state.registeredWheel?.length) {
        yHeld = null;
        openApp({ app: 'item-wheel' }, false);
      }
      return true;
    }
    // The Underground's field takes no registered item (its input is the comm player's).
    if (!frame.pressed.includes('y') || scriptBusy() || !world.idle() || blackOut || inUnderground()) return false;
    if (device.options().itemWheel === 0) yHeld = 0;
    else useRegisteredItem(fieldItems());
    return true;
  };

  /** Decomp FieldMap_Init on the field's return after a battle: the zone's on-load, then its on-resume script. */
  const fieldReturn = () => scripts.fieldReturn();

  /**
   * SysTask_UpdateRedHPSound: while a player Pokémon's gauge is red the beep repeats (4 frames after it
   * ends: 2 ticks); it stops when no gauge is red, and for good after the victory music.
   */
  const lowHpBeep = (b: NonNullable<typeof battle>) => {
    const r = b.redHp;
    if (r.flag & 2 || b.setup.kind === 'tutorial' || !b.run) return;
    const red = b.run.onScreen().some((x) => x.side === 'player' && redHp(x.hp, x.maxHp));
    if (red && !r.flag) {
      sound.playSeBySource(SEQ_SE_DP_HINSI);
      r.flag = 1;
      r.delay = 2;
    } else if (!red && r.flag) {
      sound.stopSeBySource(SEQ_SE_DP_HINSI);
      r.flag = 0;
    }
    if (r.flag && !sound.sePlayingBySource(SEQ_SE_DP_HINSI) && --r.delay <= 0) {
      sound.playSeBySource(SEQ_SE_DP_HINSI);
      r.delay = 2;
    }
  };
  /** Battle mode: one tick of the battle; its result goes into the state and the log. */
  const battleStep = (frame: InputFrame) => {
    const b = battle!;
    if (!b.run) {
      const create = engine.get();
      if (!create) return false;
      const free = firstFreeBox(state);
      const bebe = `${ns}:FLAG_MET_BEBE` as Id;
      const cap = capNow();
      b.run = create(b.setup, {
        // An expansion's level bands (contracts levelRules): its trainers as the bands field them; unchanged without rules.
        registries: registries.levelRules.size ? { ...registries, trainers: levelledTrainers(registries, state.badges) } : registries,
        party: structuredClone(state.party),
        bag: structuredClone(state.bag),
        player: { name: state.names.player, gender: state.gender, trainerId: state.trainerId, rival: state.names.rival, hgssLook: inHgssLook(registries, device.options()) },
        money: state.money,
        badges: state.badges.length,
        ...(!b.setup.frontier && cheatsNow(state) ? { cheats: cheatsNow(state)! } : {}),
        catchExp: device.options().catchExp === 0,
        forgetHms: device.options().forgetHms === 0,
        expAll: device.options().expAll === 0,
        ...(cap === undefined ? {} : { levelCap: cap }),
        caught: state.pokedex.caught,
        pc: {
          current: { box: state.currentBox, name: state.boxes[state.currentBox]!.name },
          free: free === null ? null : { box: free, name: state.boxes[free]!.name },
          metBebe: state.flags[bebe] ?? registries.flags.get(bebe)?.initial ?? false,
        },
        met: { zone: state.player.zone, date: clock().date },
        seed: b.seed,
        textSpeed: TEXT_FRAME_DELAY[textSpeed],
        // Decomp OPTIONS_BATTLE_SCENE_ON 0 / OFF 1, OPTIONS_BATTLE_STYLE_SHIFT 0 / SET 1.
        options: { scene: state.options.battleScene === 0, style: state.options.battleStyle === 0 ? 'shift' : 'set' },
        log,
        sound: {
          // The victory music (decomp: the result check for trainers, the exp or catch for wild battles);
          // it turns the low-HP beep off for the rest of the battle (BattleSystem_SetRedHPSoundFlag 2).
          victory: () => {
            sound.replaceBgm(musicSequence(victoryBgm(b.setup, registries, state.player.zone)));
            if (b.redHp.flag & 1) sound.stopSeBySource(SEQ_SE_DP_HINSI);
            b.redHp.flag = 2;
          },
          // The battle animations' sound effects and cries, on the game's deterministic sound state.
          se: (n) => sound.playSeNative(n),
          stopSe: (n) => sound.stopSeNative(n),
          sePlaying: (n) => (n === undefined ? sound.anySePlaying() : sound.sePlayingNative(n)),
          // The battle's own sounds (the controller's chime, confirm, escape and ball), by Platinum's numbers.
          engineSe: (n, pan) => sound.playSeBySource(n, undefined, pan),
          stopEngineSe: (n) => sound.stopSeBySource(n),
          // The jingles in the battle's texts.
          fanfare: (n) => {
            const seq = sound.sequenceBySource(n);
            if (seq) sound.playFanfare(seq);
          },
          waitFanfare: () => sound.waitFanfare(),
          cry: (species, form, mod, pan, volume, beside) => sound.playCry(species, form, mod, pan, volume, beside),
          cryPlaying: () => sound.cryPlaying(),
          stopCries: () => sound.stopCries(),
        },
        // Options "battle scene": 0 on, 1 off (decomp OPTIONS_BATTLE_SCENE_*).
      });
    }
    b.run.step(frame);
    lowHpBeep(b);
    flagSeen(state, b.setup, b.run.onScreen());
    // The battle's bag or party sheet: the game hosts it like any app until it returns (see `step`).
    const request = b.run.app();
    if (request && options.createApp) openApp(request, false);
    else if (request?.app === 'pokedex-entry') {
      // Without menu apps (headless hosts) the entry cannot be shown; the battle goes on.
      log.stub('game:pokedex-entry', 'no menu apps in this game: the Pokédex entry after a catch is skipped');
      b.run.appDone({ app: 'pokedex-entry' });
    } else if (request?.app === 'bag-select' && request.lesson) {
      // Nor the catching lesson's bag, which nobody answers: its one item, the ball, is picked.
      log.stub('game:lesson-bag', "no menu apps in this game: the catching lesson's bag is skipped");
      b.run.appDone({ app: 'bag-select', item: Object.values(request.bag).flat()[0]!.item, target: null });
    }
    const result = b.run.done();
    // A frontier battle counts once it is decided: the challenge goes on from after it from then on (`Battle.ending`).
    const decided = b.setup.frontier ? (b.decided ? null : b.run.ending()) : result;
    if (decided) recordBattle(state, registries, decided);
    if (decided && b.setup.frontier) {
      b.decided = true;
      scripts.challenge?.battleDecided(decided);
    }
    if (result && b.setup.frontier) {
      // A frontier battle (FieldBattleDTO_NewBattleTower): it played on copies; nothing goes back to the save, the
      // field does not return (the frontier scene goes on), and its music is the scene's (BattleFrontier_RunSubApp).
      battles.push({ tick: state.tick, kind: 'frontier', trainers: [], species: [], result: result.outcome, turns: result.turns, topology: b.setup.topology ?? 'single' });
      lastResult = result;
      if (b.redHp.flag & 1) sound.stopSeBySource(SEQ_SE_DP_HINSI);
      battle = null;
    } else if (result) {
      const run = b.run;
      lostAt = b.setup.kind !== 'wild' && afterBattle() === 'blackout' ? state.tick : null;
      // Before the field's return: the map's scripts may ask for it (VAR_BATTLE_RESULT, encounter.c).
      lastResult = result;
      applyBattleResult(state, registries, b.setup, result, { countDefeat, foe: () => run.view().battlers.find((x) => x.side === 'enemy') });
      // The field's return (decomp encounter.c FieldTransition_StartMap → FieldMap_Init), for every field battle:
      // unless the player lost or drew (the tutorial whatever its result), the field is rebuilt, which runs the
      // zone's on-load and on-resume scripts before the battle's script goes on. Scripts rely on it with
      // FLAG_MAP_LOCAL_REMOVE_OBJECT (static Pokémon, Fantina's bollards). Our field stays up, so only the two
      // scripts run; the objects stay as they are (the DS restores them from the save, not from the events).
      if (b.setup.kind === 'tutorial' || (result.outcome !== 'lost' && result.outcome !== 'draw')) fieldReturn();
      // Decomp: a lost wild battle blacks out from the encounter task; trainer scripts call BlackOutFromBattle;
      // the first battle and the tutorial never black out (their scripts go on).
      if ((result.outcome === 'lost' || result.outcome === 'draw') && b.setup.kind === 'wild') startBlackOut();
      // The lesson's battle is not the player's. The battle's own script goes on first, then the evolutions.
      else if (b.setup.kind !== 'tutorial') modMoments.battleEnded(b.setup, result);
      // A script's own wild battles (the tutorial, static and legendary ones) log as scripted.
      const kind = b.setup.kind === 'wild' || b.setup.kind === 'safari' ? 'wild' : b.setup.kind === 'tutorial' || b.setup.kind === 'static' || b.setup.kind === 'legendary' ? 'scripted' : 'trainer';
      battles.push({ tick: state.tick, kind, trainers: b.setup.trainers, species: b.setup.wild.map((w) => w.species), result: result.outcome, turns: result.turns, topology: b.setup.topology ?? 'single' });
      if (b.redHp.flag & 1) sound.stopSeBySource(SEQ_SE_DP_HINSI);
      battle = null;
      fieldReplaced = true;
      evolving = evolves(result.outcome) ? [...result.levelled] : [];
      // Back on the field (FieldBGM_PlayEffectiveForMapHeader): the paused field BGM fades back in. A lost battle's music
      // goes on into the blackout (FieldTask_Encounter starts no map); a script that goes on brings the field's back with
      // `return_to_field`, or by its end.
      if (result.outcome === 'lost' || result.outcome === 'draw') afterLoss = true;
      else if (!nextEvolution()) sound.playEffectiveForZone(state.player.zone);
    }
    return true;
  };

  /** The running Pokétch, created when it starts running and dropped when it stops (decomp PoketchSystem_Create / shutdown). */
  const poketchModel = (): PoketchModel | null => {
    if (!options.createPoketch || !poketchRuns(state, registries)) return (poketch = null);
    if (poketch) return poketch;
    poketchLoads = world.loads;
    fieldReplaced = false;
    return (poketch = options.createPoketch({ registries, state, log, rng, clock, sound, radarChain: () => world.radarChain(), levelCap: capNow, ...(registries.poketchApps.size ? { modApps } : {}) }));
  };
  /**
   * One Pokétch tick (field ticks only: menus and battles pause it, and it starts again after them). Its input is the
   * panel touch, as the DS bottom screen's, while no script runs and no panel choice is up.
   */
  const stepPoketch = (frame: InputFrame) => {
    const model = poketchModel();
    if (!model) return world.touchPoketch(false);
    if (fieldReplaced || poketchLoads !== world.loads) model.reload();
    fieldReplaced = false;
    poketchLoads = world.loads;
    const busy = scriptBusy();
    const t = frame.touch;
    const touch = t && (t.screen ?? 'panel') === 'panel' && !busy ? { x: t.x, y: t.y } : null;
    world.touchPoketch(touch !== null);
    model.step({ touch, busy, moved: !world.idle() });
  };

  /**
   * One tick of the clear's save screen (clear-game.ts): the party healed, the Hall of Fame entry added and the
   * save written to the device on its tick (CONTINUE loads it after the reset) while its message shows with the waiting
   * dial, "saved" and the save sound, then the credits.
   */
  const clearSaveStep = (c: Extract<ClearPhase, { phase: 'save' }>) => {
    const act = saveScreenStep(++c.t);
    if (c.t < SAVED_AT) scripts.clearMessage(`${ns}:CommonStrings_Text_SavingDontTurnOffThePower` as Id, [], c.t);
    if (act === 'save') {
      clearGameSave(registries, state, clock(), c.league);
      const env = envelope();
      try {
        persist(env, 'clear');
        clearSave = env;
      } catch (e) {
        // The credits still play; the reset then has no save of the clear (`resetSave` null).
        clearSave = null;
        log.stub('clear-game:save-failed', `the clear's save failed: ${(e as Error).message}`);
      }
    } else if (act === 'saved') {
      scripts.clearMessage(clearSave ? (`${ns}:CommonStrings_Text_PlayerSavedTheGame` as Id) : null, [state.names.player], null);
      const se = `${ns}:SEQ_SE_DP_SAVE` as Id;
      if (registries.sequences.has(se)) sound.playSe(se);
      else log.stub('clear-game:save-se', `the pack has no ${se}: the clear's save plays no sound`);
    } else if (act === 'done') {
      scripts.clearMessage(null, [], null);
      const { skippable, league } = c;
      const which = { skippable, ...(league === undefined ? {} : { league }) };
      clear = { phase: 'credits', ...which };
      const rows = league === undefined ? newGameRecord(registries).credits : gameTables(registries, scriptGame(league)).staffCredits;
      if (rows) openApp({ app: 'credits', ...which }, false);
      else {
        log.stub('clear-game:credits', 'the League\'s game has no credits: the clear resets without them');
        clear = { phase: 'reset', ...which };
      }
    }
  };

  /** The start menu's EXIT result, until the app takes it (`Game.takeQuitRequest`). */
  let quitRequest = false;

  /** One tick of game time: the tick counter and, every 30 ticks, a second of play time. */
  const countTick = () => {
    state.tick++;
    unregisterGoneItems(registries, state);
    if (state.tick % 30 === 0) addPlaySecond(state.playTime);
    world.weatherTick(!battle && !clear && (!app || FIELD_APPS.has(app.name)));
    sound.tick();
  };

  startNew();

  const game: Game = {
    registries,
    labels,
    loadOrder: loaded.order,
    overrides: loaded.overrides,
    log,
    get state() {
      return state;
    },
    get world() {
      return world;
    },
    get scripts() {
      return scripts;
    },
    get battles() {
      return battles;
    },
    get battle() {
      return battle?.run ?? null;
    },
    inBattle: () => battle !== null,
    takeQuitRequest() {
      const q = quitRequest;
      quitRequest = false;
      return q;
    },
    battleSetup: () => battle?.setup ?? null,
    battleChoose(choice) {
      if (!battle?.run) throw new Error(`battleChoose: no battle is running (${JSON.stringify(choice)})`);
      battle.run.choose(choice);
      // A direct answer (replays, the card) closes the battle's bag or party sheet if it was open.
      if (app && !battle.run.app()) app = null;
    },
    get wildBattles() {
      return wildBattles;
    },
    set wildBattles(v) {
      if (v !== 'flee' && v !== 'battle' && v !== 'auto') throw new Error(`invalid wild battle mode ${String(v)}`);
      wildBattles = v;
    },
    get evolutions() {
      return evolutions;
    },
    set evolutions(v) {
      if (v !== 'manual' && v !== 'auto' && v !== 'cancel') throw new Error(`invalid evolution mode ${String(v)}`);
      evolutions = v;
    },
    loadModCode: () => modApps.load(),
    loadBattleEngine: () => Promise.all([engine.load(), contestAnimation?.load()]).then(() => {}),
    get textSpeed() {
      return textSpeed;
    },
    set textSpeed(v) {
      if (TEXT_FRAME_DELAY[v] === undefined) throw new Error(`invalid text speed option ${String(v)}`);
      textSpeed = v;
    },
    clock,
    setClock(date, time) {
      const frozen = withClock(clock(), date, time);
      clockSource = () => frozen;
    },
    get sound() {
      return sound;
    },
    get audioOutput() {
      return sound.output;
    },
    set audioOutput(v) {
      sound.attach(v);
    },
    useFieldMove(slot, move, location) {
      // The party menu opens only from the idle field (start menu), as on the DS.
      if (!canSave()) throw new Error('field moves are used from the party menu, which needs the idle field (no script, no movement)');
      runFieldMove(slot, move, location);
    },
    usableFieldMoves: () => usableFieldMoves(registries, state, fieldHms()),
    press: (b) => input.press(b),
    release: (b) => input.release(b),
    touch: (x, y) => input.touch(x, y),
    untouch: () => input.untouch(),
    tap: (id) => input.tap(id),
    app: () => (app ? (appView ??= app.model.view()) : null),
    mapReplaced: () => app !== null && !FIELD_APPS.has(game.app()!.app),
    tick() {
      game.step(input.sample());
    },
    mapPopup: () => popup.view(),
    blackOutScreen: () => blackOutView(),
    afterBattle,
    poketch: () => poketchModel()?.view() ?? null,
    step(raw) {
      appView = null;
      // After the clear's credits the DS resets: nothing runs until a load or a new game.
      if (clear?.phase === 'reset') return;
      // The BUTTON MODE option remaps every key read (decomp ApplyButtonModeToInput).
      let frame = applyButtonMode(raw, state.options.buttonMode);
      if (clear?.phase === 'save') {
        clearSaveStep(clear);
        countTick();
        return;
      }
      if (battle || app || scripts.running()) readOn();
      // A battle or a menu app replaces the field map, and the popup with it (decomp FieldMap_Exit).
      if (battle || app) popup.hide();
      if (battle) {
        // The battle's bag or party sheet takes the frame while open; its result answers the battle.
        if (app) {
          const result = app.model.step(frame);
          if (result) {
            app = null;
            battle.run!.appDone(result);
          }
          countTick();
          return;
        }
        // While the engine loads nothing moves, not even the tick count (replays preload it).
        if (battleStep(frame)) countTick();
        return;
      }
      // An open app takes the frame; the field and the VM wait (the DS runs the app as a field task).
      if (app) {
        // The contest app waits for the move animations' chunk (like a battle for its engine): nothing moves meanwhile.
        if (app.name === 'contest' && contestAnimation && !contestAnimation.get()) return;
        const result = app.model.step(frame);
        world.stepUnderApp();
        const settled = app.script && !result ? app.model.settled?.() : null;
        if (settled && settled !== app.settled) scripts.challenge?.appSettled((app.settled = settled));
        // The start menu's own screens (the bag, the party …) replace the map as well; a press or a tap opens them.
        if (!result && !fieldReplaced && (frame.pressed.length || frame.tap !== undefined)) fieldReplaced = !FIELD_APPS.has(app.model.view().app);
        if (result) {
          const { script, evolution, underground, journalRoll } = app;
          app = null;
          if (journalRoll) openJournalPage(state, journalRoll, state.player.zone);
          // An app the Underground's field opened: it hears the result; GO UP starts the return to the surface.
          if (underground) {
            world.undergroundAppDone(result);
            if (result.app === 'ug-menu' && result.goUp) world.exitUnderground();
          }
          // The clear's record screen goes on to the save screen, its credits to the reset.
          if (clear?.phase === 'record') clear = { ...clear, phase: 'save', t: 0 };
          else if (clear?.phase === 'credits') clear = { ...clear, phase: 'reset' };
          if (script) scripts.appDone(result);
          // StartMenu_SelectRetire: RETIRE closes the menu and starts SAFARI_GAME 21.
          if (result.app === 'start-menu' && result.retire) {
            const retire = newGameRecord(registries).greatMarsh?.labels.retire;
            if (!retire) throw new Error('start menu: RETIRE without a Great Marsh (NewGame.greatMarsh)');
            scripts.start({ label: retire, zone: state.player.zone, source: 'field-move' });
          }
          // The field map starts again (FieldMap_Init), with its music where a screen had its own; the clear never comes back to it.
          if (!(evolution && nextEvolution()) && !clear) sound.playEffectiveForZone(state.player.zone);
          // A field move or item from the start menu's party or bag: the field map starts again first (decomp the field
          // move tasks and useItemFromMenuFunc after FieldSystem_StartFieldMap).
          if (pendingFieldMove) {
            const { slot, move, location } = pendingFieldMove;
            pendingFieldMove = null;
            fieldReturn();
            runFieldMove(slot, move, location);
          }
          if (pendingCenter) {
            pendingCenter = false;
            fieldReturn();
            world.teleport(null, teleportDestination(registries, state));
          }
          if (pendingFieldItem) {
            fieldReturn();
            useFieldItem(fieldItems(), pendingFieldItem);
            pendingFieldItem = null;
          }
          if (result.app === 'start-menu' && result.quit) quitRequest = true;
          // The item wheel's pick is used as Y uses the registered item.
          if (result.app === 'item-wheel' && result.item) useRegisteredItem(fieldItems(), result.item);
        }
        countTick();
        return;
      }
      // Y is held for the item wheel: the field waits.
      if (yHeld !== null) {
        registeredItem(frame);
        countTick();
        return;
      }
      const repelBefore = repel.before();
      popup.step();
      // Follower talk: its steps, the message box, and the field drawn on with the player held.
      if (talk.active()) {
        talk.step();
        scripts.step(frame);
        world.step(NO_INPUT);
        countTick();
        return;
      }
      if (afterLoss && (blackOut || !scripts.running())) {
        afterLoss = false;
        if (!blackOut) sound.playEffectiveForZone(state.player.zone);
      }
      blackOutStep(frame);
      // Decomp sub_020559DC: the saved clock follows the RTC while no field task (script) runs.
      if (!scripts.running()) updateGameTime(state.gameTime, clock(), onDaily, onMinutes);
      let free = false;
      // Decomp FieldInput_Process: one thing a tick. What the last step set off comes before any button, so nothing the
      // player presses skips a scene; then A and the directions, the registered item (Y), the start menu (X).
      if (scripts.running() || blackOut) pendingMenu = false;
      else {
        const stepped = world.checkStep();
        // Mods' scripts wait for their turn on the idle field: the player is held there until they have run (not on a bike
        // slope or ice, which they may have to leave themselves).
        const held = modMoments.waiting() && fieldIdle();
        if (held) frame = NO_INPUT;
        // Decomp HandleFieldInput: A, or an event the field input starts (a script, a warp, a slide, a battle), hides the
        // popup at once.
        if (frame.pressed.includes('a')) popup.hide();
        if (!stepped && talk.tryStart(frame)) {
          readOn();
          scripts.step(frame);
          world.step(NO_INPUT);
          countTick();
          return;
        }
        const took = stepped || world.checkInput(frame);
        // The Underground's A opens its apps (a mining spot, a vendor): the field waits for them.
        const ug = world.undergroundRequest();
        if (ug) {
          openApp(ug, false);
          app!.underground = true;
          countTick();
          return;
        }
        if (took) {
          pendingMenu = false;
          popup.hide();
        } else if (!held && (registeredItem(frame) || startMenu(frame))) {
          world.stopMoving();
          popup.hide();
          countTick();
          return;
        }
        free = !took && fieldIdle();
        // In the Battle Salon the last point stays until a moment there takes its place (`read`).
        if (free && !scripts.challenge?.idle()) challenge = null;
        if (momentAsked && canSave()) {
          momentKept = read();
          momentAsked = false;
        }
      }
      if (scripts.running()) readOn();
      scripts.step(frame);
      world.step(frame);
      repel.after(repelBefore);
      modMoments.after(free && fieldIdle() && !battle);
      talk.stepMood();
      stepPoketch(frame);
      // Both observers need the same load count, not two complete actor/feature views per tick. A new map's name and song
      // come as its picture opens, once the last map's music has faded out.
      if (!world.arriving()) hearZone(watchZone());
      countTick();
      const request = scripts.running() ? scripts.view().app : null;
      if (request?.app === 'hall-of-fame' && request.mode === 'record') {
        // `clear_game` and `hof_credits`: the clear task takes over; the script never resumes (the DS resets).
        clear = { phase: 'record', ...(request.league === undefined ? startClearGame(registries, state, clock()) : startLeagueClear(registries, state, request.league)) };
        openApp(request, false);
      } else if (request) openApp(request, true);
    },
    advance(ticks) {
      if (!Number.isInteger(ticks) || ticks < 0) throw new Error(`advance: invalid tick count ${ticks}`);
      for (let i = 0; i < ticks; i++) game.tick();
    },
    snapshot: () => ({
      battles: structuredClone(battles),
      battle: battle?.run?.view() ?? null,
      tick: state.tick,
      state: cloneState(state),
      scriptRunning: scripts.running(),
      view: structuredClone(scripts.view()),
      fade: world.fadeState(),
      app: app ? structuredClone(app.model.view()) : null,
      mapPopup: popup.view(),
      blackOut: blackOutView(),
      poketch: poketchModel()?.view() ?? null,
      reset: clear?.phase === 'reset',
    }),
    canSave,
    challengeMoment: () => challenge,
    momentOf: (save) => saveMoment(save.state, save.savedAt),
    moment: () => game.readMoment()?.save() ?? null,
    readMoment(again = true) {
      readAgain = again;
      const moment = canSave() ? read() : momentKept;
      momentKept = null;
      momentAsked = !moment;
      return moment;
    },
    save() {
      const block = saveBlock();
      if (block) throw new Error(`cannot save ${block}`);
      return envelope();
    },
    load(envelope, entry = 'load') {
      const { env, change } = checkSave(envelope, registries, loaded.order, labels);
      hasSave = true;
      lastSave = env;
      const next = cloneState(env.state);
      const run = next.frontier?.run;
      if (run) {
        delete next.frontier!.run;
        goOn(next, run);
        return change;
      }
      // The clear's save continues upstairs in the player's house, a map change (decomp FieldTask_LoadSavedGameMap).
      if (continueAtStart(registries, next)) entry = 'arrival';
      formDetectionOfOldSave(registries, next);
      journalOfOldSave(registries, next, clock());
      partnerOfOldSave(registries, next);
      leaveUnionRoomOfOldSave(next);
      // Decomp GameStartLoadSave_Main: a changed clock starts the penalty and turns Sky Forme Shaymin back to Land.
      if (clockChanged(next.gameTime, clock())) shayminToLand(registries, next.party);
      // The days and minutes the game was closed for.
      updateGameTime(next.gameTime, clock(), (days) => daysPassed(registries, next, days), (minutes) => timedEvents(registries, next, minutes, clock()));
      const people = entry === 'load' ? newcomers(next, change) : undefined;
      wire(next);
      // The special BGM is not in the save (the DS saves it): on the Bicycle it is the ride's, on the Cycling Road the road's.
      if (entry === 'load' && state.playerState === 'cycle') {
        const road = systemFlag(registries, state, FLAG_ON_CYCLING_ROAD);
        sound.setSpecialBgm(road ? sound.sequenceBySource(SEQ_PL_BICYCLE) : sound.rideBgm('cycle', state.player.zone));
      }
      world.enter(entry, people);
      hearZone(watchZone());
      // FieldTask_LoadSavedGameMap: a journal two or more days old opens first, as saved (Journal_CheckOpenOnContinue);
      // then today's page (Journal_GetSavedPage and its title, sub_02053494). Headless hosts without apps only roll.
      if (journalOwned(registries, state)) {
        const today = journalDate(clock());
        if (options.createApp && journalOpensOnContinue(state, today)) {
          openApp({ app: 'journal', opened: true }, false);
          app!.journalRoll = today;
        } else openJournalPage(state, today, state.player.zone);
      }
      return change;
    },
    onContinue() {
      if (!resumed) world.continued();
    },
    openMysteryGift() {
      if (app || scriptBusy() || !world.idle()) throw new Error('openMysteryGift: the field is not idle');
      openApp({ app: 'mystery-gift' }, false);
    },
    resetSave: () => clearSave,
    hasReset: () => clear?.phase === 'reset',
    reset(nextSeed, nextNewGame) {
      if (nextSeed !== undefined) seed = nextSeed;
      if (nextNewGame !== undefined) newGameOptions = nextNewGame;
      clockSource = optionClock;
      wildBattles = 'battle';
      evolutions = 'manual';
      startNew();
    },
  };
  return game;
}

/**
 * Dev hot reload: a new game from edited packs, continuing the current state. Call it between
 * scripts (it throws like `save()` otherwise). Pack ids and versions must stay the same.
 */
export function reloadGame(game: Game, options: GameOptions): Game {
  const save = game.save();
  const next = createGame(options);
  next.load(save);
  return next;
}

/**
 * FieldSystem_HandleDailyEvents, the days that passed (at midnight, or while the game was closed): the daily values and
 * flags (core `dailyEvents`; a mod's say so themselves), Party_UpdatePokerusStatus, the TV's day, the badges' polish, and Underground_HandleDailyEvents (buried spheres
 * grow, the seed moves on, new spots are due).
 */
function daysPassed(registries: Registries, state: GameState, days: number): void {
  if (hasFieldSystems(registries)) dailyEvents(registries, state, days, villaDaily(registries, state));
  for (const f of registries.flags.values()) if (f.daily) delete state.flags[f.id];
  elapsePokerus(state.party, days);
  tvDaily(state);
  tarnishBadges(registries, state, days);
  // HeartGold's trees bear again (sub_0202AE74).
  if (state.apricorns) state.apricorns.picked = [];
  if (state.underground) undergroundDaily(state.underground, days);
}

/**
 * Decomp sub_02055B64, the minutes that passed: the berry patches grow (BerryPatches_ElapseTime), the honey trees count
 * down (SpecialEncounter_DecrementHoneyTreeTimers), then the night turns party Sky Forme Shaymin back to Land
 * (Party_SetShayminForm), with the TV's slot between (TVBroadcast_UpdateProgramTimeSlot).
 */
function timedEvents(registries: Registries, state: GameState, minutes: number, now: ClockTime): void {
  const berries = newGameRecord(registries).berries;
  if (berries) elapseBerryMinutes(berries, state.berryPatches, minutes);
  if (state.encounters) elapseHoneyTrees(state.encounters, minutes);
  tvTimeSlot(state, minutes, now.minute);
  shayminClockRevert(registries, state.party, minutes, now);
}

/** The Villa's daily visitor inputs (core `VillaDaily`), or none when the pack has no Villa. */
function villaDaily(registries: Registries, state: GameState): VillaDaily | undefined {
  const v = newGameRecord(registries).villa;
  if (!v) return undefined;
  return { ...v.visitors, furniture: v.furniture.map((f) => f.flag), away: state.player.zone !== v.zone && state.player.zone !== v.resortArea };
}
