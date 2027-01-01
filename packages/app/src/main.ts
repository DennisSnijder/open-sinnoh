/**
 * Entry. URL modes:
 *   (none)          imported base pack from IndexedDB, or the ROM picker when there is none
 *   ?demo           the demo: an original base pack (no ROM needed; pack-source.ts staticSource), not in production builds,
 *                   with its own saves and game settings (game-scope.ts); the ROM page's "Play the demo"
 *   ?packs=a,b      packs from the opensinnoh dev server (`pnpm dev` = `opensinnoh dev packs/fixture packs/demo-mod`; no ROM needed)
 *   ?replay         wall clock off, `window.openSinnohGame` bridge on (combine with ?packs=fixture)
 *   ?reimport       show the ROM picker even when an import exists
 *   ?heartgold, ?heartgold=0
 *                   turns the HeartGold game preview on or off for this device (heartgold-preview.ts)
 *   ?game=platinum|heartgold
 *                   with the preview on and more than one game imported: play that one, without asking (dev and tests)
 *   ?title          show the title screen with ?packs= too (it is skipped there and in replay mode)
 *   ?at=zone,x,z[,facing]
 *                   with ?packs=: the new game starts at that tile, the intro and the room's TV program skipped
 *                   (dev-start.ts; `opensinnoh dev` prints the link for a mod's dev.json)
 *   ?ui-gallery     dev builds: every OpenSinnoh UI component and state in both themes (ui-gallery.ts)
 *   ?clock=yyyy-mm-ddThh:mm, ?time=hh:mm
 *                   QA: the game clock starts there and runs on (normal play reads the device's local
 *                   time; replay mode freezes it at 2009-03-22 12:00, set by the replay's date/time lines)
 */
import './style.css';
import { CONTRACTS_VERSION } from '@opensinnoh/contracts';
import { SUPPORTED_ROMS } from '@opensinnoh/nds';
import { button, installUi, setUiWords } from '@opensinnoh/ui';
import { pageView, whereFrom } from '@opensinnoh/ui/counts';
import { forgetChecked } from './checked-import.ts';
import { clockOverride, deviceClock } from './clock.ts';
import { startFlashing } from './flashing.ts';
import { startMotion } from './reduce-motion.ts';
import { IMPORTER_VERSION } from './importer.ts';
import { gameParam, importedScope, storedGame, storeGame, type ImportedGame } from './game-scope.ts';
import { giveTryBack, heartGoldReady, heartGoldToConvert, heartGoldTold, heartGoldTurn, romToConvert, takeTry, takeUpgrade, upgradable, upgradeEnded } from './convert-again.ts';
import { heartgoldPreview } from './heartgold-preview.ts';
import { kindOf, outdated } from './import-kind.ts';
import { findKeptRom, findKeptRoms, removeKeptRom, type KeptRom } from './kept-rom.ts';
import type { ImportMessage, ImportRequest, UpgradeMessage, UpgradeRequest } from './import-worker.ts';
import { captureInstallPrompt, formatBytes, importSpaceProblem, installSafeAreaHook, registerServiceWorker, requestPersistence, warmAudioService } from './platform.ts';
import { dropPlayEntry, reopen } from './leave-guard.ts';
import { unlessLeaving } from './leaving.ts';
import { ScreenAwake } from './phone.ts';
import { isChunkError, loadChunk, StaleBuildError } from './chunk.ts';
import { identify, type Refusal, type RomGame } from './rom-check.ts';
import { downloadSave, hasSavedGame, savedGame } from './saved-game.ts';
import { showStorageProblem } from './storage-screen.ts';
import { checkImport, connect, deleteImport, ImportIncompleteError, listImports, openDb, removeOrphans, storageRefused, storageUnavailable, type Connection, type ImportMeta } from './store.ts';
import { unlessImporting, whileImporting } from './import-lock.ts';
import { crash } from './telemetry/crash.ts';
import { IMPORT_SECONDS_KEY } from './telemetry/perf.ts';
import { countGameLanguage, durationBucket, feature, initAnalytics, track, type FailureReason } from './telemetry/analytics.ts';
import { buildRomScreen, clearRomError, clearRomNotice, focusLost, johtoOpen, mountWizard, openRomDialog, setBackToGame, setConverting, setImportDone, setImportProgress, setJohto, setStart, showGameChoice, showNotKept, showPadNote, showRomError, showRomNote, showRomNotice, showRomStep, type JohtoState, type RomError, type RomPlace } from './rom-screen.ts';
import { answered, FirstRun, reportsOpen } from './first-run.ts';
import { goWithoutHeartGold, heartGoldGone, JOHTO, johtoAdded, johtoOn, keepJohto, settleJohto, turnOnJohto } from './johto.ts';
import { expectMods, modsLine, startWithoutMods } from './mods-on.ts';
import { holdGame, showOtherTab } from './one-tab.ts';
import { startPadNav } from './pad-nav.ts';
import { splashDone, splashPhase } from './splash.ts';
import { keepPageAtOrigin } from './page-origin.ts';
import { installTouchGuards } from './touch.ts';
import { recoverStaleBuild, staleBuildStarted } from './stale-build.ts';
import { updateNeedsChanged, watchForUpdate } from './update-toast.ts';
import { addContextSource, breadcrumb, captureError, initTelemetry, installGlobalHandlers, setTag } from './telemetry/index.ts';
import { chooseLanguage, language, loadLanguage, S, wordsLanguage, type Language } from './strings/index.ts';
import { readKeyboardLayout } from './controls.ts';

// Error reports (telemetry/): only with a DSN in the build (Vercel's VITE_SENTRY_DSN) and the player's setting on.
initTelemetry({
  // Dev builds (tests) may point reports at a local route; production builds read only the build's DSN.
  dsn: import.meta.env.VITE_SENTRY_DSN || (import.meta.env.DEV ? (window as { openSinnohTestDsn?: string }).openSinnohTestDsn : undefined),
  release: import.meta.env.VITE_OPENSINNOH_RELEASE,
  environment: import.meta.env.VITE_OPENSINNOH_ENV,
});
// OpenSinnoh UI (Options and our own screens): tokens, the theme override, fonts and the input density.
installUi();

