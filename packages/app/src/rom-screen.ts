/**
 * The ROM page: the first thing a visitor sees, on the OpenSinnoh UI design system (@opensinnoh/ui). It shows before
 * any ROM exists, so it uses no ROM art. One window with a place for each game, which stay where they are from the first
 * look to Start playing:
 * - Pokémon Platinum, the game: the drop target with the window's one primary, then its import's progress in its place;
 * - Johto, optional and quieter: what adding Pokémon HeartGold gives, then its import, then that it is on.
 * Under them, while the game imports, the first-run setup (first-run.ts), and Start playing at the foot, enabled once
 * what was added is imported. It never starts on its own. Files may come in either order, and a file given to the wrong
 * place goes to the right one (main.ts `takeFile`).
 * A re-import (the engine was updated, or the stored data is incomplete) shows a calm info banner above the window, and a
 * player with a save (`returning`) gets the page without its pitch. While a game is stored, Back to the game leaves it. With
 * more than one game imported (the HeartGold preview) the window asks which to play instead.
 * main.ts runs the imports; this module builds the DOM (into `#rom`) and updates it. Ids are the page's test hooks.
 */
import { banner, button, filePicker, h, icon, progress, snapPixels, titleTab, wordmark as brandWordmark } from '@opensinnoh/ui';
import { openFileDialog } from './file-dialog.ts';
import { canInstall, dismissIosHint, iosHintDue, MIN_FREE_BYTES, onInstallChange, promptInstall } from './platform.ts';
import type { KeptGame } from './kept-rom.ts';
import type { Refusal } from './rom-check.ts';
import { S } from './strings/index.ts';
import { readReports, reportsAnswered } from './telemetry/settings.ts';
import './rom-screen.css';

const $ = (id: string) => document.getElementById(id)!;

/** The window's two places for a ROM. */
export type RomPlace = 'game' | 'johto';

export interface RomScreenDeps {
  /** A file from one of the pickers. */
  onFile(file: File, place: RomPlace): void;
  /** Start playing. */
  onStart(): void;
  /** Turn on Johto (HeartGold is added, Johto is off). */
  onJohto(): void;
  /** Back to the stored game. */
  onBack(): void;
  /** Play the demo; null in a build without it. */
  onDemo: (() => void) | null;
}

let deps: RomScreenDeps;

