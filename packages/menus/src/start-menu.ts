/**
 * The field start menu (decomp start_menu.c) and the screens it opens with the data the state has:
 * party, bag, trainer card, save, options and the Pokédex. Entries follow the DS order and
 * conditions: POKéDEX once obtained, POKéMON once the party is not empty, BAG, the player's name
 * (trainer card), SAVE, OPTIONS, EXIT. The cursor is remembered between openings, as on the DS.
 * EXIT is OpenSinnoh's way back to the title screen (the DS's only closes the menu, as B does here): it asks first,
 * then offers the DS's save question, and either answer goes to the title.
 */
import type { Button } from '@opensinnoh/core';
import { baseBadgeCount, newGameRecord, SAVING_TICKS, type DeviceOptions, type OptionsView, type SaveView, type SaveWrite, type StartMenuView } from '@opensinnoh/contracts';
import { bagScreen } from './bag.ts';
import { trainerCardScreen } from './card-dex.ts';
import { cheat } from './cheats.ts';
import { menuDialog, menuSe, playTime, type MenuContext } from './context.ts';
import { currentObjective } from './objective.ts';
import { partyScreen } from './party.ts';
import { pokedexScreen } from './pokedex.ts';
import { moveCursor, tapIndex, type Screen, type Step } from './stack.ts';
import type { MenuKey } from './strings.ts';

type Input = { button: Button } | { tap: string };
type EntryId = StartMenuView['entries'][number]['id'];

const ENTRIES: { id: EntryId; label: MenuKey }[] = [
  { id: 'retire', label: 'startRetire' },
  { id: 'pokedex', label: 'startPokedex' },
  { id: 'pokemon', label: 'startPokemon' },
  { id: 'bag', label: 'startBag' },
  // The Pokégear's label is the base's (`NewGame.startMenu.pokegear.label`), not a Platinum message.
  { id: 'pokegear', label: 'startBag' },
  { id: 'trainer', label: 'startTrainer' },
  { id: 'save', label: 'startSave' },
  { id: 'options', label: 'startOptions' },
  { id: 'exit', label: 'startExit' },
];

const CLOSE = { close: { app: 'start-menu' as const } };
const QUIT = { close: { app: 'start-menu' as const, quit: true as const } };

/** SystemFlag_CheckSafariGameActive (FLAG_SAFARI_GAME_ACTIVE; never in packs without a Great Marsh). */
function safariGame(ctx: MenuContext): boolean {
  const flag = newGameRecord(ctx.registries).greatMarsh?.flag;
  return !!flag && (ctx.state.flags[flag] ?? ctx.registries.flags.get(flag)?.initial ?? false);
}

const flagSet = (ctx: MenuContext, flag: import('@opensinnoh/core').Id) => ctx.state.flags[flag] ?? ctx.registries.flags.get(flag)?.initial ?? false;

/**
 * HeartGold's unlocks (start_menu.c FieldSystem_ShouldDrawStartMenuIcon: CheckGotMenuIconI, CheckGotPokegear): an entry
 * with a flag shows once it is set; without `NewGame.startMenu` (Platinum) these always show and the Pokégear never.
 */
function unlocked(ctx: MenuContext, id: EntryId): boolean {
  const gates = newGameRecord(ctx.registries).startMenu;
  switch (id) {
    case 'bag':
      return !gates || flagSet(ctx, gates.bag);
    case 'pokegear':
      return !!gates && flagSet(ctx, gates.pokegear.flag);
    case 'trainer':
      return !gates || flagSet(ctx, gates.trainerCard);
    case 'save':
      return !gates || flagSet(ctx, gates.save);
    case 'options':
      return !gates || flagSet(ctx, gates.options);
    default:
      return true;
  }
}