/** OpenSinnoh's own words in `lang` (strings/): the tables, the components' words and index.html's static parts. */
async function applyLanguage(lang: Language): Promise<void> {
  await loadLanguage(lang);
  setUiWords(S.ui);
  document.documentElement.lang = wordsLanguage();
  const label = (selector: string, text: string) => document.querySelector(selector)!.setAttribute('aria-label', text);
  label('#main-canvas', S.page.fieldView);
  label('#battle-canvas', S.page.battle);
  label('#panel-canvas', S.page.touchPanel);
  for (const d of ['up', 'down', 'left', 'right'] as const) label(`#dpad [data-button="${d}"]`, S.page[d]);
  // The splash is gone once the first screen is up (a later call finds no Reload).
  const reload = document.querySelector('#splash-hint button');
  if (reload) reload.textContent = S.page.reload;
}
// Key names in Options › Controls by the keyboard's layout, where the browser tells it (controls.ts).
readKeyboardLayout();
dropPlayEntry();
startFlashing();
startMotion();
// The browser's install prompt can come before anything asks for it: keep it (platform.ts). Test builds get the safe-area hook.
captureInstallPrompt();
if (import.meta.env.DEV) installSafeAreaHook();
setTag('importer', IMPORTER_VERSION);
setTag('contracts', CONTRACTS_VERSION);
addContextSource(() => ({ viewport: `${innerWidth}x${innerHeight}`, dpr: devicePixelRatio || 1, touch: matchMedia('(pointer: coarse)').matches }));
installGlobalHandlers();
// iPhone: no loupe, callout or page zoom on the game's surfaces (touch.ts).
installTouchGuards();
// iPhone: touches land where things are drawn after the phone was turned (page-origin.ts).
keepPageAtOrigin();
// WebKit goes back a page on Backspace, out of the game, where nothing else takes the key (it is the game's SELECT).
addEventListener('keydown', (e) => {
  if (e.key === 'Backspace' && !(e.target instanceof HTMLElement && e.target.matches('input, textarea'))) e.preventDefault();
});
// The pad on the DOM screens that have no game behind them (the ROM page, the crash screen).
startPadNav({ openFile: openRomDialog, used: (confirm) => document.getElementById('picker-pad-note') && showPadNote(confirm) });

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const replay = params.has('replay');
/** The demo's folder, in the builds that have it (development and tests; production has none). */
const DEMO = import.meta.env.OPENSINNOH_DEMO;
/** The title screen opens every launch of the imported game; replays and dev packs skip it unless asked. */
const title = !replay && (!params.has('packs') || params.has('title'));
/** The game clock: the device's (or a `?clock=`/`?time=` start); none in replay mode (frozen in the game). */
const clock = replay ? undefined : deviceClock(clockOverride(params));
// Anonymous analytics (telemetry/analytics.ts): only in the production deployment, never in replays; dev builds (the browser spec) opt in.
initAnalytics({
  enabled: !replay && (import.meta.env.VITE_OPENSINNOH_ENV === 'production' || (import.meta.env.DEV && (window as { openSinnohTestAnalytics?: boolean }).openSinnohTestAnalytics === true)),
  version: import.meta.env.VITE_OPENSINNOH_RELEASE.slice(0, 7),
});
addEventListener('appinstalled', () => feature('app_installed'));

/** The ROM screen (rom-screen.ts): the picker or the session (the imports and the first-run setup). Never shown with the title. */
function show(screen: 'picker' | 'importing'): void {
  romScreen();
  showRomStep(screen);
  splashDone();
}

/** The player has a game or a save in this browser: the ROM page leaves out what is for a stranger (set before it is built). */
let returning = false;

/** Builds the ROM screen (once). A game started from the stored import has not built it yet. */
function romScreen(): void {
  if ($('rom').firstChild) return;
  buildRomScreen({
    onFile: (file, place) => void takeFiles([file], place).catch(notExpected),
    onStart() {
      // What the player saw is answered: the title asks only the rest (title/setup.ts).
      answered('addon');
      goHome();
    },
    onJohto() {
      turnOnJohto();
      feature('adventure', JOHTO);
      setJohto({ is: 'added', on: true });
      placeFocus();
    },
    onBack: goHome,
    onDemo: DEMO === null ? null : () => location.assign(`${location.pathname}?demo`),
  }, returning);
  setJohto(johtoStart);
  takeDrops();
}

/**
 * Shows an error on the picker, and the way back to the game when one is still stored. `rom`: what was imported; with
 * the kept ROM still there, trying again needs no file.
 */
async function fail(e: RomError, rom?: File | KeptRom): Promise<void> {
  const stored = await gameStored();
  const kept = rom && !(rom instanceof File) ? await findKeptRom('platinum') : null;
  show('picker');
  setConverting(null, false);
  setBackToGame(stored);
  showRomError(e, kept ? convertButton(kept) : undefined);
}

/** Taking a file or importing it ended in an error nobody foresaw: said (the page would look as if nothing was chosen) and reported. */
function notExpected(e: Error): void {
  console.error(e);
  const storage = storageUnavailable(e);
  track('rom_import_failed', { reason: storage ? 'storage' : 'other', returning });
  // Another tab in the way is no bug.
  if (!storage?.blocked) captureError(e, 'import');
  if (storage) return showStorageProblem(storage, e.message);
  fail({ heading: S.rom.importStopped, message: S.rom.importFailed, details: e.message }).catch((again: Error) => showStorageProblem({ blocked: false }, again.message));
}

/** Whether a game this version plays is stored: an import that fails late has taken the place of the one before it. */
async function gameStored(): Promise<boolean> {
  const db = await openDb();
  try {
    return (await listImports(db)).some((m) => !outdated(m) && (kindOf(m) === 'platinum' || (kindOf(m) === 'heartgold' && heartgoldPreview())));
  } finally {
    db.close();
  }
}

/** A failed start with mods on: the button that starts without them, for its notice (none otherwise). */
function withoutModsButton(): HTMLElement | undefined {
  const run = startWithoutMods();
  return run ? button(S.crash.withoutMods, { icon: 'mods', onClick: run }) : undefined;
}

/** The button that gives the player their save as a file, on the page that has no game to export it from. */
function exportButton(): HTMLElement {
  const save = async () => {
    const json = await savedGame();
    if (json !== null) downloadSave(json, null);
  };
  return button(S.rom.exportSave, { icon: 'export', onClick: () => void save().catch((e: Error) => showRomError({ heading: S.rom.exportFailed, message: e.message })) });
}

/** Whether a save is there; false, with a warning, when the browser does not say. */
const saveKept = (): Promise<boolean> => hasSavedGame().catch((e: Error) => (console.warn(`could not look for a save: ${e.message}`), false));

function goHome(): void {
  reopen(location.pathname);
}

/** An import that did not happen, in the player's words (a wrong file, no room). */
class ImportFailure extends Error {
  constructor(
    readonly reason: FailureReason,
    readonly shown: RomError,
  ) {
    super(shown.message);
  }
}

const countFailure = (e: ImportFailure, addon: boolean): void => track('rom_import_failed', { reason: e.reason, addon, returning });

