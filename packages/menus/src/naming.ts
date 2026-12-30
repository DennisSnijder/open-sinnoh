/**
 * The naming screen (decomp applications/naming_screen.c): the prompt, the entity icon, the entered text
 * and the 13 × 6 keyboard (the home row's page buttons UPPER / lower / Others, BACK and OK, then five
 * rows of keys). A enters a key; B deletes; Select changes the page; Start jumps to OK; a full name moves
 * the cursor to OK. Typing on a physical keyboard (tap `type:<text>`) fills the same buffer. OK with an
 * empty or all-space name keeps the old one (result null).
 * Japanese has a fourth page, two keys that change the last kana and R for its next form; Korean puts the letters together
 * (services `nameEntry`): a page change ends the syllable, and a full name moves the cursor to OK once its last one is done.
 * Sounds (naming_screen.c): SE_CONFIRM on each d-pad press and Start, and on BACK when a character goes;
 * SEQ_SE_DP_BOX02 when a character is entered; SEQ_SE_DP_SYU03 on a page change; SEQ_SE_DP_PIRORIRO on OK.
 * SEQ_SE_DP_NAMEIN_01 as the new page's panel has come in. The app draws the slide; the new page's keys work at once.
 * A touch hides the cursor, and the next button only shows it again (the DS also starts without it; here it is shown,
 * as the keys may be all the player has). The key entered is marked for a while (`press`); the DS takes no input
 * meanwhile, here the next one ends it. A full name refuses more characters silently.
 */
import { forLanguage, JAPANESE, type Button } from '@opensinnoh/core';
import type { AppHost, NamingRequest, NamingView } from '@opensinnoh/contracts';
import { finishName, gameLanguage, HALF_VOICED_KEY, keyboardPages, nameEntry, typedChars, VOICED_KEY } from '@opensinnoh/services';
import { menuSe, type MenuContext } from './context.ts';
import { MENU_WORDS } from './own-words/index.ts';
import { tapIndex, type Screen, type Step } from './stack.ts';
import type { MenuKey } from './strings.ts';

type Input = { button: Button } | { tap: string };
type NamingContext = Pick<MenuContext, 'text' | 'registries' | 'log'> & { host: Pick<AppHost, 'sound'> };

/** Sequence numbers (SDAT): SE_CONFIRM, SEQ_SE_DP_PIRORIRO, SEQ_SE_DP_BOX02, SEQ_SE_DP_SYU03, SEQ_SE_DP_NAMEIN_01. */
const SE_CONFIRM = 1500;
const SE_OK = 1506;
const SE_KEY = 1515;
const SE_PAGE = 1694;
const SE_PAGE_IN = 1691;
/** NamingScreen_ChangeChars: two ticks to set up, then the old panel's way down (80 to 196, 10 px a tick), the longer one. */
const PAGE_TICKS = 14;
/** The key press's animation (naming_screen_sprites 60). */
const PRESS_TICKS = 18;

const COLS = 13;
const ROWS = 5;
/** Decomp sHomeRowAll: the home-row button over each key column; null (NMS_CONTROL_SKIP) is the gap the cursor skips. By how many pages there are. */
const HOME_ROWS: Readonly<Record<number, readonly (number | 'back' | 'ok' | null)[]>> = {
  3: [0, 0, 1, 1, 2, 2, null, null, 'back', 'back', 'back', 'ok', 'ok'],
  4: [0, 1, 1, 2, 3, 3, null, null, 'back', 'back', 'back', 'ok', 'ok'],
};
/** Where a full name and Start put the cursor (the home row's last cell). */
const OK_COL = 12;
const PROMPTS: Record<Exclude<NamingRequest['kind'], 'gift-code'>, MenuKey> = { player: 'namePlayer', rival: 'nameRival', pokemon: 'namePokemon', box: 'nameBox', tablet: 'nameTablet', 'dex-search': 'nameDexSearch' };

/**
 * `autoLowercase` is the OpenSinnoh option (not Platinum's): the first character of an empty name typed on the
 * capitals page moves the keyboard to the lowercase page, once. Never for a gift code (case-insensitive, typed as printed).
 */
