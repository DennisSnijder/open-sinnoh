/**
 * OpenSinnoh's own words in English: the app shell's screens (the ROM page, the setup, Options, the crash and update
 * screens, notices and toasts) and the aria labels of the screens that recreate the DS. Never the game's text, which
 * comes from the ROM. The other languages' files (`de.ts`, `fr.ts` …) have the same keys (docs/translating.md); `index.ts` picks one.
 * Labels in capitals follow the DS's Options style (options-screen.ts shows them in sentence case).
 */

import type { ModProblem } from '@opensinnoh/game';
import type { RomRegion } from '@opensinnoh/nds';
import type { Question } from '../question.ts';

/** Names as a sentence lists them. */
const list = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** An add-on by its id, as a sentence names it (the pack of the player's HeartGold or SoulSilver ROM, importer `HGSS_PACK`). */
const addonName = (id: string) => (id === 'hgss' ? 'your HeartGold or SoulSilver ROM' : `the add-on ${id}`);
/** The same at a version of its data. */
const addonAt = (id: string, range: string) => (id === 'hgss' ? `HeartGold or SoulSilver ${range}` : `the add-on ${id} ${range}`);

/** What a restart of the game costs. */
const SINCE_SAVE = 'Progress since your last save is lost.';

/** Where a release of the game is from, or its language. */
const REGIONS: Record<RomRegion, string> = { us: 'US', eu: 'Europe', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', ja: 'Japan', ko: 'Korea' };

export const EN = {
  /** The decimal separator in sizes (1.5 MB). */
  decimal: '.',
  /** The units of sizes. */
  units: { kb: 'KB', mb: 'MB', gb: 'GB' },

  rom: {
    beta: 'Beta',
    kicker: 'Playable in your browser',
    pitch: 'Pokémon Platinum, rebuilt from the ground up.',
    runs: 'Runs right in your browser. No emulator, no download.',
    choose: 'Add your Pokémon Platinum ROM',
    chooseAgain: 'Add your Pokémon Platinum ROM again',
    chooseFile: 'Choose file',
    /** Which file, under the picker: `code` marks the file type. */
    need: <T>(code: (s: string) => T): (T | string)[] => ['The English, French, German, Italian, Spanish, Japanese or Korean version, as an ', code('.nds'), ' file made from your own cartridge.'],
    /** Under the picker, the whole of it: kept, never sent, and where it can be deleted (kept-rom.ts). */
    private: 'OpenSinnoh keeps your ROMs on this device, so updates do not ask for them again. They are never uploaded, and you can delete them in Options\u00a0›\u00a0Data.',
    dropHint: 'or drop it anywhere on this page',
    install: 'Install the app',
    installWhy: 'Install OpenSinnoh to play full screen and offline.',
    playDemo: 'Play the demo',
    demoWhy: 'No game at hand? Try a short original adventure made for OpenSinnoh. It needs no ROM.',
    pickerLabel: 'Pokémon Platinum',
    platinum: 'Pokémon Platinum',
    heartgold: 'Pokémon HeartGold',
    soulsilver: 'Pokémon SoulSilver',
    /** Either of the two that bring Johto. */
    johtoGame: 'Pokémon HeartGold or SoulSilver',
    /** The same in a list, of what a save uses. */
    hgss: 'your Johto ROM',
    stillImporting: 'Your game is still importing.',
    addonStillImporting: 'Your Johto ROM is still importing.',
    settingUp: 'Setting up your game',
    /** The game converts again from the kept ROM: for a new version, or because a part of it is missing. */
    updating: 'Updating your game',
    repairing: 'Repairing your game',
    yourGame: 'Your game',
    readyToPlay: 'Ready to play',
    legal: 'Unofficial fan project, not affiliated with Nintendo, Game Freak or The Pokémon Company.',
    reportsOff: 'Error reports are off until you allow them.',
    reportsNo: 'Error reports are off.',
    reportsOn: 'Error reports are on. You can turn them off under Options › Privacy.',
    space: (mb: number) => `Needs about ${mb} MB on this device.`,
    startPlaying: 'Start playing',
    sha1: (hash: string) => `SHA-1 of your file: ${hash}`,
    fileUnusable: 'That file could not be used.',
    imported: 'Imported',
    /** No room, or a browser that has no place for it. */
    notKept: 'Your Platinum ROM could not be kept on this device, so an update can ask for it again.',
    keptUnusable: 'The kept ROM could not be used.',
    keptUnreadable: 'The browser did not open it. Your save is safe. Try again, or choose your ROM file.',
    keptDamaged: 'It is damaged, so OpenSinnoh deleted it. Your save is safe. Choose your ROM file to go on.',
    /** The conversion was cut off, so it waits for the button now. */
    convertCutOff: 'Your game is not ready yet.',
    convertCutOffText: 'It has to be prepared again, and that has not finished. OpenSinnoh still has your ROM, so you do not need the file: try again, and keep this page open until it is done.',
    keptStill: 'OpenSinnoh still has your ROM, so you do not need the file: try again to repair the game.',
    /** The stored game is brought to the new version without its ROM (upgrade-import.ts): a matter of seconds. */
    upgrading: 'Preparing your game for the new version',
    upgradingKeepOpen: 'Keep this page open. This takes a few seconds, up to a minute on a phone.',
    /** The device did not let it: the game is as it was. */
    upgradeStopped: 'Your game could not be updated yet.',
    upgradeRefused: 'The browser could not save the changes. This happens when the device is nearly full, or when the page goes to the background. Your game and your save are safe, and you do not need your ROM file: free some space if needed, then try again.',
    addonUnusable: 'That file could not be used for Johto.',
    addLater: ' You can still play, and add it later in Options.',
    gameReady: 'Your game is ready.',
    tooSmall: (bytes: number) => `This file is too small to be a DS ROM (${bytes} bytes). It may not have been copied completely: copy it again, then choose it.`,
    tooLarge: (mb: number) => `This file is too large to be a DS ROM (${mb} MB). Choose the .nds file made from your Pokémon Platinum cartridge.`,
    /** Behind Details: what a bug report needs of the file. */
    details: 'Details',
    gameCode: (code: string, revision: number) => `Game code ${code}, revision ${revision}.`,
    unreadable: 'The browser could not read this file. If it is in cloud storage, download it to this device first, then choose it again.',
    isArchive: 'This is a compressed file, such as a ZIP or 7z. Unpack it first, then choose the .nds file inside.',
    isSave: 'This is a save file, not the game. Add your Platinum ROM first, then bring in the save under Options › Data › Import save.',
    notARom: 'This is not a Nintendo DS ROM. Choose the .nds file made from your Pokémon Platinum cartridge.',
    otherGame: 'This is another DS game. Choose the .nds file made from your Pokémon Platinum cartridge.',
    otherPokemon: (name: string) => `This is Pokémon ${name}, which is not supported. Choose the .nds file of Pokémon Platinum.`,
    /** A release of the game, by its own title, where it is from and its number. */
    release: (title: string, region: RomRegion, revision: number) => `${title} (${REGIONS[region]}, rev ${revision})`,
    otherRelease: (names: string) => `This release of Pokémon Platinum is not supported yet. Choose one of these: ${names}.`,
    cutOff: (game: string) => `This is ${game}, but the end of the file is missing. Copy it again or make a new dump of your cartridge, then choose that file.`,
    changed: (game: string) => `This is ${game}, but not an exact copy of the cartridge: it was patched, or the dump has an error. Choose an untouched dump.`,
    /** The import's steps, under its bar (import-progress.ts). */
    steps: { check: 'Checking your ROM', data: 'Reading texts and sounds', world: 'Building the world', pictures: 'Preparing the pictures', save: 'Saving on this device' },
    /** Players' real imports took 25 seconds to 5 minutes. */
    keepOpen: 'Keep this page open. This takes from half a minute on a fast computer to five minutes on a phone.',
    /** A HeartGold or SoulSilver release that is not ours. */
    otherJohto: 'This release of Pokémon HeartGold or SoulSilver is not supported yet. Johto needs the US, German, Italian or Spanish version of either.',
    platinumForJohto: 'This is Pokémon Platinum, which you already added. Johto needs Pokémon HeartGold or SoulSilver.',
    chooseGame: 'Choose your game',
    chooseGameWhy: 'More than one game is imported on this device. Each keeps its own saves.',
    quota: 'The browser ran out of storage space during the import. Free some space on your device, then try again.',
    storageAborted: 'The browser stopped saving the import. This happens when the page goes to the background (another app, a locked screen) or the device is nearly full. Keep OpenSinnoh open in front until the import is done, free some space if needed, then try again.',
    storageWriteFailed: "The browser could not write the import to your device. This usually means the device is nearly full, even when the browser still counts free room. Free some space on your device, then try again. A private window or a Guest session may not keep this much data: use a normal window.",
    importFailed: 'Something went wrong while the game was converted. Reload the page, then try again.',
    workerCrashed: 'Your device may have run out of memory. Close other tabs and apps, then try again.',
    workerNotLoaded: 'Part of OpenSinnoh could not be loaded. Check your connection, reload the page, then try again.',
    importStopped: 'The import stopped.',
    oldDataHeading: 'The old game data is still stored.',
    oldDataStuck: "The browser would not remove the previous version's game data, and the new import needs that room. Your save is stored apart and stays safe. Free some space on your device, then try again. Your browser's settings can also remove other websites' data; keep OpenSinnoh's, which holds your save.",
    notEnoughStorage: 'Not enough storage.',
    wentToJohto: 'That is your HeartGold or SoulSilver ROM, so it goes to Johto. Now add Pokémon Platinum, the game itself.',
    wentToGame: 'That is your Platinum ROM, so it is imported as your game. HeartGold or SoulSilver can still go here.',
    waitingForPlatinum: 'Waiting for Pokémon Platinum to finish.',
    waitingForHeartGold: 'Waiting for your Johto ROM to finish.',
    dropOne: 'Drop one Platinum ROM, with one HeartGold or SoulSilver ROM if you have it.',
    saveSafe: "Don't worry, your save is safe.",
    reimportUpdated: 'This update needs your ROM again.',
    reimport: 'OpenSinnoh needs your ROM again.',
    /** No game is stored any more, but a save is. */
    welcomeBack: 'Welcome back!',
    welcomeBackText: 'Your save is safe. Add your ROM again to go on.',
    takes: 'It takes from half a minute to five minutes.',
    interrupted: 'The import was interrupted.',
    interruptedText: 'Choose the file again, and keep this page open until it is done.',
    backToGame: 'Back to the game',
    backToGameWhy: 'Your game is still here. You do not have to add your ROM again.',
    partMissing: (detail: string) => `Part of the imported game is missing (${detail}).`,
    couldNotStart: 'OpenSinnoh could not start',
    /** The page was opened to import the ROM again, and the game is still there (Back to the game is beside it). */
    reimportAsked: 'Add your ROM again.',
    exportSave: 'Export save',
    exportFailed: 'Your save could not be exported.',
    padNote: "The file dialog is your system's, so it can need a mouse, keyboard or touch screen. Your controller works for everything after it.",
    padRefused: 'Your controller cannot open the file dialog here.',
    padRefusedText: 'This browser opens it only for a key press, click or tap. Press Enter or Space, click the box, or drop your ROM anywhere on this page. Your controller works for everything after it.',
    confirmWith: (button: string) => `Confirm with ${button}.`,
    /** What the player sees when the browser refuses the file dialog (the ROM page has its own, longer one). */
    dialogRefused: 'This browser opens the file dialog only for a key press, click or tap: press Enter, click or tap this button.',
  },

  /** The ROM page's second place: HeartGold or SoulSilver, for Johto. `b` marks a game's name. */
  johto: {
    optional: 'Optional',
    title: 'Sail on to Johto',
    offer: <T>(b: (s: string) => T): (T | string)[] => ['Have ', b('Pokémon HeartGold'), ' or ', b('SoulSilver'), ' too? Your team can sail to Johto after the Hall of Fame, and every Pokémon can follow you.'],
    facts: 'US, German, Italian or Spanish version: Johto speaks its language, and is still growing. About 210 MB and 20 seconds more.',
    /** While the game imports: the same offer, in a line. */
    short: 'Optional. With your HeartGold or SoulSilver ROM, a boat waits after the Hall of Fame.',
    again: 'This version of OpenSinnoh needs your HeartGold or SoulSilver ROM once more.',
    add: 'Add HeartGold or SoulSilver',
    added: 'Your Johto ROM is added',
    on: "Johto is on. After the Hall of Fame, talk to the sailor on Canalave City's dock. You can turn it off in Options › Data.",
    off: 'Every Pokémon can follow you. Johto is off: turn it on to sail there after the Hall of Fame.',
    turnOn: 'Turn on Johto',
  },

  /** The Johto ROM kept for updates (kept-rom.ts): its row in Options, and its conversion on the ROM page. */
  heartGoldCopy: {
    row: 'Kept Johto ROM',
    rowText: (size: string | null) => (size ? `Your Johto ROM (${size}), so updates\ndo not ask for it. It is never uploaded.` : 'None is kept: an update can ask for it.\n“Add your ROM again” takes this one too.'),
    confirm: { title: 'Delete the kept Johto ROM?', text: 'It is deleted from this device. Your game and your saves stay. An update can ask for your Johto ROM file again.', yes: 'Delete', no: 'Keep it' },
    forgotten: 'Deleted. An update can ask for your Johto ROM file again.',
    /** Options' ADD, when the add-on is not ready but its ROM is kept. */
    addText: 'OpenSinnoh still has your Johto ROM.\nADD prepares it again, without the file.',
    notKept: 'Your Johto ROM could not be kept on this device, so an update can ask for it again.',
    unusable: 'The kept Johto ROM could not be used.',
    unreadable: 'The browser did not open it. Try again, or add the file.',
    damaged: 'It is damaged, so OpenSinnoh deleted it. Add your Johto ROM file again.',
    stopped: 'Your Johto ROM is not ready yet.',
    stoppedText: 'It has to be prepared again, and that has not finished. Try again, and keep this page open until it is done.',
    still: 'OpenSinnoh still has your Johto ROM, so you do not need the file.',
    later: ' Your save is safe. You can play without it for now, but a save that uses it has to wait.',
  },

  /** index.html's static parts (main.ts sets them at boot). */
  page: {
    fieldView: 'Field view',
    battle: 'Battle',
    touchPanel: 'Touch panel',
    up: 'Up',
    down: 'Down',
    left: 'Left',
    right: 'Right',
    iosHint: 'Add OpenSinnoh to your Home Screen first.',
    iosHintText: 'Tap Share, then Add to Home Screen, and add your ROM there. Safari can clear your game and save after a week without a visit; the app keeps its own.',
    dismiss: 'Dismiss',
    reload: 'Reload',
  },

  splash: {
    data: ['Reading your game data…', 'Reading your game data is taking longer than usual. If OpenSinnoh is open in another tab, close it, then reload.'] as [string, string],
    game: ['Loading game…', 'Loading is taking longer than usual. Check your connection, then reload.'] as [string, string],
    graphics: ['Preparing graphics…', 'Preparing graphics is taking longer than usual. Reload to try again.'] as [string, string],
  },

  storage: {
    /** Another tab holds an older version of the browser's database open. */
    blocked: 'OpenSinnoh is open in another tab and blocks a storage update. Close the other tabs and reload.',
    /** The browser gives no access to its storage at all: the title, what it means, what can help. */
    unavailable: 'Your browser blocks its storage',
    unavailableText: 'OpenSinnoh keeps your game and your save in this browser, and the browser does not let it in right now. OpenSinnoh has not deleted anything.',
    unavailableTry: 'Reload first. If this stays, close the other tabs and restart your browser, leave the private window, allow cookies and site data for this page, or free some space on your device.',
    saveFull: 'Your browser is out of storage space, so this save was not written. Your previous save is kept. Free some space on your device, then save again.',
    saveFailed: (message: string) => `This save could not be written (${message}). Your previous save is kept. Try again in a moment.`,
    importFull: 'Your browser is out of storage space, so this file was not imported. Nothing was changed. Free some space on your device, then try again.',
    /** The save failed the game's own check (game `checkSave`), so it could not have been loaded again. */
    saveRefused: 'OpenSinnoh found a mistake in this save and did not write it: it could not be loaded again. Your previous save is kept. Play on for a moment, then save again.',
    /** The save the game must keep before it goes back to the title (after the credits, the Battle Tower's REST). */
    notSaved: 'Your game is not saved yet',
    tryAgain: 'Try again',
    notEnough: (needMb: number, free: string) =>
      `There is not enough free storage to set up the game. It needs about ${needMb} MB free and this browser has ${free}. Free some space on your device (or close other tabs and private windows), then try again.`,
    usedOf: (usage: string, quota: string) => `${usage} of ${quota} used.`,
    used: (usage: string) => `${usage} used.`,
    cannotPromise: (used: string) => `This browser cannot promise to keep\nyour data. Export your save. ${used}`,
    kept: (used: string) => `The browser keeps your game.\n${used}`,
    mayClear: (used: string) => `The browser may clear this when space\nis low. KEEP DATA asks it not to. ${used}`,
    installed: 'Installed. Open OpenSinnoh from your home screen or apps.',
    notInstalled: 'Not installed.',
  },

  update: {
    restart: 'Restart to update',
    ready: 'A new version of OpenSinnoh is ready.',
    /** The new version's importer changed: the ROM is imported once more after the restart. */
    needsRom: (games: readonly string[]) => `It needs your ${games.join(' and ')} ROM${games.length > 1 ? 's' : ''} again, so have the file${games.length > 1 ? 's' : ''} ready first. Your save is kept.`,
    /** The same, with the kept ROM: Platinum is converted by itself. `games`: those whose ROM it needs all the same. */
    converts: (games: readonly string[]) =>
      games.length
        ? `After the restart it prepares Pokémon Platinum again by itself, which can take a few minutes. It needs your ${games.join(' and ')} ROM again, so have that file ready first. Your save is kept.`
        : 'After the restart it prepares your game again by itself, which can take a few minutes. You do not need your ROM file, and your save is kept.',
    failed: (message: string) => `The update could not start: ${message}`,
  },

  crash: {
    updatedTitle: 'OpenSinnoh needs a reload',
    title: 'Something went wrong',
    /** `kept`: the suspend point holds the last moment before it, for CONTINUE. */
    updatedText: (kept: boolean) =>
      `A part of the game could not be loaded: a new version came out while this page was open, or the connection dropped. ${kept ? 'Your place is kept: reload, and CONTINUE goes on from there.' : 'Reload to continue; progress since your last save may be lost.'}`,
    incompleteTitle: 'Your imported game data is incomplete.',
    incompleteText: (kept: boolean) => `Reload to repair it: OpenSinnoh does that by itself if it still has your ROM, and asks for the file if not. ${kept ? 'Your saves and your place are kept.' : 'Your saves are kept; progress since your last save may be lost.'}`,
    stoppedTitle: 'The game stopped because of an error.',
    stoppedText: (kept: boolean): string => (kept ? 'Your place is kept: reload, and CONTINUE goes on from about a minute before it, or less.' : 'Progress since your last save may be lost.'),
    stoppedAtTitle: 'Your save was not changed.',
    /** The browser took the WebGL context away for good (the graphics driver or process went). */
    graphicsText: (kept: boolean) =>
      `The browser lost the game's graphics and did not bring them back. ${kept ? 'Your place is kept: reload, and CONTINUE goes on from there.' : 'Reload to continue; progress since your last save may be lost.'}`,
    reportSent: 'An anonymous error report goes to the developer. To add your own words, copy the details and paste them on Discord or GitHub.',
    copyToTell: 'Copy the details and paste them on Discord or GitHub, so this gets fixed.',
    showDetails: 'Show details',
    copyDetails: 'Copy details',
    copied: 'Copied. Now paste it on Discord or GitHub.',
    selectToCopy: 'The details are marked below: copy them.',
    reload: 'Reload',
    reimportRom: 'Add your ROM again',
    /** Under the message while mods are on: which, and the one the error names (`blamed`) or null. */
    modsOn: (list: string, many: boolean, blamed: string | null) => (blamed ? `The error came from the mod ${blamed}.${many ? ` Mods on: ${list}.` : ''}` : many ? `Mods are on: ${list}. One of them may be the cause.` : `The mod ${list} is on. It may be the cause.`),
    withoutMods: 'Start without mods',
  },

  /** Back while the game is played (leave-guard.ts), by what the suspend point keeps (suspend.ts `keeps`). */
  leave: {
    here: { title: 'Leave the game?', text: 'Your place is kept: CONTINUE goes on from here.', yes: 'Leave', no: 'Keep playing' },
    battle: { title: 'Leave the game?', loss: 'The battle is not kept: CONTINUE goes on from before it.', yes: 'Leave', no: 'Keep playing' },
    scene: { title: 'Leave the game?', loss: 'What you are doing now is not kept: CONTINUE goes on from before it.', yes: 'Leave', no: 'Keep playing' },
    save: { title: 'Leave the game?', loss: SINCE_SAVE, yes: 'Leave', no: 'Keep playing' },
  },

  /** Another tab or window has the game open (one-tab.ts). */
  otherTab: {
    title: 'OpenSinnoh is already open',
    /** `follows`: the suspend point is on, so the other tab hands its place over. */
    text: (follows: boolean): string =>
      `Another tab or window has the game open. ${follows ? 'If you play here, the other one stops and your place comes along.' : "Two at once would overwrite each other's saves. If you play here, the other one stops: save there first if you can."}`,
    play: 'Play here',
  },

  saveErrors: {
    notASave: 'This file is not a save: choose one exported from OpenSinnoh (.json) or a Pokémon Platinum cartridge save (.sav or .dsv).',
    newer: 'This save seems to be from a newer version of OpenSinnoh. Reload the page to update, then import it again.',
    /** The player's own save, not a file: it is there, but this version does not load it. */
    savedNewer: 'Your save seems to be from a newer version of OpenSinnoh, so it was not opened. It has not been changed. Reload the page to update, then continue.',
    savedUnreadable: 'Your save could not be opened. It has not been changed. You can export it under Options › Data and send it to us on Discord or GitHub, or go back to an earlier save there. If you start a new game, it is kept as an earlier save.',
    otherPacks: 'This save was made with a different set of packs.',
    needs: (list: string, many: boolean) => `It needs ${list}, which ${many ? 'are' : 'is'} not on: turn ${many ? 'them' : 'it'} on under Options › Data, or install ${many ? 'them' : 'it'} there first.`,
    /** The packs of the player's Johto ROM are among them. */
    needsRom: (list: string) => `It needs ${list}: add your Johto ROM under Options › Data.`,
    otherVersion: (ids: string, list: string) => `It was made with another version of ${ids} (the save has ${list}).`,
    without: (list: string, many: boolean) => `It was made without ${list}: turn ${many ? 'those mods' : 'that mod'} off, then import it again.`,
    inUse: (list: string, where: string) => `It still uses ${list} (${where}): turn it on, or leave its places and part with its Pokémon and items first.`,
    inUseRom: (list: string, where: string) => `It still uses ${list} (${where}): add your Johto ROM under Options › Data to go on.`,
    /** Where a save uses a mod (save-errors.ts `whereUsed`). */
    usePlace: 'where you are',
    usePokemon: 'a Pokémon from it',
    /** A Pokémon of it by its name (null: it has none here) and place (the PC box by its name). */
    pokemonIn: (name: string | null, at: string) => `${name ?? 'a Pokémon'} ${at === 'party' ? 'in your party' : at === 'daycare' ? 'at the Day Care' : `in the PC box ${at}`}`,
    useItem: 'one of its items',
    damaged: (detail: string) => `This save file is damaged or incomplete (${detail}). Your current save was not changed.`,
  },

  /** A save in Johto with Johto off (save-errors.ts): `place` is the map's name. */
  johtoSave: {
    /** CONTINUE. */
    saved: (place: string) => `Your save is in Johto (${place}), and Johto is off. Turn it on under Options › Data, then continue. Your save has not been changed.`,
    /** An imported file. */
    file: (place: string) => `This save is in Johto (${place}), and Johto is off. Turn it on under Options › Data, then import it again.`,
    /** Why Johto stays on, after "Johto stays on.". */
    turnOff: (place: string) => `Your save is in Johto (${place}). Take the boat back to Sinnoh and save there first.`,
  },

  /** A Platinum cartridge save at Options › Data › Import save (cart-save.ts). */
  cartSave: {
    title: 'Cartridge save',
    text: 'A Pokémon Platinum save. Check that it is yours; your file is not changed.',
    use: 'Use this save',
    name: 'Name',
    badges: 'Badges',
    playTime: 'Play time',
    party: 'Party',
    none: 'None',
    egg: 'Egg',
    mon: (name: string, level: number) => `${name}, Lv. ${level}`,
    boxes: 'PC boxes',
    boxed: (n: number) => `${n} Pokémon`,
    notBrought: 'Not brought over',
    /** What stays behind (`DroppedCode`), with how many. */
    dropped: {
      place: () => 'The place you saved in: you start outside the last Pokémon Center',
      copy: () => 'Perhaps your newest save: part of the file is missing or damaged, so this can be the one before it',
      mixedCopies: () => 'Part of the file is damaged: your PC boxes may be older or newer than your party, so a Pokémon can be missing or there twice',
      badEggs: (n: number) => `${n} damaged Pokémon`,
      unknown: (n: number) => `${n} ${n === 1 ? 'thing' : 'things'} this game does not know`,
      metPlaces: (n: number) => `Where ${n} Pokémon or ${n === 1 ? 'Egg' : 'Eggs'} came from, as it is no place on the map`,
      gts: () => 'Your Pokémon on the GTS',
      palPark: (n: number) => `${n} Pokémon waiting in Pal Park`,
      wonderCards: (n: number) => `${n} Wonder ${n === 1 ? 'Card' : 'Cards'}`,
      photos: (n: number) => `${n} contest and dress-up ${n === 1 ? 'photo' : 'photos'}`,
      tv: () => 'TV reports about you',
      chatot: () => 'The cry you recorded for Chatot',
      hallRecords: () => 'The Battle Hall record of each Pokémon',
      link: () => 'Your text speed (it is set on this device), your Pal Pad, recorded battles and what other players sent you',
    },
    /** Why a file cannot be used (`CartSaveErrorCode`). */
    refused: {
      size: 'This is not a whole cartridge save: a Pokémon Platinum save file is 512 KB. Nothing was changed.',
      'diamond-pearl': 'This save is from Pokémon Diamond or Pearl. Only a Platinum save can be brought over.',
      heartgold: 'This save is from Pokémon HeartGold or SoulSilver. Only a Platinum save can be brought over.',
      'not-platinum': 'There is no Pokémon Platinum save in this file. Nothing was changed.',
      unused: 'There is no save in this file yet. Save in the game, then copy the file again.',
      damaged: 'This save is damaged: neither of its two copies is whole. Copy it from the cartridge again.',
      language: 'This save is from a Korean Pokémon Platinum. It only goes with the Korean game. Nothing was changed.',
      challenge: 'This save was made during a Battle Frontier challenge. Finish the challenge or give it up, save, and copy the file again.',
      game: 'A cartridge save needs Pokémon Platinum. Import your ROM first.',
    },
  },

  /** The player's save as a Platinum cartridge file (Options › Data). */
  cartExport: {
    title: 'Platinum save (.sav)',
    text: 'For an emulator, a cartridge or PKHeX. Your save here does not change. To bring the file back, choose it at Import save.',
    download: 'Download .sav',
    done: 'Exported as .sav. Keep a backup of the save it replaces.',
    goesOn: 'Goes on in',
    stays: 'Not in the file',
    /** What a Platinum save has no place for (`LeftCode`), with how many. */
    left: {
      center: () => 'The place you saved in: the file goes on outside the last Pokémon Center in Sinnoh',
      johto: () => 'Everything from Johto: badges, the Pokégear, the story there',
      mods: () => 'What you did in your mods',
      pokemon: (n: number) => `${n} Pokémon that Platinum does not have`,
      items: (n: number) => `${n} ${n === 1 ? 'kind of item' : 'kinds of items'} that Platinum does not have`,
      moves: (n: number) => `${n} ${n === 1 ? 'move' : 'moves'} that Platinum does not have`,
      metPlaces: (n: number) => `Where ${n} Pokémon or ${n === 1 ? 'Egg' : 'Eggs'} came from, as Platinum has no such place`,
      names: (n: number) => `Letters of ${n} ${n === 1 ? 'name' : 'names'} that Platinum cannot write (a ? stands for each)`,
      wonderCards: (n: number) => `${n} Wonder ${n === 1 ? 'Card' : 'Cards'} and gifts not picked up`,
      photos: (n: number) => `${n} contest and dress-up ${n === 1 ? 'photo' : 'photos'}`,
      tv: () => 'TV reports about you',
      journal: (n: number) => `${n} Journal ${n === 1 ? 'page' : 'pages'} from Johto`,
      cheats: () => 'Your cheats, which are OpenSinnoh’s own',
      start: () => 'Your text speed, and where the people around you stand',
    },
    /** Why no file can be made (`CartExportErrorCode`). */
    refused: {
      challenge: 'This save was made during a Battle Frontier challenge. Finish the challenge or give it up, save, and export again.',
      party: 'Platinum has none of the Pokémon in your party. Take one along that it has, save, and export again.',
      game: 'Only a Pokémon Platinum save can be a .sav file.',
    },
  },

  /** A .sav of the save that is here: the file taken into it. */
  cartUpdate: {
    text: 'This is your save here, played on or changed. Update it and it keeps what the file cannot hold.',
    update: 'Update my save',
    replace: 'Use the file alone',
    kept: 'Stays from your save here',
    noRoom: (n: number) => `${n} Pokémon or ${n === 1 ? 'item' : 'items'} of your save here: there is no room beside the file's`,
    /** Why it can only take the save's place (`CartUpdateRefusal`). */
    refused: {
      older: 'It is not as far as your save here, so it can only take its place.',
      busy: 'Your save here is in the middle of something the file does not know, so it can only take its place.',
      party: 'Platinum has none of the Pokémon in your party here, so it can only take that save’s place.',
    },
    askSaved: { title: 'Update your saved game?', text: 'The save as it is now stays as “Earlier save”.', yes: 'Update', no: 'Not now' },
    askGame: { title: 'Update your last save?', text: 'The game goes on from it. The save as it is now stays as “Earlier save”.', loss: 'Progress since your last save may be lost.', yes: 'Update', no: 'Not now' },
  },

  newGame: {
    yourName: 'Your name',
    rivalName: "Your rival's name",
    missing: (label: string) => `${label} is missing.`,
    length: (label: string, max: number) => `${label} must be 1 to ${max} characters.`,
    badChars: (label: string, chars: string) => `${label} uses characters the game cannot show: ${chars}`,
    pickGender: 'Pick a gender.',
    blocked: (message: string) => `This browser blocks storage: ${message}`,
    corrupt: 'The stored new-game settings are corrupt.',
    notStored: (message: string) => `Could not store the settings: ${message}`,
  },

  /** Photo mode (photo/photo-screen.ts). */
  photo: {
    title: 'Photo mode',
    look: 'Look',
    looks: ['DS', 'Subtle', 'Cinematic'] as [string, string, string],
    reset: 'Reset the camera',
    back: 'Back',
    share: 'Share',
    save: 'Save photo',
    saved: 'Photo saved',
    notSaved: 'The photo was not saved.',
    notShared: 'The photo was not shared.',
    camera: 'Camera',
    keys: 'The arrow keys turn and tilt the camera. With Shift they move it. Plus and minus zoom.',
    helpMouse: 'Drag to look, scroll to zoom',
    helpTouch: 'Drag to look, pinch to zoom',
    helpPad: 'Look with the right stick',
    busy: 'Photo mode opens when you can walk',
    distortion: 'The camera does not work in the Distortion World',
    failed: (message: string) => `Photo mode did not open: ${message}`,
  },

  game: {
    namesUnused: (message: string) => `Your stored names are not used: ${message}`,
    auto: 'Auto',
    zoom: (label: string) => `Zoom ${label}`,
    speed: (n: number) => `Speed ${n}x`,
    soundUnsupported: 'This browser cannot play the sound here: the game goes on without it.',
    soundFailed: 'The sound did not load. Your next key or tap tries again.',
    pictureFailed: 'A picture could not be loaded. Open the screen again to try once more.',
    fullscreenFailed: (message: string) => `Fullscreen did not start: ${message}`,
    optionsReset: (problem: string) => `Your stored options could not be read (${problem}) and were reset.`,
    gamepadGone: 'Controller disconnected',
    gamepadHere: 'Controller connected',
    visualsEased: 'Visuals eased to keep the game smooth',
    newGameStarted: 'New game started.',
    backAtSave: 'Back at your last save.',
    /** The game was never saved. */
    backAtPlace: 'Back where you were.',
    /** The mod turned on again had put what it kept away in the save. */
    backAtSaveRestored: 'Back at your last save, with what you did in the mod before.',
    backAtSaveDropped: (n: number) => `Back at your last save, without the ${n} ${n === 1 ? 'thing' : 'things'} the mod kept in it.`,
    /** Turning a mod on or off was refused: the mod stays as it was; `why` is `saveImportMessage`'s. */
    modKept: (on: boolean, name: string, why: string) => `${name} stays ${on ? 'off' : 'on'}. ${why}`,
    saveFirst: 'Save first; the exported file is your last save.',
    exported: 'Exported.',
    saveTooLarge: 'This file is too large to be a save.',
    replaceSaved: { title: 'Replace your saved game?', text: 'The file takes its place. The saved game stays as “Earlier save”.', yes: 'Replace', no: 'Keep it' },
    replaceGame: { title: 'Replace this game?', text: 'The save file takes its place. Your last save stays as “Earlier save”.', loss: 'Progress since your last save may be lost.', yes: 'Replace', no: 'Keep it' },
    loadedSave: 'Loaded the save file. Save to keep it in this browser.',
    savedRestarting: 'Saved. Restarting…',
    restarting: 'Restarting…',
    /** Which mods are on is kept in the browser's storage, and it refused. */
    notRemembered: (why: string) => `The browser did not keep the choice (${why}).`,
    checkingStorage: 'Checking the storage of this browser…',
    romForgotten: 'Deleted. An update can ask for your ROM file again.',
    keepDone: 'Done. The browser will keep your game and saves.',
    keepRefused: 'The browser did not agree. It may clear your game when space is low, so export your save now and then.',
    modToggled: (on: boolean, name: string, result: string) => `${name} is ${on ? 'on' : 'off'}. ${result}`,
    /** The dev server's packs, edited, reloaded where the player stands (game-view.ts `reloadPacks`). */
    packsReloaded: (names: string) => `Reloaded ${names}`,
    packsNotReloaded: (names: string, why: string) => `${names} was not reloaded: ${why}. The game goes on as it was.`,
    modsUnreadable: (message: string) => `The list of mods could not be read: ${message}`,
    /** The card's back: `key` signs (signature-pen.ts); null: a tap on the box does. */
    signHint: (key: string | null) => (key ? `Press ${key} to sign` : 'Tap the box to sign'),
    /** The Pokétch: `key` (Y) turns the d-pad into a pointer on its screen. */
    watchHint: (key: string) => `Press ${key} to touch the screen`,
    /** The Underground: `key` (R) pings the touch radar; null: a tap on the ground does. */
    radarHint: (key: string | null) => (key ? `Press ${key} for the radar` : 'Tap the ground for the radar'),
    /** A new player on the keyboard (key-hint.ts): `key` (A) turns the intro's first message, the arrow keys walk, `key` (Start) opens the menu. */
    goOnHint: (key: string) => `Press ${key} to go on`,
    typeHint: 'Type the name, then press Enter',
    walkHint: 'Walk with the arrow keys',
    menuHint: (key: string) => `Press ${key} for the menu. Its Options list every key.`,
    /** After a message of the ROM's that names a DS button (key-hint.ts `messageHint`): `key` is that button here. */
    buttonIs: {
      run: (key: string) => `Hold ${key} to run`,
      autoRun: (key: string) => `Auto-run is on. Hold ${key} to walk`,
      menu: (key: string) => `Press ${key} for the menu`,
      evolution: (key: string) => `Press ${key} to stop an evolution`,
      registered: (key: string) => `Press ${key} for the registered item`,
      gear: (key: string) => `Press ${key} to change gear`,
    },
    /** After a CONTINUE from before the battle or the scene the player had stopped in. */
    backBefore: { battle: 'Back to just before the battle', scene: 'Back to a little before you stopped' },
  },

  title: {
    legal: 'Unofficial fan project · not affiliated with Nintendo, Game Freak or The Pokémon Company',
    screen: 'Title screen',
    tap: 'Tap to start',
    press: 'Press start',
    mysteryGift: 'Mystery Gift',
    /** CONTINUE goes on from later play with less time on it than the save (an older save file was imported and played on). */
    laterPlay: 'Continue goes on from where you last played. Your save with more play time is kept until you save, and as an earlier save after that.',
    /** CONTINUE is a new game's suspend point, over the save of `player`'s older adventure. */
    unsavedAdventure: (player: string) => `This new game is not saved yet. ${player}'s save is kept until you save over it: to go back to it, leave to the title from the start menu without saving.`,
    mainMenu: 'Main menu',
    options: 'Options',
    setup: 'Setup',
    setupHeading: { tab: 'Welcome to OpenSinnoh', lead: 'A few quick choices for this device. You can change them anytime in Options.' },
    newGameHeading: { tab: 'New game', lead: 'A choice for this new game.' },
    question: (step: number, steps: number) => `Question ${step} of ${steps}`,
    /** The ROM page once its question is answered. */
    allSet: 'That is all for now',
    rowanAsks: 'Professor Rowan asks how the game should look when you start a new game. Everything can be changed in Options.',
  },

  /**
   * What Professor Rowan asks in the middle of his introduction (title/look-questions.ts), in his voice and the game's
   * font: message markup, at most two lines of the box; the entries fit nine tiles.
   */
  rowan: {
    speed: {
      ask: 'I do tend to talk at length.\nShould I speak slowly or quickly?',
      entries: [
        { label: 'SLOW', line: 'There is no hurry. Let us take\nall the time in the world.' },
        { label: 'MID', line: 'An even pace, then.\nThat suits me well.' },
        { label: 'FAST', line: 'Quickly, then! There is so much\nto see out there!' },
      ],
    },
    look: {
      ask: 'This is the Sinnoh region.\nHow would you like to see it?',
      entries: [
        { label: 'DS', line: 'Just as it has always looked.\nNothing is added.' },
        { label: 'SUBTLE', line: 'Long shadows by day, and windows\nthat light the street at night.' },
        { label: 'CINEMATIC', line: 'Sunbeams and passing clouds, too.\nIt takes the most power of all.' },
      ],
    },
    menus: {
      ask: 'Pokémon will travel with you.\nHow should your menus look?',
      entries: [
        { label: 'ORIGINAL', line: 'The menus as they have always been.' },
        { label: 'MODERN', line: 'More at a glance, and larger\nto the touch.' },
      ],
    },
    closing: 'Very good! Should you ever change\nyour mind, look under OPTIONS.{clear}',
  },

  /** The setup's questions (title/setup-questions.ts): an answer's index is the stored choice. */
  ask: {
    reports: {
      title: 'Send reports and link visits?',
      text: 'If something breaks, OpenSinnoh can send a report so it gets fixed. It can also link your visits with a random number kept on this device, to see how many players come back. Visits, play time, progress and features used are counted either way.',
      entries: [
        { label: 'Allow', description: 'Sends errors and a speed summary, never names or saves, and links your visits.' },
        { label: "Don't allow", description: 'No error reports, no speed summary, and visits are not linked.' },
      ],
    },
    addon: {
      title: 'Sail on to Johto?',
      text: 'Optional. With your own Pokémon HeartGold or SoulSilver ROM, a boat to Johto waits after the Hall of Fame, and every Pokémon can follow you.',
      entries: [
        { label: 'Add HeartGold or SoulSilver', description: 'Choose the .nds file. Nothing is uploaded.' },
        { label: 'Skip', description: 'You can add it later in Options.' },
      ],
    },
    textSpeed: { title: 'Text speed', text: 'How fast should messages appear?', entries: [{ label: 'Slow' }, { label: 'Mid' }, { label: 'Fast' }] },
    visualStyle: {
      title: 'Visual style',
      text: 'Optional effects the DS never drew. The game plays the same either way.',
      entries: [
        { label: 'DS', description: 'The original look, as the DS draws it.' },
        { label: 'Subtle', description: 'Colour by the time of day, lamps that light the street at night, shadows in their own shape.' },
        { label: 'Cinematic', description: 'Adds sunlight through the leaves, passing clouds, water that mirrors and a soft blur far off. Heavier on phones.' },
      ],
    },
    menuStyle: {
      title: 'Menu style',
      text: 'How should the Pokémon and Bag screens look? The game plays the same either way.',
      entries: [
        { label: 'Original', description: 'As the DS draws them, from your ROM.' },
        { label: 'Modern', description: "OpenSinnoh's own style: more at a glance and bigger touch targets." },
      ],
    },
    introSkip: {
      title: 'Skip the introduction?',
      text: "You have seen Professor Rowan's introduction on this device before.",
      entries: [
        { label: 'Skip', description: 'Choose boy or girl and the names, then play.' },
        { label: 'Watch', description: 'The whole introduction, as on the DS.' },
      ],
    },
  },

  controls: {
    actions: {
      up: 'D-PAD UP',
      down: 'D-PAD DOWN',
      left: 'D-PAD LEFT',
      right: 'D-PAD RIGHT',
      a: 'A',
      b: 'B',
      x: 'X',
      y: 'Y',
      l: 'L',
      r: 'R',
      start: 'START',
      select: 'SELECT',
      fast: 'FAST-FORWARD',
      poketch: 'POKÉTCH',
    },
    reservedEscape: 'Escape cancels and goes back',
    reservedFast: (key: string) => `${key} toggles fast-forward`,
    reservedModifier: 'a modifier key',
    cannotBind: (key: string, reason: string) => `${key} cannot be bound: ${reason}.`,
    keys: {
      ArrowUp: 'Up',
      ArrowDown: 'Down',
      ArrowLeft: 'Left',
      ArrowRight: 'Right',
      Space: 'Space',
      Enter: 'Enter',
      Backspace: 'Backspace',
      Tab: 'Tab',
      ShiftLeft: 'Left Shift',
      ShiftRight: 'Right Shift',
      PageUp: 'Page Up',
      PageDown: 'Page Down',
    },
    numpad: (digit: string) => `Num ${digit}`,
    /** A pad's standard-mapping buttons 0 to 9, then its home button, as each pad prints them. */
    padFaces: {
      generic: ['Bottom button', 'Right button', 'Left button', 'Top button', 'Left bumper', 'Right bumper', 'Left trigger', 'Right trigger', 'Back', 'Start', 'Home'],
      xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'Xbox button'],
      playstation: ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'PS button'],
      nintendo: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', 'Minus', 'Plus', 'Home'],
    },
    /** Standard-mapping buttons 10 to 15, on every pad. */
    padSticks: ['Left stick press', 'Right stick press', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right'],
    button: (n: number) => `Button ${n}`,
    axis: (n: number, sign: string) => `Axis ${n} ${sign}`,
    unbound: 'Unbound',
    /** The key that turns fast-forward on and off, by its place: every keyboard has another character on it. */
    leftOfOne: 'the key left of 1',
  },

  options: {
    tab: 'Options',
    sections: 'Options sections',
    groups: { platinum: 'Platinum', additions: 'Additions', followers: 'Followers', display: 'Display', sound: 'Sound', play: 'Play', appearance: 'Appearance', touch: 'Touch', dpad: 'D-pad', face: 'Face buttons', other: 'Other buttons', setup: 'Setup', saves: 'Saves', app: 'App', gameData: 'Game data', adventures: 'Extra adventures', mods: 'Mods', cheats: 'Cheats', cheatField: 'In the field', cheatBattle: 'Battles', cheatNow: 'Do it now' },
    section: { game: 'GAME', device: 'DEVICE', controls: 'CONTROLS', data: 'DATA', privacy: 'PRIVACY' },
    needsGame: 'Kept in your save: change it\nonce a game is open.',
    auto: 'AUTO',
    full: 'FULL',
    themes: ['AUTO', 'DARK', 'LIGHT'] as [string, string, string],
    styles: ['DS', 'SUBTLE', 'CINEMATIC'] as [string, string, string],
    introSkip: 'INTRO SKIP',
    introSkipText: "Once you have seen Rowan's introduction,\nNEW GAME asks whether to skip it.",
    zoom: 'ZOOM',
    zoomText: 'How close the field is drawn.\nAUTO fits the DS view to the window.',
    renderScale: 'RENDER SCALE',
    renderScaleText: 'How sharp the 3D field is drawn. AUTO\nsaves power on phones; FULL is sharpest.',
    speed: 'FAST-FORWARD',
    speedText: 'The speed of fast-forward. Its button on\nthe screen turns it on and off.',
    /** `hold`: the key or pad button that is held; `toggle`: the key that keeps it on (none on a pad). */
    speedTextHeld: (hold: string, toggle: string | null) => (toggle === null ? `The speed of fast-forward:\nhold ${hold}.` : `The speed of fast-forward: hold ${hold}, or\npress ${toggle} to keep it on.`),
    volume: 'VOLUME',
    volumeText: 'The volume of the music and sounds\non this device.',
    mute: 'MUTE',
    muteText: 'Silences every sound on this device.',
    theme: 'THEME',
    themeText: "Light or dark for OpenSinnoh's own screens.\nAUTO follows this device.",
    windows: 'WINDOWS',
    windowsText: "The frame of OpenSinnoh's own windows.\nThe game's message box keeps its Frame.",
    /** The window frames, by id (`WINDOW_FRAMES`). */
    frames: { distortion: 'DISTORTION', slim: 'SLIM', drop: 'DROP' } as Readonly<Record<string, string>>,
    reduceFlashing: 'REDUCE FLASHING',
    reduceFlashingText: 'Softens lightning, white fades and\nbattle flashes. The game is unchanged.',
    reduceMotion: 'REDUCE MOTION',
    reduceMotionText: 'Stops swaying, sweeps and camera moves.\nSYSTEM follows this device.',
    motionModes: ['SYSTEM', 'ON'] as [string, string],
    visualStyle: 'VISUAL STYLE',
    visualStyleEased: 'Eased on this device to keep it smooth.\nPick it again for its full look.',
    visualStyleHeavy: 'Light through leaves, clouds and mirrors.\nHeavier: it may run slower on a phone.',
    visualStyleText: 'DS draws the field as the DS did. SUBTLE\nadds lamplight, colour and shadows.',
    menus: 'MENUS',
    menusModern: "OpenSinnoh's own style for Pokémon, Bag, PC\nand Pokédex. The game is unchanged.",
    menusOriginal: 'As the DS drew them, from your ROM.\nThe game is the same either way.',
    menuStyles: ['ORIGINAL', 'MODERN'] as [string, string],
    fullscreen: 'FULLSCREEN',
    fullscreenText: 'Fills the screen with the game.',
    photo: 'PHOTO MODE',
    photoText: 'The world stands still while you move\nthe camera and take a picture.',
    photoOpen: 'OPEN',
    photoAtTitle: 'Start or continue a game first.',
    controller: 'CONTROLLER',
    controllerText: (auto: string) => `Sets the confirm button and button names.\n${auto}`,
    autoFollows: 'AUTO follows the controller you use.',
    autoNoName: 'AUTO has no name for this one.',
    autoFound: (pad: string) => `AUTO found: ${pad}.`,
    angledCamera: 'ANGLED CAMERA',
    angledCameraText: 'A lower camera that follows you, in\ntowns and on routes. Caves keep the DS view.',
    roomCamera: 'ROOM CAMERA',
    roomCameraText: "On a wide screen the view stops at a room's\nwalls. Off, you stay in the middle.",
    controlSize: 'CONTROL SIZE',
    controlSizeText: 'The size of the on-screen buttons.\nS, M or L.',
    controlOpacity: 'CONTROL OPACITY',
    controlOpacityText: 'How solid the on-screen buttons are.',
    haptics: 'HAPTICS',
    hapticsText: 'A short buzz when you press an\non-screen button.',
    keepAwake: 'KEEP SCREEN ON',
    keepAwakeText: 'Stops the screen from turning off\nwhile you play.',
    bindWaiting: 'Press the key or controller button to use.\nEscape, or its own button, keeps it.',
    bindText: 'Choose it, then press a key or a\ncontroller button to use for this.',
    pressKey: 'PRESS A KEY OR BUTTON',
    bound: (action: string, what: string) => `${action} is now ${what}.`,
    swapped: (holder: string, now: string) => ` Swapped with ${holder}: it now uses ${now}.`,
    taken: (holder: string, what: string) => ` ${holder} no longer uses ${what}.`,
    keptForVisit: (text: string, error: string) => `${text} Kept for this visit only: ${error}`,
    deadZone: 'STICK DEAD ZONE',
    deadZoneText: 'How far a stick moves before it counts.\nRaise it if you move without touching it.',
    resetControls: 'DEFAULT CONTROLS',
    resetControlsText: 'Puts every key and controller button back\nas it was at first.',
    reset: 'RESET',
    controlsReset: 'Controls reset.',
    resetControlsConfirm: { title: 'Reset the controls?', text: 'Every key, every controller button and the stick setting go back to how they were at first.', loss: 'Your own are lost.', yes: 'Reset', no: 'Keep mine' },
    bindings: 'KEYS AND CONTROLLER',
    bindingsShow: 'SHOW',
    bindingsText: 'Lists the keys and controller buttons. They\nshow by themselves once you use either.',
    exportSave: 'EXPORT SAVE',
    export: 'EXPORT',
    exportSaveText: 'Downloads your last save as a file, with all of it: for a backup or another device. Save in the game first.',
    exportCart: 'EXPORT AS .SAV',
    exportCartText: 'Your last save as a Pokémon Platinum file (.sav), for an emulator, a cartridge or PKHeX. What Platinum has no place for stays here.',
    exportRefused: 'Not exported',
    importSave: 'IMPORT SAVE',
    chooseFile: 'CHOOSE FILE',
    importRefused: 'Save not imported',
    ok: 'OK',
    importSaveTitle: 'Puts a save file, ours or a Platinum cartridge\'s, in this browser. CONTINUE then loads it.',
    importSaveGame: 'Loads a save file, ours or a Platinum cartridge\'s, in place of this game. Save to keep it.',
    suspend: 'SUSPEND',
    suspendText: 'Keeps your place when the app is hidden;\nCONTINUE picks up there. SAVE still saves.',
    install: 'INSTALL APP',
    installButton: 'INSTALL',
    installText: 'Adds OpenSinnoh to your device: it opens\nfull screen and works offline.',
    update: 'UPDATE',
    restart: 'RESTART',
    updateText: 'A new version is ready. Restarting\nloads it.',
    updateTextRom: 'A new version is ready. It needs your ROM\nagain: have the file ready first.',
    updateTextConverts: (games: readonly string[]) => (games.length ? `A new version is ready. It needs your\n${games.join(' and ')} ROM again: have it ready.` : 'A new version is ready. It prepares your\ngame again by itself: a few minutes.'),
    restarting: 'Restarting…',
    updateConfirm: { title: 'Restart to update?', loss: SINCE_SAVE, yes: 'Restart', no: 'Not now' },
    updateConfirmRom: (games: readonly string[]): Question => ({ title: 'Restart to update?', text: `The new version needs your ${games.join(' and ')} ROM${games.length > 1 ? 's' : ''} again.`, loss: SINCE_SAVE, yes: 'Restart', no: 'Not now' }),
    updateConfirmConverts: { title: 'Restart to update?', text: 'The new version prepares your game again, which can take a few minutes.', loss: SINCE_SAVE, yes: 'Restart', no: 'Not now' },
    storage: 'STORAGE',
    keepData: 'KEEP DATA',
    ownGame: 'YOUR GAME',
    romPage: 'ROM PAGE',
    ownGameText: 'This is the demo. Play your own\nPlatinum ROM: the demo save stays.',
    keptRom: 'KEPT ROM',
    keptRomText: (size: string | null) => (size ? `Your Platinum ROM (${size}), so updates\ndo not ask for it. It is never uploaded.` : 'No ROM is kept: an update can ask for it.\n“Add your ROM again” keeps it, with room.'),
    keptRomConfirm: { title: 'Delete the kept ROM?', text: 'It is deleted from this device. Your game and your saves stay. An update can ask for your ROM file again.', yes: 'Delete', no: 'Keep it' },
    reimport: 'ADD YOUR ROM AGAIN',
    chooseRom: 'CHOOSE ROM',
    reimportText: 'Sets up your game from the ROM file again.\nYour saves are kept.',
    addon: 'Johto ROM',
    remove: 'REMOVE',
    add: 'ADD',
    addonOn: (johto: boolean): string => (johto ? 'Your Johto ROM is added: Johto is on, and\nevery Pokémon can follow you.' : 'Your Johto ROM is added: every Pokémon can\nfollow you. Turn on Johto under Extra adventures.'),
    addonOff: 'Adds HeartGold or SoulSilver: Johto after\nthe Hall of Fame, and every Pokémon can follow.',
    /** Following without it (`hasRom`: this is the player's own game, so it can be added). */
    followersFew: (hasRom: boolean): string => `Your first Pokémon walks behind you, if\nPlatinum can draw it.${hasRom ? ' Your Johto ROM adds the rest.' : ''}`,
    followersAll: 'The first Pokémon in your party\nwalks behind you.',
    followerTalkText: 'Talk to the Pokémon following you\nto see how it feels.',
    characterText: 'Your look in the field: as in Platinum, or\nEthan or Lyra from Johto.',
    characters: ['PLATINUM', 'JOHTO'] as [string, string],
    /** Why a row that only the add-on makes work is off. */
    needsAddon: (hasRom: boolean): string => (hasRom ? 'Needs your HeartGold or SoulSilver ROM.\nAdd it under Data › Johto ROM.' : 'Needs a HeartGold or SoulSilver ROM,\nwhich this game does not have.'),
    /** `mods`: those that are on and need it (`many`: more than one); `save`: where the player's save is or what of the add-on it uses, which keeps CONTINUE from loading it, or null. */
    addonConfirm: (mods: string, many: boolean, save: { place: string } | { uses: string } | null): Question => ({
      title: 'Remove your Johto ROM?',
      text: `It and what was made from it are deleted from this browser, and with them most followers and the looks of Ethan and Lyra.${mods ? ` ${mods} ${many ? 'turn' : 'turns'} off until you add it again.` : ''} Your saves are kept.`,
      ...(save ? { loss: `${'place' in save ? `Your save is in ${save.place}.` : `Your save uses your Johto ROM (${save.uses}).`} You cannot continue it until you add it again.` } : {}),
      yes: 'Remove',
      no: 'Keep it',
    }),
    deleteRom: 'DELETE GAME',
    delete: 'DELETE',
    deleteRomText: 'Deletes the game and every kept ROM from\nthis browser. Your saves are kept.',
    deleteRomConfirm: { title: 'Delete the imported game?', text: 'Its data and every kept ROM are deleted from this browser. Your saves are kept. To play again you need the ROM file.', yes: 'Delete', no: 'Keep it' },
    reports: 'ERROR REPORTS',
    reportsText: 'Error reports and a speed summary, no names.',
    links: 'LINK VISITS',
    linksText: 'Links the counts of your visits with a random number on this device. Off deletes the number. Visits, play time, progress and features used are counted either way, unless Do Not Track is on.',
    contact: 'Report a problem',
    contactText: 'Something wrong, or an idea? Tell us on Discord or GitHub.',
    contactOpen: 'OPEN',
    /** `opened`: the browser opened the page; else its address, to type. */
    contactDone: (opened: boolean, address: string): string => (opened ? 'Opened in a new tab.' : `Go to ${address}`),
    on: 'ON',
    off: 'OFF',
    modTitle: 'The page address picks the mods here:\nopen Options in a game.',
    modConfirmOnTitle: { title: 'Turn this mod on?', text: 'OpenSinnoh opens again with it. Your save is not changed.', yes: 'Turn on', no: 'Leave it off' },
    modConfirmOffTitle: { title: 'Turn this mod off?', text: 'OpenSinnoh opens again without it. Your save is not changed: CONTINUE asks you before it leaves anything out.', yes: 'Turn off', no: 'Keep it on' },
    modConfirmOn: { title: 'Turn this mod on?', text: 'The game restarts from your last save, with the mod.', loss: SINCE_SAVE, yes: 'Turn on', no: 'Leave it off' },
    modConfirmOff: { title: 'Turn this mod off?', text: 'The game restarts from your last save, without the mod. What you did in the mod stays in your save for when you turn it on again. If the save still uses the mod, it stays on.', loss: SINCE_SAVE, yes: 'Turn off', no: 'Keep it on' },
    installMod: 'INSTALL A MOD',
    chooseZip: 'CHOOSE .ZIP',
    installModText: "Adds a mod from its .zip file. A mod can't\nreach your files or the internet.",
    installFolder: 'INSTALL A MOD FOLDER',
    chooseFolder: 'CHOOSE FOLDER',
    installFolderText: 'Adds a mod from its folder, the one with\npack.json in it.',
    /** Under the heading of the mods that come with OpenSinnoh. */
    adventuresNote: 'They come with OpenSinnoh, and all of them can be on together.',
    /** Each by its id: what it is, where and when it starts, and what it needs. Always on its row; the same words as its pack.json. */
    adventures: {
      'aurora-isle': "A snowy isle with its own story. Talk to the northern sailor on Canalave City's dock, as soon as you get there.",
      'fogbound-valley': "A quest for a dragon in the mist. After Celestic Town's story, talk to the old man in the foggy north of Route 210. Needs your HeartGold or SoulSilver ROM.",
      johto: "The Johto region, with your own team. After the Hall of Fame, talk to the southern sailor on Canalave City's dock. Needs your HeartGold or SoulSilver ROM.",
    } as Record<string, string>,
    /** The help of such a row, beside those words. */
    adventureText: (version: string) => `Version ${version}. What you did in it stays in your save while it is off.`,
    /** A mod row's line: where it comes from (our words, before any of its author's), its version, who made it and what it adds. */
    modLine: (version: string, author: string | undefined, source: 'installed' | 'dev', description: string | undefined) =>
      `${{ installed: 'Installed by you', dev: 'From the dev server' }[source]}. Version ${version}${author ? ` by ${author}` : ''}.${description ? ` ${description}` : ''}`,
    manage: 'MANAGE',
    turnOn: 'TURN ON',
    turnOff: 'TURN OFF',
    /** The value of an installed mod's row while several are on: its place in their load order. */
    onAt: (at: number, of: number) => `ON, ${at} OF ${of}`,
    moveUp: 'MOVE UP',
    moveDown: 'MOVE DOWN',
    modOrder: (at: number, of: number, free: boolean) => `It loads ${at} of ${of}: where mods change the same thing, the lower one in the list wins.${free ? '' : ' Its place is set by the mods themselves.'}`,
    modConfirmMove: { title: 'Move this mod?', text: 'The game restarts from your last save, with the mods in the new order.', loss: SINCE_SAVE, yes: 'Move', no: 'Leave it there' },
    modConfirmMoveTitle: { title: 'Move this mod?', text: 'OpenSinnoh opens again with the mods in the new order. Your save is not changed.', yes: 'Move', no: 'Leave it there' },
    removeModConfirmSaved: (name: string, earlier: boolean): Question => ({ title: `Remove ${name}?`, text: `${earlier ? 'Your earlier save' : 'Your save'} was made with it, and OpenSinnoh keeps no other copy of the mod.`, loss: 'What you did in it cannot be played without the mod.', yes: 'Remove', no: 'Keep it' }),
    removeModConfirm: (name: string, on: boolean): Question => ({ title: `Remove ${name}?`, text: on ? 'It is turned off first: the game restarts from your last save without it. Then it is deleted from this browser.' : 'It is deleted from this browser.', ...(on ? { loss: SINCE_SAVE } : {}), yes: 'Remove', no: 'Keep it' }),
    removeModConfirmTitle: (name: string): Question => ({ title: `Remove ${name}?`, text: 'It is deleted from this browser, and as it is on, OpenSinnoh opens again without it. Your save is not changed: CONTINUE asks you before it leaves anything out.', yes: 'Remove', no: 'Keep it' }),
    /** A mod row whose add-on is missing or at another version (`need`: core `AddonNeed`, the first it lacks). */
    modNeeds: (need: { id: string; range: string; have: string | null }) =>
      need.have !== null
        ? `Needs ${addonAt(need.id, need.range)} (this one\nis ${need.have}): look for a newer mod version.`
        : need.id === 'hgss'
          ? 'Needs your HeartGold or SoulSilver ROM.\nAdd it under Data › Johto ROM.'
          : `Needs ${addonName(need.id)}, which\nthis game does not have.`,
  },

  /** A save and the mods it was made with (save-copy.ts). */
  /** The Cheats page (Options › Game › Cheats), and what the field says of it. */
  cheats: {
    title: 'Cheats',
    row: 'Cheats in this save',
    rowText: 'Walk through walls, catch every time, get any item.\nAll off until you turn them on.',
    open: 'OPEN',
    mainOff: 'For this save only. You are asked about a backup first.',
    mainAgain: 'For this save only. Your choices are still here.',
    mainOn: 'Turns them all off at once, and remembers your choices.',
    turnOnFirst: 'Turn cheats on first.',
    paused: 'Cheats are paused in the Battle Frontier. They are back when you leave the facility.',
    walls: 'Walk through walls',
    wallsText: 'Walls and people do not stop you, only water does. You can miss parts of the story and get stuck.',
    noWild: 'No wild Pokémon',
    noWildText: 'None in grass, caves and water. Those you fish for and those of the story still come.',
    catch: 'Catch every time',
    catchText: 'Every ball you throw at a wild Pokémon catches it.',
    shiny: 'Shiny wild Pokémon',
    shinyText: 'Every wild Pokémon you meet is shiny. Those that roam the region stay as they are.',
    exp: 'Experience',
    expText: 'How much experience your Pokémon get from a battle.',
    heal: 'Heal your team',
    healText: 'All HP and PP back, and no more poison, sleep or burns.',
    healButton: 'HEAL',
    healed: 'Your team is healed. Save in the game to keep it.',
    money: 'Money',
    moneyText: (max: string) => `Adds money, up to ${max}.`,
    moneyButton: 'ADD',
    moneyTitle: 'Add money',
    moneyAsk: (have: string, max: string) => `You have ${have}. The most you can carry is ${max}.`,
    moneyFill: 'FILL IT UP',
    moneyNow: (have: string) => `You now have ${have}. Save in the game to keep it.`,
    moneyFull: 'You carry the most there is already.',
    items: 'Items',
    itemsText: 'Rare Candy, Master Balls and more, straight into your Bag.',
    itemsButton: 'CHOOSE',
    center: 'Last Pokémon Center',
    centerText: 'Takes you to the door of the last one you were in. The way out when you are stuck.',
    centerButton: 'GO',
    centerAsk: { title: 'Go to the last Pokémon Center?', text: 'You leave this place at once, as with Teleport. Your team is not healed.', yes: 'Go', no: 'Stay here' },
    centerPartner: 'Not while someone travels with you.',
    centerLocation: 'Not from this place.',
    inWall: 'You are standing in a wall. If you cannot walk out, turn this on again or go to the last Pokémon Center.',
    startTitle: 'Turn cheats on?',
    startText: 'Cheats can break the story or get you stuck. A backup is a file of your last save: Options › Data › Import save puts it back.',
    startNoSave: 'Cheats can break the story or get you stuck. There is no save to go back to yet: close this and save in the game first if you want one.',
    startBackup: 'BACK UP AND TURN ON',
    startOnly: 'TURN ON ONLY',
    startedBackup: 'Your backup is downloaded, and cheats are on.',
    startedKept: 'Cheats are on. A copy of your last save is under Options › Data.',
    startedNoRoom: 'Cheats are on. The browser had no room for a copy of your last save.',
    started: 'Cheats are on.',
    itemsTitle: 'Get an item',
    find: 'Find an item',
    pockets: 'Pockets',
    popular: 'Popular',
    /** By the pocket's name in the pack; a pocket that is not here has its own. */
    pocket: { items: 'Items', medicine: 'Medicine', balls: 'Poké Balls', tmhms: 'TMs', berries: 'Berries', battle_items: 'Battle items' } as Record<string, string>,
    nothing: 'No item has that name.',
    have: (n: string) => `You have ${n}`,
    howMany: 'How many?',
    get: (n: number) => `GET ${n}`,
    got: (n: number, item: string) => `${n} × ${item} is in your Bag.`,
    /** `room`: how many more of it fit. */
    full: (room: number) => (room === 0 ? 'Your Bag has no room for more of these.' : `Your Bag has room for ${room} more of these.`),
    hud: 'Cheats are on',
    /** As a game opens: the cheats that are on. */
    playing: (list: string) => `Cheats are on: ${list}`,
    expTimes: (times: number) => `${times}x experience`,
  },
  modSaves: {
    /** `off`: at least one of them is not in the game now; else they are at another version. */
    leave: (list: string, off: boolean) => (off ? `Go on without ${list}?` : `Go on with this version of ${list}?`),
    leaveText: (n: number) => (n === 1 ? 'Your save holds 1 thing that has no place in this game now.' : `Your save holds ${n} things that have no place in this game now.`),
    leaveLoss: 'If you go on, what has no place in this game is left out of your save.',
    goOn: 'Go on',
    goBack: 'Go back',
    copied: 'A copy of your save as it is now stays under Options › Data.',
    keepIt: (heartgold: boolean): string => (heartgold ? 'To keep all of it, go back and add your Johto ROM again under Options › Data.' : 'To keep all of it, go back and turn the mod on again under Options › Data.'),
    keepOld: 'To keep all of it, go back and install the older version again.',
    noRoom: { title: 'Go on without a copy?', text: 'The browser has no room for the copy of your save. Go back to free some space first, or to export your save under Options › Data.', loss: 'What is left out cannot be brought back.', yes: 'Go on', no: 'Go back' },
    /** The safe answer was given. */
    stayed: 'Nothing was changed. Your save is as it was.',
    /** The game saved, but the copy of the save it replaced did not fit. */
    savedNoCopy: 'Saved. The browser had no room for a copy of the save that was here before.',
    /** A mod was turned on again that the copy still has the things of. */
    copyHasIt: (name: string) => `Your earlier save still has what you did in ${name}: Options › Data › Earlier save.`,
    /** `n`: its place in the list, the first without a number. */
    row: (n: number) => (n === 1 ? 'EARLIER SAVE' : `EARLIER SAVE ${n}`),
    restore: 'RESTORE',
    /** A save that another took the place of. */
    rowText: (player: string, when: string, mods: string) => `${player}'s save of ${when}, kept\nwhen another took its place${mods ? `. With ${mods}.` : '.'}`,
    confirm: (player: string, when: string, mods: string): Question => ({ title: `Go back to ${player}'s save?`, text: `It is of ${when}, ${mods ? `with ${mods} on` : 'without mods'}. The game restarts with it. The save you have now is kept as an earlier save.`, loss: SINCE_SAVE, yes: 'Restore', no: 'Stay here' }),
    /** One that this version of OpenSinnoh cannot read. */
    rowUnreadable: 'A save that could not be read, kept\nas it was.',
    confirmUnreadable: { title: 'Go back to the unreadable save?', text: 'This version could not read it; a newer version of OpenSinnoh may. The game restarts with it. The save you have now is kept as an earlier save.', loss: SINCE_SAVE, yes: 'Restore', no: 'Stay here' },
    /** At the title, with no save to continue: the last place kept the game from starting twice, and went out of the way. */
    waits: (player: string) => `${player}'s game is kept as “Earlier save” under Options › Data.`,
  },
  /** Which mods are on when the game starts (mods-start.ts), said at the title. */
  modStart: {
    /** The add-on's import went with an update. `off`: what waits for it (the mods' names, `followers`, `look`). */
    heartGold: (off: string) => `This version of OpenSinnoh needs your HeartGold or SoulSilver ROM once more. Off until you add it: ${off}.`,
    followers: 'most following Pokémon',
    look: 'your Johto look',
    dontShow: "Don't show again",
    /** Mods that waited (for the add-on, or because they did not load) are on. */
    back: (names: string, many: boolean) => `${names} ${many ? 'are' : 'is'} on again.`,
    /** CONTINUE, with a save made with mods that are off, though the player did not turn them off. */
    turnOn: (names: readonly string[]): Question => ({
      title: names.length === 1 && names[0]!.length < 32 ? `Turn on ${names[0]}?` : 'Turn on your mods?',
      text: `Your save was made with ${list(names)}, which ${names.length > 1 ? 'are' : 'is'} off now. You can turn ${names.length > 1 ? 'them' : 'it'} on later too, under Options › Data.`,
      yes: 'Turn on',
      no: 'Leave off',
    }),
  },
  /** Installing and removing mods (Options › Data; mod-install.ts): results and why a mod was refused, in plain words. */
  mods: {
    /** Names in a sentence. */
    list,
    installed: (name: string, version: string) => `Installed ${name} ${version}. Turn it on below.`,
    /** Installed, but an add-on it needs is not added yet (`addon`: `addonName`). */
    installedNeeds: (name: string, version: string, addon: string) => `Installed ${name} ${version}. It needs ${addon} before it can be turned on.`,
    /** An add-on by its id, as a sentence names it. */
    addonName,
    /** Why a mod cannot be turned on: an add-on it needs is missing or at another version (`need`: core `AddonNeed`). */
    needsAddon: (name: string, need: { id: string; range: string; have: string | null }) =>
      need.have !== null
        ? `${name} needs ${addonAt(need.id, need.range)}, and this game has ${need.have}. Look for a version of the mod made for it.`
        : `${name} needs ${addonName(need.id)}, which this game does not have yet.${need.id === 'hgss' ? ' Add it under Options › Data › Johto ROM.' : ''}`,
    /** Remembered mods whose add-on is gone (game-view.ts): the game opened without them. */
    leftOffAddon: (names: string, many: boolean, addon: string) => `The game opened without ${names}: ${many ? 'they need' : 'it needs'} ${addonName(addon)}. ${addon === 'hgss' ? 'Add it again under Options › Data › Johto ROM' : 'Install it again under Options › Data'}, and ${many ? 'they turn' : 'it turns'} on again.`,
    updated: (name: string, from: string, to: string) => `Updated ${name} from ${from} to ${to}.`,
    /** A new version of a mod that is on. */
    updateAsk: (name: string, from: string, to: string) => ({ title: `Update ${name} from ${from} to ${to}?`, text: 'The game restarts from your last save, with the new version.', loss: SINCE_SAVE, yes: 'Update', no: `Keep ${from}` }),
    updateKept: (name: string, version: string, why: string) => `${name} stays at ${version}. ${why}`,
    updateMajor: (saved: string, version: string) => `Your save was made with version ${saved} and cannot go on with ${version}.`,
    updateInUse: (where: string) => `Your save still uses something the new version does not have (${where}).`,
    /** Over a mod that is off and in the player's save, at another major version. */
    newMajor: (name: string, saved: string, version: string): Question => ({ title: `Replace ${name} ${saved}?`, text: `Your save was made with this version, and ${version} takes its place.`, loss: `The save cannot go on with ${version}.`, yes: 'Replace', no: `Keep ${saved}` }),
    moved: (name: string, at: number, of: number) => `${name} now loads ${at} of ${of}.`,
    moveKept: (name: string, why: string) => `${name} stays where it is. ${why}`,
    /** Two mods that do not load together. */
    clash: (names: string) => `${names} cannot be on together: both add someone with the same number to one map, which their makers can change`,
    /** What two mods both change (`things`: `kinds`), and which of them wins. */
    alsoChanged: (other: string, things: string, wins: string) => `It changes some of the same things as ${other}: ${things}. Where they differ, ${wins} wins.`,
    kinds: {
      maps: (n: number) => `${n} ${n === 1 ? 'map' : 'maps'}`,
      events: (n: number) => `${n} ${n === 1 ? 'event' : 'events'}`,
      texts: (n: number) => `${n} ${n === 1 ? 'text' : 'texts'}`,
      pokemon: (n: number) => `${n} Pokémon`,
      trainers: (n: number) => `${n} ${n === 1 ? 'Trainer' : 'Trainers'}`,
      moves: (n: number) => `${n} ${n === 1 ? 'move' : 'moves'}`,
      items: (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`,
      shops: (n: number) => `${n} ${n === 1 ? 'shop' : 'shops'}`,
      pictures: (n: number) => `${n} ${n === 1 ? 'picture' : 'pictures'}`,
      sounds: (n: number) => `${n} ${n === 1 ? 'sound' : 'sounds'}`,
      other: (n: number) => `${n} other ${n === 1 ? 'thing' : 'things'}`,
    },
    /** A dev server serves a mod with the installed one's id: its copy is the one listed and played while it runs. */
    devServed: (name: string) => `While the dev server serves ${name}, its copy is the one listed here and played.`,
    removed: (name: string) => `Removed ${name}.`,
    /** A mod's Pokétch app failed in the sandbox: it is off in this save until its mod is updated (`why` is the mod's error, as is). */
    appOff: (app: string, why: string) => `The Pokétch app ${app} stopped working and stays off until a new version of its mod fixes it. ${why}`,
    /** A mod's Pokétch app could not run here (the browser stopped a call, or the sandbox did not load): off until a reload. */
    appStopped: (app: string, why: string) => `The Pokétch app ${app} could not run and is off until OpenSinnoh is opened again. ${why}`,
    /** Remembered mods that do not load (game-view.ts): the game opened without them. */
    leftOff: (names: string, many: boolean, why: string, rest: string) => `The game opened without ${names}: ${many ? 'they do' : 'it does'} not load (${why}). Turn ${many ? 'them' : 'it'} on again in Options › Data once that is fixed.${rest ? ` Still on: ${rest}.` : ''}`,
    /** An installed mod that names what this version of the game no longer has (mod-recheck.ts): it stays on. */
    mayFail: (name: string, detail: string) => `${name} may not work with this version of OpenSinnoh: ${detail}. Look for a newer version of the mod.`,
    removeKept: (name: string, why: string) => `${name} stays installed. ${why}`,
    refused: (why: string) => `The mod was not installed. ${why}`,
    noRoom: 'The browser has no room to keep the mod. Free some space and try again.',
    notZip: 'This file is not a .zip file. Choose the mod as a .zip, or install its folder.',
    tooLarge: (mb: number) => `It is larger than ${mb} MB, too large for a mod.`,
    tooManyFiles: (n: number) => `It holds more than ${n} files, too many for a mod.`,
    noManifest: 'It has no pack.json, so it is not a mod (or the .zip holds more than one folder).',
    badManifest: (detail: string) => `Its pack.json is not right: ${detail}.`,
    badFile: (detail: string) => `One of its files cannot be read: ${detail}.`,
    unsafePath: (path: string) => `It holds a file outside its own folder (${path}).`,
    notAMod: (name: string) => `${name} is a game, not a mod: its pack.json names no base game.`,
    otherBase: (name: string, base: string, have: string) => `${name} is made for ${base}, and this game is ${have}.`,
    engine: (name: string, range: string, have: string) => `${name} needs OpenSinnoh's mod version ${range}, and this OpenSinnoh has ${have}. Look for a version of the mod made for it.`,
    bundled: (name: string) => `${name} comes with OpenSinnoh: turn it on below instead.`,
    namespace: (name: string, detail: string) => `${name} adds things outside its own name, where they could clash with the game or other mods: ${detail}.`,
    needsPack: (name: string, packs: string) => `${name} needs ${packs}, which this game does not have. A mod builds only on its game and its add-ons, never on another mod.`,
    brokenRefs: (name: string, detail: string) => `${name} names something this game does not have: ${detail}.`,
    gameFile: (name: string, ref: string) => `${name} names a file of the game that the game does not use: ${ref}.`,
    badData: (name: string, detail: string) => `${name}'s data does not fit this game: ${detail}.`,
    missingFile: (name: string, path: string) => `${name} names a file it does not include: ${path}.`,
  },

  /** What is wrong with a mod's files (mod-install.ts). */
  modFiles: {
    /** The check's own words (packages/game mod-files.ts), which name the file. */
    problem: (p: ModProblem) => `${p.message}.`,
    /** A file of a .zip that does not match its checksum. */
    damaged: (path: string) => `${path}: the file is damaged in the .zip. Download the mod again.`,
  },

  /** The Modern menus' own words (ui/modern-*.ts); the rest of those screens is the ROM's text. */
  modern: {
    pockets: 'Pockets',
    registered: 'Registered',
    emptyPocket: 'Nothing in this pocket.',
    move: 'Move',
    cancelMove: 'Cancel',
    heldItem: 'Holds an item',
    capsule: 'Capsule',
    page: 'page',
    natureUp: 'Raised by its nature',
    natureDown: 'Lowered by its nature',
    raised: 'Has just gone up',
    emptySlot: (n: number) => `Empty slot ${n}`,
    nothingHere: 'No Pokémon here.',
    marks: ['Circle', 'Triangle', 'Square', 'Heart', 'Star', 'Diamond'],
    boxFast: 'Quick cursor',
    boxFilter: 'Filter by mark',
    boxFilterOff: 'Filter off',
    boxFilterItem: 'Has an item',
    /** HeartGold's POKéGEAR until it is built (H5). */
    pokegearSoon: 'The Pokégear isn’t ready in this preview yet.',
  },

  /** @opensinnoh/ui's own words (components.ts `setUiWords`). */
  ui: {
    on: 'On',
    off: 'Off',
    previous: (label: string) => `Previous ${label}`,
    next: (label: string) => `Next ${label}`,
    tabs: 'tabs',
    back: 'Back',
    dismiss: 'Dismiss',
    close: 'Close',
    busy: 'Busy',
    hp: (now: number, max: number) => `HP ${now} of ${max}`,
  },

  /** Aria labels of the screens that recreate the DS (their text is the ROM's). */
  aria: {
    hud: { watch: 'Watch', menu: 'Start menu', fast: 'Fast-forward', fullscreen: 'Fullscreen', photo: 'Photo mode' },
    closeWatch: 'Close watch',
    watch: 'Watch',
    close: 'Close',
    back: 'Back',
    stop: 'Stop',
    newerPage: 'Newer page',
    olderPage: 'Older page',
    slots: 'Slot machine',
    insertCoins: 'Insert coins',
    spin: 'Spin',
    exit: 'Exit',
    stopReel: (reel: number) => `Stop the ${['left', 'middle', 'right'][reel]} reel`,
    scratchOff: 'Scratch-Off Cards',
    pickCard: (card: number) => `Pick the ${['blue', 'pink', 'orange', 'green'][card]} card`,
    scratchCard: 'Scratch the card with the pointer, or move to a cell and hold A',
    registeredItems: 'Registered items',
    townMap: 'Town Map',
    flyTo: (place: string | null) => `Fly to ${place ?? 'here'}`,
    television: 'Television',
    evolution: 'Evolution',
    egg: 'Egg',
    trade: 'Trade',
    acting: 'Acting Competition',
    contestResults: 'Contest results',
    contestPlace: (n: number) => `place ${n}`,
    dance: 'Dance Competition',
    mining: 'Mining: dig the wall',
    trap: 'Underground trap',
    signature: 'Signature: draw with the pointer',
    capsule: (n: number) => `Capsule ${n}`,
    pocket: (prev: boolean): string => (prev ? 'Previous pocket' : 'Next pocket'),
    scroll: (up: boolean): string => (up ? 'Scroll up' : 'Scroll down'),
    mailLine: (n: number): string => `Line ${n}, empty`,
    mailClose: 'Close the letter',
    emptyBlank: (n: number): string => `Blank ${n}`,
    sentence: (next: boolean): string => (next ? 'Next sentence' : 'Previous sentence'),
    ballButton: 'The button on the Poké Ball',
    boy: 'Boy',
    girl: 'Girl',
    space: 'space',
    noMarks: 'no marks',
    shiny: 'Shiny',
    pokerus: 'Pokérus',
    pokerusCured: 'Had the Pokérus',
    mysteryGift: 'Mystery Gift',
    factory: 'Battle Factory: rental Pokémon',
    hall: 'Battle Hall: choose a type',
    castle: 'Battle Castle',
    arcade: 'Battle Arcade',
    records: 'Battle Frontier records',
    summary: 'Summary',
    rank: (label: string, rank: number) => `${label} rank ${rank}`,
    ball: (n: number, picked: boolean) => `Poké Ball ${n}${picked ? ' (picked)' : ''}`,
    previousMon: 'Previous Pokémon',
    nextMon: 'Next Pokémon',
    battleCommands: 'Battle commands',
    battleStatus: 'Battle status',
    /** A healthbox in words: whose, its HP (a foe's as near as its bar shows it) and its condition. */
    foe: (name: string) => `Foe ${name}`,
    hpExact: (hp: number, max: number) => `${hp} of ${max} HP`,
    hpAbout: (percent: number) => `about ${percent} percent HP`,
    hpFull: 'full HP',
    /** A condition the game draws as a picture. */
    condition: { paralysis: 'Paralyzed', freeze: 'Frozen', sleep: 'Asleep', poison: 'Poisoned', toxic: 'Poisoned', burn: 'Burned', fainted: 'Fainted' },
    battleMove: (name: string, type: string, pp: number, max: number) => `${name}, ${type}, PP ${pp} of ${max}`,
    entryOf: (entry: string, n: number, count: number) => `${entry}, ${n} of ${count}`,
    save: 'Save the game',
    shop: 'Shop',
    flipCard: 'Flip the card',
    signCard: 'Sign the card',
    tenFewer: 'Ten fewer',
    oneFewer: 'One fewer',
    oneMore: 'One more',
    tenMore: 'Ten more',
    danceDirections: ['Up', 'Front', 'Left', 'Right'] as [string, string, string, string],
    backToList: 'Back to the list',
    previous: 'Previous',
    next: 'Next',
    previousOption: 'Previous option',
    playCry: 'Play the cry again',
    cryLoop: 'Loop the cry',
    cryMode: 'What the ball does',
    cryDial: 'Reverb or filter',
    cryReverb: 'More reverb',
    cryFilter: 'More filter',
    nextOption: 'Next option',
    bodyShape: (n: number) => `Body shape ${n}`,
    hallOfFame: 'Hall of Fame',
    credits: 'Credits',
    journal: 'Journal',
    diploma: 'Diploma',
    previousCard: 'Previous card',
    nextCard: 'Next card',
    poffinCooking: 'Poffin cooking: stir the pot',
    poffinFeeding: 'Feeding a Poffin',
    previousApp: 'Previous app',
    nextApp: 'Next app',
    previousBox: 'Previous box',
    nextBox: 'Next box',
    nextComparePage: 'Next compare page',
    previousRow: 'Previous row',
    nextRow: 'Next row',
    hammer: 'Hammer',
    pickaxe: 'Pickaxe',
    castleMon: (n: number, level: number) => `Pokémon ${n}, level ${level}`,
  },
};

export type Strings = typeof EN;