/** The check before an import starts (before the file is read): room for it. `rom`: what is imported. */
async function preflight(addon: boolean, rom: File | KeptRom): Promise<ImportFailure | null> {
  // The old imports and what a killed one left go first: the space they free counts, and the new import does not write over their removal.
  await staleRemoved;
  const left = await removeOutdated();
  if (left) return left;
  // Room first: a full disk should not be found out 100 MB into the import. An import this one replaces gives its space back.
  const replaced = await replacedBytes(addon);
  const space = await importSpaceProblem(replaced);
  if (!space) return null;
  // The kept ROMs are a convenience: they give way, HeartGold's first, to what the player imports. (The ROM imported is then
  // kept again if it fits.) To a conversion of Platinum only HeartGold's does, and to one of HeartGold neither.
  const giving: KeptRom[] = [];
  for (const game of rom instanceof File ? (['heartgold', 'platinum'] as const) : rom.game === 'platinum' ? (['heartgold'] as const) : []) {
    const kept = await findKeptRom(game);
    if (!kept) continue;
    giving.push(kept);
    if (await importSpaceProblem(replaced + giving.reduce((sum, k) => sum + k.bytes, 0))) continue;
    for (const { game } of giving) {
      await removeKeptRom(game);
      if (addon !== (game === 'heartgold')) showNotKept(game);
    }
    return null;
  }
  return new ImportFailure('no_space', { heading: S.rom.notEnoughStorage, message: space });
}

/**
 * One import in the worker. `addon`: the file came from the add-on's picker (the worker refuses any other ROM then);
 * from the game's picker a Platinum or HeartGold ROM imports as that base game (the result's `base` says which).
 * Resolves with the stored import, once the older one of its kind is gone; rejects with an ImportFailure.
 */
function runImport(rom: File | KeptRom, addon: boolean, onProgress: (stage: string, value: number) => void): Promise<ImportMeta> {
  return whileImporting(() => importInWorker(rom, addon, onProgress));
}

/** `again`: the worker did not start before, and this is its second try (a dropped request, a busy phone). */
function importInWorker(rom: File | KeptRom, addon: boolean, onProgress: (stage: string, value: number) => void, again = false): Promise<ImportMeta> {
  breadcrumb('import', again ? 'worker not started, second try' : 'start');
  if (!again) track('rom_import_start', { addon, returning });
  onProgress(S.rom.steps.check, 0);
  const worker = new Worker(new URL('./import-worker.ts', import.meta.url), { type: 'module' });
  /** The worker has said something, so its script is there. */
  let runs = false;
  return new Promise<ImportMeta>((resolve, reject) => {
    worker.onerror = (e) => {
      worker.terminate();
      if (!runs && !again) return resolve(importInWorker(rom, addon, onProgress, true));
      captureError(new Error(`import worker: ${e.message || (runs ? 'crashed' : 'not loaded')}`), 'import');
      reject(new ImportFailure(runs ? 'crashed' : 'not_loaded', { heading: S.rom.importStopped, message: runs ? S.rom.workerCrashed : S.rom.workerNotLoaded, ...(e.message ? { details: e.message } : {}) }));
    };
    worker.onmessage = (e: MessageEvent<ImportMessage>) => {
      const m = e.data;
      runs = true;
      if (m.type === 'progress') return onProgress(S.rom.steps[m.step], m.value);
      worker.terminate();
      if (m.type === 'error') {
        // A rejected file (wrong ROM, too small) is the player's to fix; a thrown importer error is a bug.
        if (m.thrown !== undefined) captureError(Object.assign(new Error(m.details), { stack: m.thrown }), 'import', { extra: m.sha1 ? { rom: m.sha1 } : {} });
        return reject(new ImportFailure(m.reason, { message: m.message, ...(m.heading ? { heading: m.heading } : {}), ...(m.details ? { details: m.details } : {}) }));
      }
      if (m.notKept) {
        // The player's device or browser has no place for it: not a bug, and the import counts.
        breadcrumb('import', `ROM not kept: ${m.notKept}`);
        console.warn(`the ROM is not kept: ${m.notKept}`);
        showNotKept(addon ? 'heartgold' : 'platinum');
      }
      resolve(finishImport(m.meta, m.ms));
    };
    // The File, not its bytes: the worker reads it (once whole for the SHA-1, then a range at a time).
    worker.postMessage({ rom, addon, language: language(), heartgold: heartgoldPreview() } satisfies ImportRequest);
  });
}

/** An upgrade that takes longer than this is shown; the splash stands until then. */
const UPGRADE_SHOWN_MS = 700;

/**
 * Brings the stored imports to this version with the steps there are (import-upgrades.ts), in the import worker. `shown`: the
 * ROM page came up for it. `stopped`: the device did not let it, in the player's words. Not `ok` and not stopped: a step
 * failed, which is reported, and the game is converted again or asks for its ROM, as without steps.
 */
async function upgradeImports(kept: KeptRom[]): Promise<{ ok: boolean; stopped?: string; shown: boolean }> {
  breadcrumb('import', 'upgrade');
  // An upgraded import keeps its key, and is checked in full once.
  forgetChecked();
  const started = performance.now();
  let value = 0;
  const shown = setTimeout(() => {
    romScreen();
    setConverting('updating', true, { keep: S.rom.upgradingKeepOpen });
    setImportProgress(S.rom.upgrading, value);
    show('importing');
  }, UPGRADE_SHOWN_MS);
  const m = await upgradeInWorker(kept, (v) => {
    value = v;
    if ($('rom').firstChild) setImportProgress(S.rom.upgrading, value);
  });
  clearTimeout(shown);
  // A stop that nobody can explain counts as cut off, or an import that cannot be read would never get to its ROM.
  if (m.type === 'upgraded' || !m.stopped || !m.report) upgradeEnded();
  const page = !!$('rom').firstChild;
  if (page) setConverting(null, false);
  if (m.type === 'upgraded') {
    console.info(`stored game upgraded in ${Math.round(performance.now() - started)} ms`);
    return { ok: true, shown: page };
  }
  console.error(`the stored game was not upgraded: ${m.message}`);
  if (m.report) captureError(Object.assign(new Error(m.message), m.stack ? { stack: m.stack } : {}), 'import.upgrade');
  return { ok: false, shown: page, ...(m.stopped ? { stopped: m.words ?? S.rom.upgradeRefused } : {}) };
}

type UpgradeEnd = Exclude<UpgradeMessage, { type: 'progress' }> & { words?: string };