export function startMenu(ctx: MenuContext): Screen {
  // StartMenu_GetSafariHiddenOptions: in a Safari Game SAVE (and CHAT) are hidden; otherwise RETIRE is.
  const entries = () => {
    const safari = safariGame(ctx);
    return ENTRIES.filter((e) => unlocked(ctx, e.id) && (e.id !== 'pokedex' || ctx.state.pokedex.obtained) && (e.id !== 'pokemon' || ctx.state.party.length > 0) && (e.id !== 'retire' || safari) && (e.id !== 'save' || !safari));
  };
  const label = (e: (typeof ENTRIES)[number]) =>
    e.id === 'pokegear' ? ctx.text.text(newGameRecord(ctx.registries).startMenu!.pokegear.label) : e.id === 'trainer' ? ctx.text.t(e.label, ctx.state.names.player) : ctx.text.t(e.label);
  let cursor = Math.max(0, entries().findIndex((e) => e.id === ctx.memory.startEntry));
  /** The entry whose screen is open over the menu. */
  let open: string | null = null;
  const select = (i: number): Step => {
    const entry = entries()[i];
    if (!entry) return;
    menuSe(ctx, 1500);
    cursor = i;
    ctx.memory.startEntry = entry.id;
    open = entry.id;
    switch (entry.id) {
      case 'retire':
        return { close: { app: 'start-menu', retire: true } };
      case 'pokedex':
        return { push: pokedexScreen(ctx) };
      case 'pokemon':
        return { push: partyScreen(ctx, { kind: 'field' }) };
      case 'bag':
        return { push: bagScreen(ctx, { kind: 'field' }) };
      case 'pokegear':
        return { push: pokegearScreen(ctx, label(entry)) };
      case 'trainer':
        return { push: trainerCardScreen(ctx) };
      case 'save':
        return { push: saveScreen(ctx) };
      case 'options':
        return { push: optionsScreen(ctx, (tap) => cheat(ctx, tap)) };
      case 'exit':
        return { push: quitScreen(ctx) };
    }
  };
  return {
    view: () => ({
      app: 'start-menu',
      title: ctx.text.t('startTrainer', ctx.state.names.player),
      entries: entries().map((e) => ({ id: e.id, label: label(e) })),
      cursor,
      // StartMenu_PrintBallCount: the count, 2 digits without padding.
      ...(safariGame(ctx) ? { ballStock: { label: ctx.text.t('startSafariBalls'), stock: ctx.text.t('startBallStock', String(ctx.state.safari?.balls ?? 0)) } } : {}),
      // OpenSinnoh, not Platinum: the current objective beside the menu (option `objective`).
      ...objective(ctx),
    }),
    input(i: Input): Step {
      if ('tap' in i) {
        if (i.tap === 'back') { menuSe(ctx, 1500, 'start-cancel'); return CLOSE; }
        const n = tapIndex(i.tap, 'entry');
        return n === null ? undefined : select(n);
      }
      const b = i.button;
      if (b === 'up' || b === 'down') {
        const list = entries();
        const next = moveCursor(cursor, list.length, 1, b);
        if (next !== cursor) menuSe(ctx, 1504);
        cursor = next;
        ctx.memory.startEntry = list[cursor]!.id;
      } else if (b === 'a') return select(cursor);
      else if (b === 'b' || b === 'x' || b === 'start') { menuSe(ctx, 1500, 'start-cancel'); return CLOSE; }
      return;
    },
    /**
     * Back from an entry's screen. The Pokédex, party, bag, trainer card and options replaced the field map on the DS,
     * so it starts again (StartMenu_Exit* → FieldSystem_StartFieldMap); SAVE runs over the field.
     */
    resume(): Step {
      if (open !== null && FIELD_MAP_APPS.has(open)) ctx.host.fieldReturn?.();
      open = null;
      return undefined;
    },
  };
}

/**
 * POKéGEAR until the device is built (HeartGold H5): a screen with its name that A, B or a tap closes. Opening it logs
 * once (`menus:pokegear`), so the gap is counted.
 */
function pokegearScreen(ctx: MenuContext, title: string): Screen {
  ctx.log.stub('menus:pokegear', 'the Pokégear is not built yet (HeartGold H5): its screen is a placeholder');
  return {
    view: () => ({ app: 'pokegear', title }),
    input(i: Input): Step {
      if ('tap' in i ? i.tap === 'back' : i.button === 'a' || i.button === 'b') {
        menuSe(ctx, 1500, 'start-cancel');
        return 'pop';
      }
      return;
    },
  };
}

/** The start menu's entries whose screen is a DS child process (FieldSystem_StartChildProcess). */
const FIELD_MAP_APPS = new Set(['pokedex', 'pokemon', 'bag', 'pokegear', 'trainer', 'options']);