/** Builds the screen into `#rom`. `returning`: the player has a save here. */
export function buildRomScreen(d: RomScreenDeps, returning: boolean): void {
  const root = $('rom');
  deps = d;
  root.classList.toggle('returning', returning);

  // The brand, as on the landing page's hero.
  const kick = h('p', 'rom-kick', h('span', 'os-bdg', S.rom.beta), S.rom.kicker);
  const mark = h('h1', 'rom-wordmark', brandWordmark(5, { label: 'OpenSinnoh', animate: true }));
  mark.id = 'rom-wordmark';
  const brand = h('header', 'rom-brand', kick, mark, h('p', 'rom-pitch', S.rom.pitch), h('p', 'rom-runs', S.rom.runs));

  // The game: its picker.
  const need = h('p', 'rom-need', ...S.rom.need((t) => h('code', '', t)));
  need.id = 'rom-need';
  const drop = filePicker(S.rom.choose, { action: S.rom.chooseFile, hint: S.rom.dropHint, accept: '.nds,application/octet-stream', id: 'rom-input', describedBy: 'rom-need', icon: 'file', onFile: (f) => deps.onFile(f, 'game') });
  drop.id = 'drop';
  const error = h('div', 'rom-error');
  error.id = 'picker-error';
  error.hidden = true;
  const note = h('div', 'rom-note');
  note.id = 'picker-note';
  note.hidden = true;
  // Before the choice: the app on the Home Screen has storage of its own. Not for a player whose save is in this browser.
  const hint = h('div', '');
  hint.id = 'ios-hint';
  hint.hidden = returning || !iosHintDue();
  hint.append(
    banner(S.page.iosHint, S.page.iosHintText, {
      tone: 'info',
      onDismiss() {
        hint.hidden = true;
        dismissIosHint();
      },
    }),
  );
  const padNote = h('p', 'rom-need', S.rom.padNote);
  padNote.id = 'picker-pad-note';
  padNote.hidden = true;
  const picker = h('section', 'rom-step', h('div', 'rom-body', error, note, hint, drop, h('div', 'rom-needs', need, h('p', 'rom-private', icon('shield'), S.rom.private)), padNote));
  picker.id = 'picker';
  picker.setAttribute('aria-label', S.rom.pickerLabel);
  picker.hidden = true;
  const back = button(S.rom.backToGame, { icon: 'back', onClick: () => deps.onBack() });
  back.id = 'back-to-game';
  const backRow = h('div', 'rom-demo', h('p', 'rom-need', S.rom.backToGameWhy), back);
  backRow.id = 'back-row';
  backRow.hidden = true;
  picker.append(backRow, h('div', 'johto-place'));
  // No ROM at hand: the demo.
  const { onDemo } = deps;
  if (onDemo) {
    const playDemo = button(S.rom.playDemo, { onClick: onDemo });
    playDemo.append(icon('right'));
    playDemo.id = 'play-demo';
    const demoRow = h('div', 'rom-demo', h('p', 'rom-need', S.rom.demoWhy), playDemo);
    demoRow.id = 'demo-row';
    picker.append(demoRow);
  }

  // The session: the game's import in its place, Johto's, the setup, Start playing.
  const stage = h('p', 'rom-stage', S.rom.steps.check);
  stage.id = 'import-stage';
  stage.setAttribute('role', 'status');
  const bar = progress(S.rom.platinum, 0);
  bar.id = 'import-progress';
  const keep = h('p', 'rom-keep', S.rom.keepOpen);
  keep.id = 'rom-keep';
  const notKept = h('p', 'rom-stage', S.rom.notKept);
  notKept.id = 'rom-not-kept';
  notKept.setAttribute('role', 'status');
  notKept.hidden = true;
  const baseJob = h('div', 'rom-job', icon('file', 32), h('div', 'rom-jobline', bar, stage, notKept, keep));
  baseJob.id = 'base-job';
  const wizard = h('div', 'rom-wizard');
  wizard.id = 'wizard-slot';
  const startWhy = h('p', 'rom-why');
  startWhy.id = 'start-why';
  startWhy.setAttribute('aria-live', 'polite');
  const start = h('div', 'rom-start', startButton(S.rom.stillImporting), startWhy);
  start.id = 'start-row';
  const importing = h('section', 'rom-step', baseJob, h('div', 'johto-place'), wizard, start);
  importing.id = 'importing';
  importing.setAttribute('aria-label', S.rom.settingUp);
  importing.hidden = true;

  // The game choice: one button per imported game (filled by showGameChoice).
  const games = h('div', 'rom-games');
  games.id = 'game-choice-list';
  const choose = h('section', 'rom-step', h('div', 'rom-body', h('p', 'rom-need', S.rom.chooseGameWhy), games));
  choose.id = 'game-choice';
  choose.setAttribute('aria-label', S.rom.chooseGame);
  choose.hidden = true;

  const notice = h('div', 'rom-notice');
  notice.id = 'rom-notice';
  notice.hidden = true;
  // Where the browser offers it (Chromium, Android): the installed app shares the imported game with the browser, so it
  // can wait until after the ROMs. It stands with the page's small print, out of the window's way.
  const installNote = h('p', 'rom-status');
  installNote.setAttribute('role', 'status');
  const install = button(S.rom.install, {
    icon: 'import',
    onClick: () => void promptInstall().then((line) => (installNote.textContent = line), (e: Error) => (installNote.textContent = e.message)),
  });
  const installRow = h('div', 'rom-install', h('p', '', S.rom.installWhy), install, installNote);
  installRow.id = 'install-row';
  installRow.hidden = !canInstall();
  onInstallChange(() => (installRow.hidden = !canInstall()));
  root.append(
    h(
      'div',
      'rom-panel',
      brand,
      h('div', 'rom-main', notice, h('div', 'os-win rom-win', tab('picker'), picker, importing, choose)),
      h('footer', 'rom-foot', installRow, h('p', '', S.rom.legal), h('p', '', readReports() ? S.rom.reportsOn : reportsAnswered() ? S.rom.reportsNo : S.rom.reportsOff), h('p', '', S.rom.space(MIN_FREE_BYTES / 1048576))),
    ),
  );
  picker.querySelector('.johto-place')!.append(buildJohto());
}

function startButton(why: string | null): HTMLButtonElement {
  const b = button(S.rom.startPlaying, { variant: 'primary', big: true, disabled: why, onClick: () => deps.onStart() });
  b.append(icon('right'));
  b.id = 'start-playing';
  return b;
}