/** `again`: as `importInWorker`'s. A worker that does not start, or that the browser ends, has changed nothing. */
function upgradeInWorker(kept: KeptRom[], onProgress: (value: number) => void, again = false): Promise<UpgradeEnd> {
  const worker = new Worker(new URL('./import-worker.ts', import.meta.url), { type: 'module' });
  let runs = false;
  return new Promise((resolve) => {
    worker.onerror = (e) => {
      worker.terminate();
      if (!runs && !again) return resolve(upgradeInWorker(kept, onProgress, true));
      resolve({ type: 'failed', stopped: true, message: `import worker: ${e.message || (runs ? 'crashed' : 'not loaded')}`, stack: '', report: runs, words: runs ? S.rom.workerCrashed : S.rom.workerNotLoaded });
    };
    worker.onmessage = (e: MessageEvent<UpgradeMessage>) => {
      runs = true;
      if (e.data.type === 'progress') return onProgress(e.data.value);
      worker.terminate();
      resolve(e.data);
    };
    worker.postMessage({ upgrade: true, kept, language: language() } satisfies UpgradeRequest);
  });
}

async function finishImport(meta: ImportMeta, ms: number): Promise<ImportMeta> {
  if (!meta.addon) {
    try {
      sessionStorage.setItem(IMPORT_SECONDS_KEY, String(Math.round(ms / 100) / 10));
    } catch {
      // Blocked storage: the performance summary goes without the import time.
    }
  }
  const ownLanguage = SUPPORTED_ROMS[meta.romSha1]?.language;
  if (!meta.addon) countGameLanguage(ownLanguage);
  track('rom_import_done', { duration: durationBucket(ms), addon: !!meta.addon, returning });
  if (meta.addon) track('hgss_addon_enabled');
  console.info(`import done in ${ms} ms: ${meta.files} files, ${formatBytes(meta.bytes)}${meta.addon ? ` (${meta.addon})` : ''}`);
  await requestPersistence();
  const db = await openDb();
  try {
    // One import per base game and at most one add-on: a new import replaces the older one of its kind. A new base
    // import is the game this device plays next.
    for (const other of await listImports(db)) {
      if (other.key === meta.key || kindOf(other) !== kindOf(meta)) continue;
      if (!meta.addon && SUPPORTED_ROMS[other.romSha1]?.language !== ownLanguage) feature('language_changed', ownLanguage);
      await deleteImport(db, other.key);
    }
    if (!meta.addon) storeGame(meta.base ?? 'platinum');
  } catch (e) {
    // The browser refused the removal (a full device): not a bug. The new import is stored; the player frees space and chooses the file again.
    if (!storageRefused(e)) throw e;
    breadcrumb('import', `replaced import not removed: ${(e as Error).name}`);
    throw new ImportFailure('storage', { heading: S.rom.oldDataHeading, message: S.rom.oldDataStuck });
  } finally {
    db.close();
  }
  return meta;
}

/**
 * The imports from an older importer and the files of one that was killed halfway, removed once the page is up (deleting
 * 14,600 files held the ROM page for 1.8 s).
 * The browser can refuse the removal (Safari aborts it on a full device, or when the page goes to the background):
 * not a bug, and the next import removes what is left before it starts (`removeOutdated`). Any other failure is reported.
 */
let staleRemoved: Promise<void> = Promise.resolve();
function removeStale(db: Connection, stale: readonly ImportMeta[]): void {
  staleRemoved = (async () => {
    for (const m of stale) await db.use((d) => deleteImport(d, m.key));
    await unlessImporting(() => db.use(removeOrphans));
  })().catch((e: Error) => {
    if (storageRefused(e)) {
      console.warn(`the browser did not remove the old imported game: ${e.message}`);
      breadcrumb('import', `old import not removed: ${e.name}`);
      return;
    }
    console.error(`could not remove the old imported game: ${e.message}`);
    captureError(e, 'start');
  });
}

/**
 * Removes the outdated imports still stored, and what a killed one left, before an import starts: on a nearly full device
 * the new import has no room beside them. The browser refusing their removal stops the import with what to do.
 */
async function removeOutdated(): Promise<ImportFailure | null> {
  const db = await openDb();
  try {
    for (const m of (await listImports(db)).filter(outdated)) await deleteImport(db, m.key);
    await unlessImporting(() => removeOrphans(db));
    return null;
  } catch (e) {
    if (!storageRefused(e)) throw e;
    breadcrumb('import', `old import not removed: ${(e as Error).name}`);
    return new ImportFailure('storage', { heading: S.rom.oldDataHeading, message: S.rom.oldDataStuck });
  } finally {
    db.close();
  }
}

/**
 * The bytes of the stored import (base or add-on) that a new import of that kind replaces. Which base game a file is
 * is known only once it is read: with two base games stored, the smaller one's bytes count.
 */
async function replacedBytes(addon: boolean): Promise<number> {
  const db = await openDb();
  try {
    const imports = await listImports(db);
    if (addon) return imports.filter((m) => m.addon).reduce((sum, m) => sum + m.bytes, 0);
    const byGame = (['platinum', 'heartgold'] as const).map((g) => imports.filter((m) => kindOf(m) === g).reduce((sum, m) => sum + m.bytes, 0)).filter((n) => n > 0);
    return byGame.length ? Math.min(...byGame) : 0;
  } finally {
    db.close();
  }
}

/** Johto's place as the page opens: HeartGold is stored or not, or an update needs it once more. Set at boot. */
let johtoStart: JohtoState = { is: 'offer' };

/**
 * The session: what is given, what runs and what is ready. One import runs at a time (their memory), the game's first.
 * Start playing waits for the game (stored now or earlier) and for a HeartGold import that is given; the setup's open
 * questions do not hold it (the title asks them).
 */
const session = {
  /** The game is stored (this session's import is done, or a returning player adds HeartGold). */
  gameReady: false,
  /** The ROMs not imported yet, by place: the player's files, or the kept ROMs. */
  waiting: { game: null, johto: null } as Record<RomPlace, File | KeptRom | null>,
  /** The kept HeartGold ROM is due once the game is ready. */
  heartGoldAfter: false,
  /** The page converts what is kept and asks the player nothing: it goes on to the title by itself. */
  alone: false,
  running: null as RomPlace | null,
  /** The first-run setup, when this session asks one. */
  wizard: null as FirstRun | null,
};

/** Whether a place's ROM is given and not ready yet. */
const busy = (place: RomPlace) => session.running === place || session.waiting[place] !== null || (place === 'johto' && session.heartGoldAfter);

/** Start playing's state, from the session's; the keyboard goes to it once nothing is left to answer. */
function updateStart(): void {
  const why = !session.gameReady ? S.rom.stillImporting : busy('johto') ? S.rom.addonStillImporting : null;
  setStart(why, !why && !session.wizard?.asking && (focusLost() || document.activeElement?.id === 'fr-q'));
}