function objective(ctx: MenuContext): Pick<StartMenuView, 'objective'> {
  if (ctx.host.options().objective !== 0) return {};
  const o = currentObjective(ctx.state, ctx.registries);
  return o ? { objective: { title: ctx.text.text(o.title), text: ctx.text.text(o.text, ctx.state.names.rival) } } : {};
}

/**
 * EXIT: the save-info window asks whether to go back to the title screen; YES goes on to the save question
 * (`saveScreen` quitting), NO and B go back to the menu.
 */
function quitScreen(ctx: MenuContext): Screen {
  const save = saveScreen(ctx, true);
  const dialog = menuDialog(ctx);
  // A Safari Game cannot be saved (the menu hides SAVE): no question, the save stays as it was.
  dialog.confirm(ctx.text.print('startQuitAsk'), (yes) => (!yes ? 'pop' : safariGame(ctx) ? QUIT : { push: save }));
  return {
    view: () => ({ ...(save.view() as SaveView), message: dialog.message()!, cursor: dialog.yesNo()?.cursor ?? 0 }),
    dialog,
    input: (i: Input): Step => dialog.input(i),
    // A save that failed came back here: the menu again, the game not left.
    resume: () => 'pop',
  };
}

/**
 * SAVE: the save-info window and the DS question, YES/NO, "saving" while the player writes in the notebook and the waiting
 * dial turns (`SAVING_TICKS`, and on until the save is written), then "saved" (closes the menu on A/B). One that is not
 * written says why and asks whether to try again or to go back to the game. `quit` (EXIT): both answers go to the title,
 * YES after the save.
 */
export function saveScreen(ctx: MenuContext, quit = false): Screen {
  let phase: SaveView['phase'] = 'ask';
  const dialog = menuDialog(ctx);
  let failed = '';
  /** The ticks left of the save, once "saving" is printed. */
  let saving: number | null = null;
  let write: SaveWrite | void;
  /** The write that failed, and the cursor on its two answers. */
  let failure: SaveWrite['failure'];
  let retry: 0 | 1 = 0;
  const start = (): Step => {
    try {
      write = ctx.host.save();
    } catch (e) {
      phase = 'error';
      failed = (e as Error).message;
      return;
    }
    ctx.host.savePose?.(true);
    saving = SAVING_TICKS;
    return;
  };
  const saved = (): void => {
    saving = null;
    ctx.host.savePose?.(false);
    phase = 'done';
    dialog.tell(ctx.text.print('saveDone', ctx.state.names.player));
    menuSe(ctx, 1563);
  };
  const notWritten = (why: NonNullable<SaveWrite['failure']>): void => {
    saving = null;
    ctx.host.savePose?.(false);
    phase = 'error';
    failed = why.error;
    failure = why;
    retry = 0;
  };
  const save = (): void => {
    phase = 'saving';
    failure = undefined;
    dialog.tell(ctx.text.print('saveSaving'), start);
  };
  const answer = (yes: boolean): Step => {
    if (!yes) return quit ? QUIT : 'pop';
    save();
    return;
  };
  const answerFailure = (i: Input): Step => {
    if ('button' in i && (i.button === 'up' || i.button === 'down' || i.button === 'left' || i.button === 'right')) {
      retry = retry === 0 ? 1 : 0;
      menuSe(ctx, 1500);
      return;
    }
    const again = 'tap' in i ? i.tap === 'yes' : i.button === 'a' && retry === 0;
    const back = 'tap' in i ? i.tap === 'no' || i.tap === 'back' : i.button === 'b' || i.button === 'a';
    if (!again && !back) return;
    menuSe(ctx, 1500);
    if (!again) return CLOSE;
    save();
    return;
  };
  dialog.confirm(ctx.text.print('saveAsk'), answer);
  const finish = (): Step => {
    if (phase !== 'done') return 'pop';
    return quit ? QUIT : CLOSE;
  };
  return {
    view(): SaveView {
      const s = ctx.state;
      // The save window's slots (decomp SaveInfoWindow): a Japanese label has its value in it, the others stand before theirs.
      const badges = String(baseBadgeCount(s.badges, ctx.registries));
      const seen = String(s.pokedex.seen.length);
      // The game leaves a digit's room before a number of one or two digits.
      const padded = (n: string) => (n.length < 3 ? `\u3000${n}` : n);
      const slots = ['', s.names.player, badges, padded(seen), padded(String(s.playTime.hours)), String(s.playTime.minutes).padStart(2, '0')];
      const row = (key: MenuKey, value: string) => ({ label: ctx.text.t(key, ...slots), value: ctx.text.hasSlots(key) ? '' : value });
      const info = [row('savePlayer', s.names.player), row('saveBadges', badges), ...(s.pokedex.obtained ? [row('savePokedex', seen)] : []), row('saveTime', playTime(ctx))];
      return { app: 'save', info, phase, message: phase === 'error' ? { text: failed, waiting: false } : { ...dialog.message()!, ...(saving === null ? {} : { dial: true as const }) }, ...(failure ? { retry: true as const, yes: failure.again, no: failure.back, cursor: retry } : { yes: ctx.text.t('yes'), no: ctx.text.t('no'), cursor: dialog.yesNo()?.cursor ?? 0 }) };
    },
    dialog,
    tick() {
      if (saving === null || --saving > 0 || write?.state === 'writing') return;
      if (write?.state === 'failed') notWritten(write.failure!);
      else saved();
    },
    input(i: Input): Step {
      if (dialog.active) return dialog.input(i);
      if (phase === 'saving') return;
      if (failure) return answerFailure(i);
      return ('tap' in i ? i.tap === 'ok' || i.tap === 'next' || i.tap === 'back' : i.button === 'a' || i.button === 'b') ? finish() : undefined;
    },
  };
}