type Step = 'picker' | 'importing' | 'ready' | 'choose';

/** The game (or HeartGold beside it) converts again from the kept ROM: for a new version, or because a part of it is missing. */
let converting: 'updating' | 'repairing' | null = null;

/**
 * What the session's import is: the game converts again from the kept ROM, or a file is imported (null). `alone`: the
 * player has nothing to do here, so Start playing stays away, and Johto's place unless HeartGold converts too (`johto`),
 * and the page goes on by itself (main.ts). `keep`: how long it takes.
 */
export function setConverting(what: 'updating' | 'repairing' | null, alone: boolean, { johto = !alone, keep = S.rom.keepOpen } = {}): void {
  converting = what;
  $('rom-keep').textContent = what ? `${S.rom.saveSafe} ${keep}` : keep;
  $('importing').setAttribute('aria-label', what ? S.rom[what] : S.rom.settingUp);
  $('johto').hidden = !johto;
  $('start-row').hidden = alone;
}

/** The game is imported, but its ROM is not kept: said beside it. HeartGold's: in Johto's place. */
export function showNotKept(game: KeptGame): void {
  $(game === 'platinum' ? 'rom-not-kept' : 'johto-not-kept').hidden = false;
}

/** The window's title tab: what the window is about now. */
function tab(step: Step): HTMLElement {
  const t = titleTab({ picker: S.rom.yourGame, importing: converting ? S.rom[converting] : S.rom.settingUp, ready: S.rom.readyToPlay, choose: S.rom.chooseGame }[step], { icon: step === 'picker' || step === 'choose' ? 'file' : step === 'ready' ? 'check' : 'disk', tone: 'system' });
  t.id = 'rom-tab';
  return t;
}

/** Shows the picker or the session (the imports and the setup). Johto's place moves along: it is the same one in both. */
export function showRomStep(step: 'picker' | 'importing' | 'choose'): void {
  $('rom').hidden = false;
  // Another step starts at its top: where the page was scrolled to for the last one is not its place.
  if ($('rom').dataset.step !== step) $('rom').scrollTop = 0;
  $('rom').dataset.step = step;
  $('picker').hidden = step !== 'picker';
  $('importing').hidden = step !== 'importing';
  $('game-choice').hidden = step !== 'choose';
  $('rom-tab').replaceWith(tab(step));
  if (step !== 'choose') $(step).querySelector('.johto-place')!.append($('johto'));
  void document.fonts.ready.then(() => snapPixels($('rom')));
}

/** The game choice: one button per imported game, `onChoose` with the one picked (main.ts remembers it). */
export function showGameChoice(games: readonly { id: string; name: string }[], onChoose: (id: string) => void): void {
  $('game-choice-list').replaceChildren(
    ...games.map((g, i) => {
      const b = button(g.name, { variant: i === 0 ? 'primary' : undefined, big: true, onClick: () => onChoose(g.id) });
      b.append(icon('right'));
      b.dataset.game = g.id;
      return b;
    }),
  );
  showRomStep('choose');
  ($('game-choice-list').firstElementChild as HTMLElement | null)?.focus();
}

/** The calm notice above the window: why the ROM page is back (a re-import), and that the save is safe. */
export function showRomNotice(title: string, text: string, action?: HTMLElement): void {
  const slot = $('rom-notice');
  slot.replaceChildren(banner(title, text, { tone: 'info', ...(action ? { action } : {}) }));
  slot.hidden = false;
  // The same ROM as before, so the question says so.
  $('drop').querySelector('.fl')!.textContent = S.rom.chooseAgain;
}

/** The notice's way on was taken: it is not said again beside what came of it. */
export function clearRomNotice(): void {
  $('rom-notice').replaceChildren();
  $('rom-notice').hidden = true;
}

/** What went wrong with an import. Without a `heading` it is the file. `calm`: nothing did, it only waits. */
export interface RomError extends Pick<Refusal, 'message' | 'details'> {
  heading?: string;
  calm?: boolean;
}

/** What only a bug report needs (the file's SHA-1), folded away. */
const folded = (details: string | undefined): Node[] => (details ? [h('details', 'rom-details', h('summary', '', S.rom.details), h('code', '', details))] : []);