/** The control that had the keyboard went away: it goes to what is next. */
function placeFocus(): void {
  if (!focusLost()) return;
  if (!$('picker').hidden) $('rom-input').focus({ preventScroll: true });
  else if (session.wizard?.asking) session.wizard.focus();
  else $('start-playing').focus({ preventScroll: true });
}

/** The page cannot use what was given to `place`: said there. */
async function refuse(place: RomPlace, why: Refusal): Promise<void> {
  track('rom_refused', { reason: why.reason, addon: place === 'johto', returning });
  if (place === 'game') return fail(why);
  setJohto({ is: 'offer', error: why });
  placeFocus();
  // On a phone the place can be half below the fold.
  $('addon-error').scrollIntoView({ block: 'nearest' });
}

/** The two games that bring Johto. */
const forJohto = (game: RomGame | null): boolean => game === 'heartgold' || game === 'soulsilver';

/**
 * Files given to the page: from a place's picker, or dropped on it. Each goes to the place of the game it says it is, so
 * the two can come in either order, together, or to the wrong place; one that does not say is tried where it was given.
 */
async function takeFiles(files: readonly File[], place: RomPlace): Promise<void> {
  const found = await Promise.all(files.map((f) => identify(f)));
  const games = found.map((f) => f.game);
  clearRomError();
  session.alone = false;
  if (files.length === 2 && games.includes('platinum') && games.some(forJohto) && !session.gameReady && !busy('game')) {
    await addGame(files[games.indexOf('platinum')]!);
    return addHeartGold(files[games.findIndex(forJohto)]!);
  }
  if (files.length !== 1) return refuse(place, { reason: 'several_files', message: S.rom.dropOne });
  const [file, { game, refusal }] = [files[0]!, found[0]!];
  if (refusal) return refuse(place, refusal);
  if (game === 'platinum' && place === 'johto') {
    if (session.gameReady || busy('game')) return refuse(place, { reason: 'wrong_place', message: S.rom.platinumForJohto });
    setJohto({ is: 'offer', note: S.rom.wentToGame });
    return addGame(file);
  }
  // With the HeartGold preview on, a HeartGold ROM given as the game is the game (heartgold-preview.ts).
  if (place === 'johto' || game === 'soulsilver' || (game === 'heartgold' && !heartgoldPreview())) {
    if (place === 'game') showRomNote(S.rom.wentToJohto);
    return addHeartGold(file);
  }
  return addGame(file);
}

/** Whether an update takes the HeartGold ROM too, which is not kept: the page asks for it while the game converts. */
const heartgoldAgain = () => johtoStart.is === 'offer' && !!johtoStart.again;

/** Converts the game again from the kept ROM, on the session's page (convert-again.ts). */
async function convertGame(rom: KeptRom): Promise<void> {
  romScreen();
  clearRomNotice();
  session.alone = !heartgoldAgain();
  setConverting(repairing ? 'repairing' : 'updating', session.alone, { johto: !session.alone || session.heartGoldAfter });
  setImportProgress(S.rom.steps.check, 0);
  show('importing');
  await addGame(rom);
}
/** The stored game is of this version but a part of it is missing (else an update converts it). */
let repairing = false;

const convertButton = (rom: KeptRom) => button(S.storage.tryAgain, { icon: 'reset', onClick: () => void convertGame(rom).catch(notExpected) });

/** The game's ROM: the session, the first-run setup, the import. */
async function addGame(file: File | KeptRom): Promise<void> {
  if (busy('game')) return;
  const problem = await preflight(false, file);
  if (problem) {
    giveTryBack();
    countFailure(problem, false);
    return fail(problem.shown, file);
  }
  session.waiting.game = file;
  setImportProgress(session.running ? S.rom.waitingForHeartGold : S.rom.steps.check, 0);
  show('importing');
  if (!session.wizard && askReports) {
    session.wizard = new FirstRun(updateStart);
    mountWizard(session.wizard.root);
  }
  updateStart();
  session.wizard?.focus();
  void importNext().catch(notExpected);
}

/** The HeartGold ROM, for Johto: on the first screen too, before the game's. */
function addHeartGold(rom: File | KeptRom): void {
  if (busy('johto')) return;
  session.waiting.johto = rom;
  setJohto({ is: 'job', stage: session.running ? S.rom.waitingForPlatinum : S.rom.steps.check, value: 0, keep: session.alone });
  if (!$('importing').hidden) updateStart();
  placeFocus();
  void importNext().catch(notExpected);
}

/** The page for HeartGold's conversion from the kept ROM, beside a game that is ready. `tell`: the last one was cut off, so the player's button starts it. */
async function convertHeartGold(turn: 'convert' | 'tell' = 'convert'): Promise<void> {
  returning = true;
  romScreen();
  session.gameReady = true;
  setImportDone('platinum');
  session.alone = turn === 'convert';
  setConverting(session.alone ? (repairing ? 'repairing' : 'updating') : null, session.alone, { johto: true });
  // What Johto's place is about is there before the page is.
  if (turn === 'convert') setJohto({ is: 'job', stage: S.rom.steps.check, value: 0, keep: true });
  else await takeKeptHeartGold(turn);
  show('importing');
  updateStart();
  if (turn === 'convert') await takeKeptHeartGold(turn);
}

/** HeartGold's turn on the page: `turn` as `heartGoldTurn` has it. */
async function takeKeptHeartGold(turn: 'convert' | 'tell' | null): Promise<void> {
  session.heartGoldAfter = false;
  const kept = await findKeptRom('heartgold');
  if (kept && turn === 'convert') return addHeartGold(kept);
  if (kept && turn === null && session.alone) return goHome();
  // It gave way to the game (`preflight`), or waits for the button.
  await heartGoldStopped(kept && { heading: S.heartGoldCopy.stopped, message: S.heartGoldCopy.stoppedText, calm: true });
  updateStart();
}

/** The kept HeartGold ROM is not converted: said in Johto's place, with what to do, and the game can start without it. No `error`: it is not kept any more. */
async function heartGoldStopped(error: RomError | null): Promise<void> {
  heartGoldTold();
  const kept = await findKeptRom('heartgold');
  session.alone = false;
  setConverting(null, false);
  setJohto({
    is: 'offer',
    again: !kept,
    ...(error ? { error, copy: kept && button(S.storage.tryAgain, { icon: 'reset', onClick: () => void convertHeartGold().catch(notExpected) }) } : {}),
  });
}