/** OPTIONS (decomp options_menu.c): up/down pick a row, left/right change it; stored by the host. */
/** `cheats`: the Cheats page's taps, in a game (cheats.ts). */
export function optionsScreen(ctx: Pick<MenuContext, 'registries' | 'text' | 'host' | 'log'>, cheats?: (tap: string) => Step): Screen {
  let cursor = 0;
  const t = (k: MenuKey) => ctx.text.t(k);
  const rows: { key: keyof DeviceOptions; label: MenuKey; desc: MenuKey; values: () => string[] }[] = [
    { key: 'textSpeed', label: 'optTextSpeed', desc: 'optTextSpeedDesc', values: () => [t('optSlow'), t('optMid'), t('optFast')] },
    { key: 'sound', label: 'optSound', desc: 'optSoundDesc', values: () => [t('optStereo'), t('optMono')] },
    { key: 'battleScene', label: 'optBattleScene', desc: 'optBattleSceneDesc', values: () => [t('optOn'), t('optOff')] },
    { key: 'battleStyle', label: 'optBattleStyle', desc: 'optBattleStyleDesc', values: () => [t('optShift'), t('optSet')] },
    { key: 'buttonMode', label: 'optButtonMode', desc: 'optButtonModeDesc', values: () => [t('optButtonNormal'), t('optButtonStartX'), t('optButtonLA')] },
    { key: 'frame', label: 'optFrame', desc: 'optFrameDesc', values: () => Array.from({ length: 20 }, (_, i) => ctx.text.frameType(i)) },
    // A modern option after the DS's (docs/decisions.md: trade-only evolutions in single player).
    { key: 'tradeEvolution', label: 'optTradeEvolution', desc: 'optTradeEvolutionDesc', values: () => ctx.text.onOff },
    // docs/decisions.md: the lead party Pokémon follows the player.
    { key: 'followers', label: 'optFollowers', desc: 'optFollowersDesc', values: () => ctx.text.onOff },
    { key: 'followerStyle', label: 'optFollowerStyle', desc: 'optFollowerStyleDesc', values: () => [t('optFollowerStill'), t('optFollowerWalk')] },
    // OpenSinnoh, not Platinum: the naming keyboard goes to lowercase after the first character.
    { key: 'autoLowercase', label: 'optAutoLowercase', desc: 'optAutoLowercaseDesc', values: () => ctx.text.onOff },
    // The quality-of-life options (OpenSinnoh, not Platinum; docs/decisions.md).
    { key: 'autoRun', label: 'optAutoRun', desc: 'optAutoRunDesc', values: () => ctx.text.onOff },
    { key: 'repelPrompt', label: 'optRepelPrompt', desc: 'optRepelPromptDesc', values: () => ctx.text.onOff },
    { key: 'itemWheel', label: 'optItemWheel', desc: 'optItemWheelDesc', values: () => ctx.text.onOff },
    { key: 'followerTalk', label: 'optFollowerTalk', desc: 'optFollowerTalkDesc', values: () => ctx.text.onOff },
    { key: 'statView', label: 'optStatView', desc: 'optStatViewDesc', values: () => ctx.text.onOff },
    { key: 'summaryRename', label: 'optRename', desc: 'optRenameDesc', values: () => ctx.text.onOff },
    { key: 'dexNameSearch', label: 'optDexNameSearch', desc: 'optDexNameSearchDesc', values: () => ctx.text.onOff },
    { key: 'character', label: 'optCharacter', desc: 'optCharacterDesc', values: () => [t('optCharacterPlatinum'), t('optCharacterHgss')] },
    // NOT DS: Underground vendors count toward Spiritomb in place of the players met over DS Wireless.
    { key: 'spiritombVendors', label: 'optSpiritombVendors', desc: 'optSpiritombVendorsDesc', values: () => ctx.text.onOff },
    // OpenSinnoh, not Platinum: the start menu shows the current objective.
    { key: 'objective', label: 'optObjective', desc: 'optObjectiveDesc', values: () => ctx.text.onOff },
    // OpenSinnoh, not Platinum: HMs without teaching them, experience for catching and for all, and a level cap.
    { key: 'fieldHms', label: 'optFieldHms', desc: 'optFieldHmsDesc', values: () => ctx.text.onOff },
    { key: 'forgetHms', label: 'optForgetHms', desc: 'optForgetHmsDesc', values: () => ctx.text.onOff },
    { key: 'catchExp', label: 'optCatchExp', desc: 'optCatchExpDesc', values: () => ctx.text.onOff },
    { key: 'expAll', label: 'optExpAll', desc: 'optExpAllDesc', values: () => ctx.text.onOff },
    { key: 'levelCap', label: 'optLevelCap', desc: 'optLevelCapDesc', values: () => ctx.text.onOff },
  ];
  const step = (row: number, delta: number) => {
    const r = rows[row]!;
    const n = r.values().length;
    menuSe(ctx, 1500);
    ctx.host.setOption(r.key, (ctx.host.options()[r.key] + delta + n) % n);
  };
  return {
    view(): OptionsView {
      const options = ctx.host.options();
      return {
        app: 'options',
        title: t('optionsTitle'),
        rows: rows.map((r) => ({ key: r.key, label: t(r.label), values: r.values(), value: options[r.key], description: t(r.desc) })),
        close: t('optClose'),
        closeDescription: t('optCloseDesc'),
        description: cursor < rows.length ? t(rows[cursor]!.desc) : t('optCloseDesc'),
        cursor,
      };
    },
    input(i: Input): Step {
      if ('tap' in i) {
        if (i.tap === 'close' || i.tap === 'back') { menuSe(ctx, 1500); return 'pop'; }
        if (i.tap.startsWith('cheat:')) return cheats?.(i.tap);
        const row = tapIndex(i.tap, 'row');
        if (row !== null && row >= 0 && row < rows.length && cursor !== row) { menuSe(ctx, 1500); cursor = row; }
        const m = /^(value|step):(\d+):(-?\d+)$/.exec(i.tap);
        if (m) {
          const r = Number(m[2]);
          const v = Number(m[3]);
          if (r >= rows.length) return;
          cursor = r;
          if (m[1] === 'value' && v >= 0 && v < rows[r]!.values().length && ctx.host.options()[rows[r]!.key] !== v) { menuSe(ctx, 1500); ctx.host.setOption(rows[r]!.key, v); }
          else if (m[1] === 'step' && (v === 1 || v === -1)) step(r, v);
        }
        return;
      }
      const b = i.button;
      if (b === 'up' || b === 'down') { menuSe(ctx, 1500); cursor = moveCursor(cursor, rows.length + 1, 1, b); }
      else if ((b === 'left' || b === 'right') && cursor < rows.length) step(cursor, b === 'left' ? -1 : 1);
      else if ((b === 'a' && cursor === rows.length) || b === 'b') { menuSe(ctx, 1500); return 'pop'; }
      return;
    },
  };
}