/** An error on top of the game's picker, whose button is the way on; `action`: another way on, in the notice. */
export function showRomError(e: RomError, action?: HTMLElement): void {
  const box = $('picker-error');
  box.replaceChildren(banner(e.heading ?? S.rom.fileUnusable, [e.message, ...folded(e.details)], action ? { action } : {}));
  box.hidden = false;
  $('picker-note').hidden = true;
  $('rom-input').focus();
}

/** Shows Back to the game while a game is stored that the page can leave for. */
export function setBackToGame(on: boolean): void {
  $('back-row').hidden = !on;
}

export function clearRomError(): void {
  $('picker-error').hidden = true;
  $('picker-note').hidden = true;
}

/** A calm line over the game's picker (a HeartGold ROM given to it went to Johto). */
export function showRomNote(text: string): void {
  const note = $('picker-note');
  note.replaceChildren(banner(text, '', { tone: 'info' }));
  note.hidden = false;
}

/** The file dialog of one of the page's inputs, by a press that is not a click on its box (the pad's), or why the browser refused it. */
export function openRomDialog(input: HTMLInputElement): void {
  if (openFileDialog(input) || document.getElementById('rom-refused')) return;
  // Not a dead end: focus stays on the control, so a key press takes it from there, and the page takes a drop.
  const b = banner(S.rom.padRefused, S.rom.padRefusedText, { tone: 'info' });
  b.id = 'rom-refused';
  const slot = $('rom-notice');
  slot.append(b);
  slot.hidden = false;
}

/** The pad was used: on the picker, its confirm button is named, and what it cannot do is said before it is tried. */
export function showPadNote(confirm: string): void {
  const note = $('picker-pad-note');
  note.textContent = `${S.rom.confirmWith(confirm)} ${note.textContent}`;
  note.hidden = false;
}

/** The setup's DOM goes in the session, under the games. */
export function mountWizard(el: HTMLElement): void {
  $('wizard-slot').replaceChildren(el);
}

/** The game's import: its step in words, and how far the whole of it is (0 to 1). */
export function setImportProgress(stage: string, value: number): void {
  $('base-job').classList.remove('done');
  $('base-job').style.minHeight = '';
  $('import-stage').textContent = stage;
  const bar = progress(S.rom.platinum, value * 100);
  bar.id = 'import-progress';
  $('import-progress').replaceWith(bar);
}

/** The game is imported (now, or before this session). */
export function setImportDone(game: 'platinum' | 'heartgold'): void {
  const bar = progress(S.rom[game], 100);
  bar.id = 'import-progress';
  const job = $('base-job');
  // What is left of it is shorter: it keeps its height, or the setup's question would move under the finger as the import ends.
  if (!job.classList.contains('done') && job.offsetHeight) job.style.minHeight = `${job.offsetHeight}px`;
  $('import-progress').replaceWith(bar);
  job.classList.add('done');
  $('import-stage').replaceChildren(icon('check'), S.rom.imported);
}

/**
 * Johto's place:
 * - `offer`: what adding HeartGold gives, and its picker; `again` after an update that needs the ROM once more; `error`
 *   why the last file could not be used (the game itself is unaffected), `note` a calm line (the file went elsewhere);
 *   `copy` when it was the kept ROM: the button that tries it again, or null when it is gone;
 * - `job`: HeartGold waits for the other import, or imports (`value` 0 to 1); `keep`: the page is there for it alone;
 * - `added`: HeartGold is stored, and whether Johto is on (off: the offer to turn it on).
 */
export type JohtoState = { is: 'offer'; again?: boolean; error?: RomError; note?: string; copy?: HTMLElement | null } | { is: 'job'; stage: string; value: number; keep?: boolean } | { is: 'added'; on: boolean };