/** The screen stays on while a ROM is imported: a phone locks sooner than an import ends, and a locked phone stops it. */
const importAwake = new ScreenAwake((message) => console.warn(message));
document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? importAwake.hide() : importAwake.show()));

/** sessionStorage: an import runs. Still there at the start of a page, that import was cut off (a reload, a tab the phone ended). */
const IMPORTING_KEY = 'opensinnoh:importing';
/** The browser asks before the page goes away. */
const askToLeave = (e: BeforeUnloadEvent) => e.preventDefault();

function guardImport(on: boolean): void {
  if (on) addEventListener('beforeunload', askToLeave);
  else removeEventListener('beforeunload', askToLeave);
  try {
    if (on) sessionStorage.setItem(IMPORTING_KEY, '1');
    else sessionStorage.removeItem(IMPORTING_KEY);
  } catch {
    // Blocked storage: a cut-off import goes without its notice.
  }
}

/** Whether this tab's last page went away in the middle of an import. Asked once. */
function wasInterrupted(): boolean {
  try {
    const was = sessionStorage.getItem(IMPORTING_KEY) !== null;
    sessionStorage.removeItem(IMPORTING_KEY);
    return was;
  } catch {
    return false;
  }
}

/** Imports what waits, one at a time. */
async function importNext(): Promise<void> {
  const place = session.waiting.game ? 'game' : 'johto';
  const { game, johto } = session.waiting;
  if (session.running || !(game ?? johto)) return;
  session.waiting[place] = null;
  session.running = place;
  importAwake.hold(true);
  guardImport(true);
  try {
    await (game ? importGame(game) : importHeartGold(johto!));
  } finally {
    importAwake.hold(false);
    guardImport(false);
    session.running = null;
    if (!$('importing').hidden) updateStart();
  }
  if (session.waiting.game || session.waiting.johto) return importNext();
  if (!session.gameReady) return;
  if (session.heartGoldAfter) return takeKeptHeartGold(heartGoldTurn());
  // An update that asked the player nothing goes on to the title.
  if (session.alone) goHome();
}

async function importGame(rom: File | KeptRom): Promise<void> {
  const heartGoldKept = !!(await findKeptRom('heartgold'));
  try {
    const meta = await runImport(rom, false, setImportProgress);
    session.gameReady = true;
    setImportDone(meta.base ?? 'platinum');
    // It gave way to the game or to its ROM (import-worker.ts).
    if (heartGoldKept && !(await findKeptRom('heartgold'))) showNotKept('heartgold');
  } catch (e) {
    if (!(e instanceof ImportFailure)) throw e;
    countFailure(e, false);
    // Back to the picker; the setup's answers so far are kept (each is stored at once).
    await fail(e.shown, rom);
  }
}

async function importHeartGold(rom: File | KeptRom): Promise<void> {
  try {
    const problem = await preflight(true, rom);
    if (problem) throw problem;
    await runImport(rom, true, (stage, value) => setJohto({ is: 'job', stage, value, keep: session.alone }));
    // The player added it for Johto: Johto is on (johto.ts says when it is not).
    setJohto({ is: 'added', on: johtoAdded() });
  } catch (e) {
    if (!(e instanceof ImportFailure)) throw e;
    countFailure(e, true);
    if (!(rom instanceof File)) return heartGoldStopped(e.shown);
    setJohto({ is: 'offer', error: e.shown });
  }
}

/** The session asks about error reports: still open on this device, set at boot. */
let askReports = false;

/** The whole page takes a drop (and must not navigate away to the file). */
function takeDrops(): void {
  /** Where a drop goes: the game's place while the picker shows, unless it lands on Johto's; only Johto's after that. */
  const placeOf = (e: DragEvent): RomPlace | null => {
    const picker = !$('picker').hidden;
    if (picker && !(johtoOpen() && e.composedPath().includes($('johto')))) return 'game';
    return johtoOpen() && (picker || !$('importing').hidden) ? 'johto' : null;
  };
  const light = (place: RomPlace | null) => {
    $('drop').classList.toggle('over', place === 'game');
    $('johto-add').classList.toggle('over', place === 'johto');
  };
  /**
   * A drag over the page says so again and again (`dragover`, at least twice a second), but not always when it ends or
   * leaves: a part of the page that is drawn anew under it gets no `dragleave`. So the light goes out by itself.
   */
  let out = 0;
  const lightFor = (ms: number) => {
    clearTimeout(out);
    out = window.setTimeout(() => light(null), ms);
  };
  for (const type of ['dragenter', 'dragover'] as const)
    addEventListener(type, (e) => {
      e.preventDefault();
      light(placeOf(e));
      lightFor(800);
    });
  // Also from one part of the page to the next, where the next dragover follows at once.
  addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) lightFor(100);
  });
  addEventListener('drop', (e) => {
    e.preventDefault();
    clearTimeout(out);
    light(null);
    const place = placeOf(e);
    if (place && e.dataTransfer?.files.length) void takeFiles([...e.dataTransfer.files], place).catch(notExpected);
  });
}

/** The ROM page as a start has it, not as an error comes back to it. */
function showPicker(notice?: { title: string; text: string }, action?: HTMLElement): void {
  track('rom_page_view', { returning });
  show('picker');
  if (notice) showRomNotice(notice.title, notice.text, action);
}

/** The re-import notice. Saves live in their own database (`lantern-nds-saves`, game-view.ts), which an import never touches. */
const updatedNotice = () => ({ title: S.rom.reimportUpdated, text: `${S.rom.saveSafe} ${S.rom.takes}` });
const incompleteNotice = (e: ImportIncompleteError) => ({ title: S.rom.reimport, text: `${S.rom.partMissing(e.detail)} ${S.rom.saveSafe}` });

const interruptedNotice = () => ({ title: S.rom.interrupted, text: returning ? `${S.rom.interruptedText} ${S.rom.saveSafe}` : S.rom.interruptedText });
/** The page was opened to import again (`?reimport`): the game is still there. */
const askedNotice = () => ({ title: S.rom.reimportAsked, text: `${S.rom.saveSafe} ${S.rom.takes}` });
const welcomeBack = () => ({ title: S.rom.welcomeBack, text: `${S.rom.welcomeBackText} ${S.rom.takes}` });

/** The game gives way to the ROM page. */
function hideGame(): void {
  for (const id of ['game', 'title']) document.getElementById(id)?.setAttribute('hidden', '');
}

/** OPTIONS > DATA and the title's setup: the game gives way to the session (no setup), which imports and then offers Start playing. */
async function importFromGame(file: File, addon: boolean): Promise<void> {
  hideGame();
  returning = true;
  romScreen();
  if (addon || (forJohto((await identify(file)).game) && !heartgoldPreview())) {
    // The game is here already: only HeartGold or SoulSilver is added.
    session.gameReady = true;
    setImportDone('platinum');
    show('importing');
    updateStart();
    return takeFiles([file], 'johto');
  }
  return takeFiles([file], 'game');
}