export function namingScreen(ctx: NamingContext, request: NamingRequest, done: (name: string | null) => Step, autoLowercase: () => boolean = () => false): Screen {
  const t = ctx.text;
  const language = gameLanguage(ctx.registries);
  const keys = keyboardPages(ctx.registries);
  const homeRow = HOME_ROWS[keys.length]!;
  const name = nameEntry(ctx.registries, request.maxLength, request.kind === 'box' ? request.initial : '');
  /** The second page is the first one's lowercase (not Japanese's or Korean's). */
  const cased = keys[1]![0]![0] !== keys[0]![0]![0] && keys[1]![0]![0] === keys[0]![0]![0]!.toLowerCase();
  let page = 0;
  /** The lowercase page came by itself (`autoLowercase`): it goes with the last character. */
  let lowered = false;
  /** The cursor's cell: row -1 is the home row, with the same 13 columns as the keys. */
  let row = 0;
  let col = 0;
  let hidden = false;
  /** Ticks until the new page's panel is in. */
  let sliding = 0;
  let pressed: NonNullable<NamingView['press']> | null = null;
  let pressing = 0;
  let presses = 0;
  const se = (n: number) => menuSe(ctx, n);
  /** A full name whose last character is done. */
  const toOk = () => {
    if (name.full() && !name.composing()) [row, col] = [-1, OK_COL];
  };
  /** Enters a character; false when it changes nothing (the name is full). */
  const enter = (c: string): boolean => {
    const first = name.text() === '';
    if (!name.enter(c)) return false;
    if (first && page === 0 && cased && request.kind !== 'gift-code' && autoLowercase()) [page, lowered] = [1, true];
    toOk();
    return true;
  };
  const del = (): boolean => {
    if (!name.erase()) return false;
    if (!name.text() && lowered) [page, lowered] = [0, false];
    se(SE_CONFIRM);
    return true;
  };
  const toPage = (p: number): boolean => {
    if (p === page) return false;
    [page, lowered] = [p, false];
    if (name.composing()) {
      name.settle();
      toOk();
    }
    sliding = PAGE_TICKS;
    se(SE_PAGE);
    return true;
  };
  const finish = (): Step => {
    se(SE_OK);
    const entered = finishName(name.text());
    return done(entered === request.initial ? null : entered);
  };
  const press = (): Step => {
    if (row >= 0) {
      const at = { row, col };
      const key = keys[page]![row]![col]!;
      if (key === VOICED_KEY || key === HALF_VOICED_KEY) {
        if (name.enter(key)) se(SE_KEY);
      } else if (enter(key)) {
        se(SE_KEY);
        [pressed, pressing] = [{ ...at, n: ++presses }, PRESS_TICKS];
      }
      return;
    }
    const button = homeRow[col]!;
    if (button === 'ok') return finish();
    if (button === 'back') del();
    else toPage(button);
    return;
  };
  /** Decomp NamingScreen_MoveCursor: a step on, past the gap and past the rest of the button it was on. */
  const move = (b: Button) => {
    const from = row < 0 ? homeRow[col] : undefined;
    do {
      if (b === 'left' || b === 'right') col = (col + (b === 'left' ? -1 : 1) + COLS) % COLS;
      else row = ((row + 1 + (b === 'up' ? -1 : 1) + ROWS + 1) % (ROWS + 1)) - 1;
    } while (row < 0 && (homeRow[col] === null || homeRow[col] === from));
  };
  /** The home row's stops as the view counts them: the pages, BACK, OK. */
  const stop = () => {
    const button = homeRow[col]!;
    return button === 'back' ? keys.length : button === 'ok' ? keys.length + 1 : button;
  };
  const species = request.pokemon ? ctx.registries.species.get(request.pokemon.species) : undefined;
  return {
    view(): NamingView {
      return {
        app: 'naming',
        kind: request.kind,
        prompt: request.prompt !== undefined ? request.prompt : request.kind === 'gift-code' ? forLanguage(language, MENU_WORDS).giftCode : t.t(PROMPTS[request.kind], species?.name ?? ''),
        ...(request.prompt !== undefined ? { noIcon: true as const } : {}),
        gender: request.gender,
        pokemon: request.pokemon,
        text: name.text(),
        ...(name.composing() ? { composing: true as const } : {}),
        maxLength: request.maxLength,
        pages: keys.map((p) => p[0]!.slice(0, 3).join('')),
        page,
        keys: keys[page]!.map((r) => [...r]),
        cursor: { row, col: row < 0 ? stop() : col },
        ...(hidden ? { cursorHidden: true as const } : {}),
        ...(pressed ? { press: pressed } : {}),
        back: t.t('nameBack'),
        ok: t.t('ok'),
      };
    },
    tick(): Step {
      if (sliding && --sliding === 0) se(SE_PAGE_IN);
      if (pressing && --pressing === 0) pressed = null;
      return;
    },
    input(i: Input): Step {
      [pressed, pressing] = [null, 0];
      if ('tap' in i) {
        if (i.tap.startsWith('type:')) {
          let entered = false;
          for (const c of typedChars(i.tap.slice(5), ctx.registries)) entered = enter(c) || entered;
          if (entered) se(SE_KEY);
          return;
        }
        if (i.tap === 'erase') return void del();
        if (i.tap === 'del' || i.tap === 'back') {
          if (del()) hidden = true;
          return;
        }
        if (i.tap === 'ok') return finish();
        const p = tapIndex(i.tap, 'page');
        if (p !== null && p >= 0 && p < keys.length) {
          if (toPage(p)) hidden = true;
          return;
        }
        const m = /^key:(\d):(\d+)$/.exec(i.tap);
        if (m && Number(m[1]) < ROWS && Number(m[2]) < COLS) {
          [row, col] = [Number(m[1]), Number(m[2])];
          hidden = true;
          return press();
        }
        return;
      }
      const b = i.button;
      const shown = !hidden;
      hidden = false;
      if (!shown && b !== 'start') {
        if (b === 'up' || b === 'down' || b === 'left' || b === 'right') se(SE_CONFIRM);
        return;
      }
      if (b === 'up' || b === 'down' || b === 'left' || b === 'right') {
        move(b);
        se(SE_CONFIRM);
      } else if (b === 'a') return press();
      else if (b === 'b') del();
      else if (b === 'select') toPage((page + 1) % keys.length);
      else if (b === 'r' && language === JAPANESE) {
        if (name.nextForm()) se(SE_KEY);
      }
      else if (b === 'start') {
        [row, col] = [-1, OK_COL];
        se(SE_CONFIRM);
      }
      return;
    },
  };
}