/** Johto's place, once: the parts every state shows some of (`setJohto`). The file input stays, so a pick lands whatever is drawn. */
function buildJohto(): HTMLElement {
  const optional = h('p', 'johto-tag', S.johto.optional);
  const title = h('h3', 'johto-title', S.johto.title);
  title.id = 'johto-title';
  const text = h('p', 'johto-text', h('span', 'long', ...S.johto.offer((t) => h('strong', '', t))), h('span', 'short', S.johto.short));
  text.id = 'johto-text';
  const facts = h('p', 'johto-facts', S.johto.facts);
  const add = filePicker(S.johto.add, { variant: 'quiet', icon: 'plus', accept: '.nds,application/octet-stream', id: 'addon-input', describedBy: 'johto-text', onFile: (f) => deps.onFile(f, 'johto') });
  add.id = 'johto-add';
  const error = h('div', 'rom-error');
  error.id = 'addon-error';
  const note = h('p', 'johto-note');
  note.id = 'johto-note';
  note.setAttribute('role', 'status');
  const offer = h('div', 'johto-offer', h('div', 'johto-head', title, optional), text, facts, error, note, add);
  offer.id = 'johto-offer';

  const stage = h('p', 'rom-stage');
  stage.id = 'addon-stage';
  stage.setAttribute('role', 'status');
  const bar = progress(S.rom.johtoGame, 0);
  bar.id = 'addon-progress';
  const keep = h('p', 'rom-keep', `${S.rom.saveSafe} ${S.rom.keepOpen}`);
  keep.id = 'addon-keep';
  const job = h('div', 'rom-jobline', bar, stage, keep);
  job.id = 'addon-job';

  const added = h('div', 'johto-added');
  added.id = 'johto-added';
  added.setAttribute('role', 'status');

  const notKept = h('p', 'rom-stage', S.heartGoldCopy.notKept);
  notKept.id = 'johto-not-kept';
  notKept.setAttribute('role', 'status');
  notKept.hidden = true;

  const slot = h('section', 'rom-johto', icon('ship', 32), h('div', 'johto-body', offer, job, added, notKept));
  slot.id = 'johto';
  slot.setAttribute('aria-labelledby', title.id);
  drawJohto(slot, { is: 'offer' });
  return slot;
}

function drawJohto(slot: HTMLElement, s: JohtoState): void {
  const part = (id: string) => slot.querySelector<HTMLElement>(`#${id}`)!;
  slot.dataset.state = s.is;
  for (const [id, is] of [['johto-offer', 'offer'], ['addon-job', 'job'], ['johto-added', 'added']] as const) part(id).hidden = s.is !== is;
  if (s.is === 'offer') {
    if (s.copy) part('johto-text').textContent = S.heartGoldCopy.still;
    else if (s.again) part('johto-text').textContent = S.johto.again;
    const error = part('addon-error');
    error.hidden = !s.error;
    error.replaceChildren(...(s.error ? [banner(s.error.heading ?? S.rom.addonUnusable, [s.error.message, s.copy === undefined ? S.rom.addLater : S.heartGoldCopy.later, ...folded(s.error.details)], { ...(s.copy ? { action: s.copy } : {}), ...(s.error.calm ? { tone: 'info' } : {}) })] : []));
    part('johto-note').textContent = s.note ?? '';
  } else if (s.is === 'job') {
    const bar = progress(S.rom.johtoGame, s.value * 100);
    bar.id = 'addon-progress';
    part('addon-progress').replaceWith(bar);
    part('addon-stage').textContent = s.stage;
    part('addon-keep').hidden = !s.keep;
  } else {
    const turnOn = s.on ? null : button(S.johto.turnOn, { onClick: () => deps.onJohto() });
    if (turnOn) turnOn.id = 'johto-turn-on';
    part('johto-added').replaceChildren(h('p', 'johto-title', S.johto.added, icon('check')), h('p', 'johto-text', s.on ? S.johto.on : S.johto.off), ...(turnOn ? [turnOn] : []));
  }
}

/** Shows Johto's place as `s`. The keyboard, when it was on what goes away, is the caller's to place (`focusLost`). */
export function setJohto(s: JohtoState): void {
  drawJohto($('johto'), s);
  snapPixels($('johto'));
}

/** Whether Johto's place takes a file now. */
export const johtoOpen = (): boolean => !$('johto').hidden && !$('johto-offer').hidden;

/** Whether no control has the keyboard (the one that had it went away). */
export const focusLost = (): boolean => {
  const at = document.activeElement as HTMLElement | null;
  return !at || at === document.body || !!at.closest('[hidden]');
};

/**
 * Start playing: `why` it is not ready yet (it stays focusable and says so), or null once it is. `focus` moves the
 * keyboard to it (when nothing else is left to answer).
 */
export function setStart(why: string | null, focus: boolean): void {
  const old = $('start-playing');
  const had = document.activeElement === old;
  const b = startButton(why);
  old.replaceWith(b);
  $('start-why').textContent = why ?? S.rom.gameReady;
  if (!$('importing').hidden) $('rom-tab').replaceWith(tab(why ? 'importing' : 'ready'));
  if (had || focus) b.focus({ preventScroll: !focus });
  snapPixels($('start-row'));
}