async function start(): Promise<void> {
  if (import.meta.env.DEV && params.has('ui-gallery')) {
    await (await import('./ui-gallery.ts')).mountGallery();
    return splashDone();
  }
  // The browser's language until the stored game's is known.
  await applyLanguage(chooseLanguage(undefined, navigator.languages));
  registerServiceWorker();
  watchForUpdate();
  // Two names for one opening, which are never added up: PostHog's web analytics knows only page views (docs/decisions.md).
  track('$pageview', pageView());
  track('app_open', whereFrom(document.referrer, location));
  const packs = params.get('packs');
  const demo = DEMO !== null && params.has('demo');
  setTag('source', packs !== null ? 'dev-packs' : demo ? 'demo' : 'imported');
  if (replay) setTag('replay', 'true');
  const at = params.get('at');
  if (at !== null && (packs === null || replay || title)) throw new Error('?at= starts a new game of the dev server\'s ?packs= at a tile: not without ?packs=, nor with ?replay or ?title');
  if (demo) {
    if (packs !== null) throw new Error('?demo and ?packs= are two different games: use one');
    track('demo_start');
    const [{ mountGame }, { staticSource }] = await Promise.all([loadChunk(() => import('./game-view.ts')), loadChunk(() => import('./pack-source.ts'))]);
    // The ROM page is one step back (Play the demo is a link-like step forward); Options › Data goes there too.
    const source = await staticSource(DEMO);
    // The demo of this build loaded: a later stale folder in this tab may restart once more.
    staleBuildStarted();
    return mountGame(source, { replay, title, imported: null, demo: { leave: goHome }, ...(clock ? { clock } : {}) });
  }
  if (packs !== null) {
    const [{ mountGame }, { devSource }] = await Promise.all([loadChunk(() => import('./game-view.ts')), loadChunk(() => import('./pack-source.ts'))]);
    return mountGame(await devSource(packs.split(',').filter(Boolean)), { replay, title, imported: null, ...(clock ? { clock } : {}), ...(at !== null ? { at } : {}) });
  }
  splashPhase('data');
  const db = await connect(openDb);
  // The page is going away for good (not into the back/forward cache): close the connection so a new version can upgrade the database.
  addEventListener('pagehide', (e) => !e.persisted && db.close());
  // One tab at a time (one-tab.ts); replays keep no save. Its screen speaks the stored game's language.
  if (!replay && !(await holdGame())) {
    const stored = await db.use(listImports);
    await applyLanguage(chooseLanguage(stored.find((m) => !m.addon)?.romSha1, navigator.languages));
    await showOtherTab();
    splashPhase('data');
  }
  let [imports, roms] = await Promise.all([db.use(listImports), findKeptRoms()]);
  const keptOf = (game: KeptRom['game']) => roms.find((r) => r.game === game) ?? null;
  // The stored game's language (an older import's too: its re-import notice speaks it), else the browser's.
  const gameSha1 = imports.find((m) => !m.addon)?.romSha1 ?? keptOf('platinum')?.sha1;
  await applyLanguage(chooseLanguage(gameSha1, navigator.languages));
  countGameLanguage(SUPPORTED_ROMS[gameSha1 ?? '']?.language);
  if (upgradable(imports, roms).length && takeUpgrade()) {
    returning = true;
    const { ok, stopped, shown } = await upgradeImports(roms);
    // Everything is as it was: nothing is removed, and the next start tries again.
    if (stopped !== undefined) {
      askReports = reportsOpen();
      show('picker');
      return showRomError({ heading: S.rom.upgradeStopped, message: stopped }, button(S.storage.tryAgain, { icon: 'reset', onClick: () => reopen() }));
    }
    // The page that showed it gives way to the game, which starts as any other time.
    if (ok && shown) return reopen();
    $('rom').hidden = true;
    [imports, roms] = await Promise.all([db.use(listImports), findKeptRoms()]);
  }
  const stale = imports.filter(outdated);
  // Before the game can open without the HeartGold import and drop Johto from its mods.
  if (imports.some((m) => m.addon)) keepJohto();
  // One import per base game: with more than one, the player chooses (remembered; `?game=` decides for dev and tests).
  // Without the HeartGold preview only Platinum plays (a stored HeartGold import stays, unused).
  const games = (heartgoldPreview() ? (['platinum', 'heartgold'] as const) : (['platinum'] as const)).flatMap((g) => {
    const m = imports.find((x) => kindOf(x) === g && !outdated(x));
    return m ? [{ game: g, meta: m }] : [];
  });
  const asked = gameParam(params.get('game'));
  if (asked && !games.some((g) => g.game === asked)) throw new Error(`?game=${asked}: that game is not imported on this device`);
  let game: ImportedGame | undefined = asked ?? (games.length === 1 ? games[0]!.game : undefined);
  if (!game && games.length > 1 && !params.has('reimport')) {
    const remembered = storedGame();
    const ordered = [...games].sort((a, b) => Number(b.game === remembered) - Number(a.game === remembered));
    romScreen();
    splashDone();
    game = await new Promise<ImportedGame>((resolve) => showGameChoice(ordered.map((g) => ({ id: g.game, name: g.meta.romName })), (id) => resolve(id as ImportedGame)));
    storeGame(game);
    $('rom').hidden = true;
  }
  let current: ImportMeta | undefined = games.find((g) => g.game === game)?.meta;
  // The follower add-on is Platinum's (docs/research/heartgold-1.md decision 3): HeartGold imports its own art.
  let addon: ImportMeta | undefined = game === 'heartgold' ? undefined : imports.find((m) => m.addon && !outdated(m));
  // A stored game: its chunk (three.js and the engine, its own chunk so the ROM page never loads it) downloads while
  // the import is checked and read. Handled here too, so a failure seen only by a start that went to the picker is quiet.
  let viewLoaded = false;
  const view = current && !params.has('reimport') ? loadChunk(() => import('./game-view.ts')).then((m) => ((viewLoaded = true), m)) : null;
  view?.catch(() => {});
  if (view) warmAudioService();
  // A partial import (an interrupted write, storage the browser trimmed) must not reach the field, where a missing file crashes it.
  let broken: { title: string; text: string } | undefined;
  if (current) {
    try {
      const meta = current;
      await db.use((d) => checkImport(d, meta));
    } catch (e) {
      if (!(e instanceof ImportIncompleteError)) throw e;
      breadcrumb('import', `incomplete: ${e.message}`);
      broken = incompleteNotice(e);
      current = undefined;
    }
  }
  let brokenAddon = false;
  if (addon) {
    const given = addon;
    try {
      await db.use((d) => checkImport(d, given));
    } catch (e) {
      if (!(e instanceof ImportIncompleteError)) throw e;
      // The add-on is optional: drop the broken one (its kept ROM repairs it, or Options › Data offers it again).
      console.warn(`dropped the incomplete follower add-on: ${e.message}`);
      breadcrumb('import', 'add-on incomplete, dropped');
      await db.use((d) => deleteImport(d, given.key));
      addon = undefined;
      brokenAddon = true;
    }
  }
  const heartGold = addon || game === 'heartgold' ? null : heartGoldToConvert(imports, keptOf('heartgold'));
  if (heartGold && current && !params.has('reimport')) {
    const turn = heartGoldTurn();
    if (turn) {
      wasInterrupted();
      repairing = brokenAddon;
      return convertHeartGold(turn);
    }
  }
  // Else it waits for the game's own import.
  session.heartGoldAfter = !!heartGold && (!current || params.has('reimport'));
  johtoStart = addon ? { is: 'added', on: johtoOn() } : session.heartGoldAfter ? { is: 'job', stage: S.rom.waitingForPlatinum, value: 0 } : { is: 'offer', again: stale.some((m) => m.addon) };
  if ($('rom').firstChild) setJohto(johtoStart);
  const again = current || params.has('reimport') ? null : romToConvert(imports, keptOf('platinum'));
  if (again) {
    wasInterrupted();
    returning = true;
    repairing = !!broken;
    if (takeTry()) return convertGame(again);
    showPicker({ title: S.rom.convertCutOff, text: `${S.rom.convertCutOffText} ${S.rom.saveSafe}` }, convertButton(again));
    return removeStale(db, stale);
  }
  if (!current || params.has('reimport')) {
    // Asked once per device (a returning player's re-import: usually nothing).
    askReports = reportsOpen();
    const interrupted = wasInterrupted();
    const saved = await saveKept();
    returning = !!current || saved;
    const notice = current ? askedNotice() : (broken ?? (stale.some((m) => !m.addon) ? updatedNotice() : interrupted ? interruptedNotice() : returning ? welcomeBack() : undefined));
    showPicker(notice, saved ? exportButton() : undefined);
    setBackToGame(!!current);
    return removeStale(db, stale);
  }
  giveTryBack();
  if (game !== 'heartgold') settleJohto(!!addon);
  if (addon) heartGoldReady();
  expectMods(importedScope(game ?? 'platinum'));
  const { importedSource } = await loadChunk(() => import('./pack-source.ts'));
  const source = await importedSource(db, current.key, addon?.key ?? null, importedScope(game ?? 'platinum'));
  if (!viewLoaded) splashPhase('game');
  const { mountGame } = await view!;
  setTag('rom', current.romSha1);
  if (addon) setTag('addon', addon.romSha1);
  // An older add-on's files (the base is current here) go while the game starts, not before it (and not after mountGame,
  // which resolves as the title ends: the field's first scene would wait on them).
  removeStale(db, stale);
  return mountGame(source, {
    replay,
    title,
    ...(clock ? { clock } : {}),
    imported: {
      addon: addon?.romName ?? null,
      removeAddon: async () => {
        // The ROM first: the next start would convert HeartGold again from it.
        await removeKeptRom('heartgold');
        if (addon) await db.use((d) => deleteImport(d, addon.key));
        goWithoutHeartGold();
        goHome();
      },
      heartGoldGone: game !== 'heartgold' && heartGoldGone(!!addon),
      goWithoutHeartGold,
      // OPTIONS > DATA and the title setup's ADD HEARTGOLD: the ROM screen's session (the game or the title gives way to
      // its progress, then Start playing; a refused file shows on its picker).
      importRom: (file, addon) => void importFromGame(file, addon).catch(notExpected),
      addAddon: (file) => void importFromGame(file, true).catch(notExpected),
      reimport: () => reopen(`${location.pathname}?reimport`),
      keptRom: keptOf('platinum')?.bytes ?? null,
      forgetRom: async () => {
        await removeKeptRom('platinum');
        await updateNeedsChanged();
      },
      keptHeartGold: keptOf('heartgold')?.bytes ?? null,
      forgetHeartGold: async () => {
        await removeKeptRom('heartgold');
        await updateNeedsChanged();
      },
      convertHeartGold: () => {
        hideGame();
        void convertHeartGold().catch(notExpected);
      },
      remove: async () => {
        // The ROMs first: the next start would convert the game again from them.
        await removeKeptRom('platinum');
        await removeKeptRom('heartgold');
        await db.use((d) => deleteImport(d, current.key));
        if (addon) await db.use((d) => deleteImport(d, addon.key));
        goWithoutHeartGold();
        goHome();
      },
    },
  });
}

start().catch((e: Error) => unlessLeaving(() => void startFailed(e)));

async function startFailed(e: Error): Promise<void> {
  // The demo of a replaced build: one restart into the latest, then the crash screen if that start fails too.
  if (e instanceof StaleBuildError) {
    breadcrumb('start', 'stale demo build');
    if (await recoverStaleBuild()) return;
    return crash(e, 'start');
  }
  // A stale chunk after a deploy: the crash screen says so and offers a reload.
  if (isChunkError(e)) return crash(e, 'start');
  forgetChecked();
  console.error(e);
  const storage = storageUnavailable(e);
  if (storage) {
    if (!storage.blocked) captureError(e, 'start', { fatal: true });
    return showStorageProblem(storage, e.message);
  }
  // A game that stopped halfway leaves its touch controls, which would lie over the page.
  $('game').hidden = true;
  if (e instanceof ImportIncompleteError) {
    // Not a bug in the game: the stored import is damaged (a file went missing while the game was loading). Import again.
    captureError(e, 'start', { fatal: true });
    askReports = reportsOpen();
    returning = true;
    const kept = await findKeptRom('platinum');
    if (!kept) {
      const saved = await saveKept();
      return showPicker(incompleteNotice(e), withoutModsButton() ?? (saved ? exportButton() : undefined));
    }
    // The start found every file, so it does not repair this by itself: the player's button does.
    repairing = true;
    return showPicker({ title: S.crash.incompleteTitle, text: `${S.rom.keptStill} ${S.rom.saveSafe}` }, convertButton(kept));
  }
  captureError(e, 'start', { fatal: true });
  show('picker');
  showRomError({ heading: S.rom.couldNotStart, message: [e.message, modsLine(e)].filter(Boolean).join(' ') }, withoutModsButton());
}
