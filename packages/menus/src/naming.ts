/**
 * The naming screen (decomp applications/naming_screen.c): the prompt, the entity icon, the entered text
 * and the 13 × 6 keyboard (the home row's page buttons UPPER / lower / Others, BACK and OK, then five
 * rows of keys). A enters a key; B deletes; Select changes the page; Start jumps to OK; a full name moves
 * the cursor to OK. Typing on a physical keyboard (tap `type:<text>`) fills the same buffer. OK with an
 * empty or all-space name keeps the old one (result null).
 * Sounds (naming_screen.c): SE_CONFIRM on each d-pad press and Start, and on BACK when a character goes;
 * SEQ_SE_DP_BOX02 when a character is entered; SEQ_SE_DP_SYU03 on a page change; SEQ_SE_DP_PIRORIRO on OK.
 * SEQ_SE_DP_NAMEIN_01 as the new page's panel has come in. The app draws the slide; the new page's keys work at once.
 * A touch hides the cursor, and the next button only shows it again (the DS also starts without it; here it is shown,
 * as the keys may be all the player has). The key entered is marked for a while (`press`); the DS takes no input
 * meanwhile, here the next one ends it. A full name refuses more characters silently.
 */
import { ENGLISH, forLanguage, GERMAN, type Button } from '@opensinnoh/core';
import type { AppHost, NamingRequest, NamingView } from '@opensinnoh/contracts';
import { finishName, gameLanguage, keyboardPages, typedChars } from '@opensinnoh/services';
import { menuSe, type MenuContext } from './context.ts';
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
/** Home row stops: the three page buttons, BACK, OK. */
const BACK = 3;
const OK = 4;
/** Decomp sHomeRowAll: the home-row button over each key column; null (NMS_CONTROL_SKIP) is the gap the cursor skips. */
const HOME_ROW = [0, 0, 1, 1, 2, 2, null, null, BACK, BACK, BACK, OK, OK];
/** Where a full name and Start put the cursor (the home row's last cell). */
const OK_COL = 12;
const PROMPTS: Record<Exclude<NamingRequest['kind'], 'gift-code'>, MenuKey> = { player: 'namePlayer', rival: 'nameRival', pokemon: 'namePokemon', box: 'nameBox', tablet: 'nameTablet', 'dex-search': 'nameDexSearch' };
/** Mystery Gift's gift code prompt, per game language (our addition: the ROM has no such prompt). */
export const GIFT_CODE_PROMPT: Readonly<Record<number, string>> = { [ENGLISH]: 'Gift code?', [GERMAN]: 'Geschenkcode?' };

/**
 * `autoLowercase` is the OpenSinnoh option (not Platinum's): the first character of an empty name typed on the
 * capitals page moves the keyboard to the lowercase page, once. Never for a gift code (case-insensitive, typed as printed).
 */
export function namingScreen(ctx: NamingContext, request: NamingRequest, done: (name: string | null) => Step, autoLowercase: () => boolean = () => false): Screen {
  const t = ctx.text;
  const language = gameLanguage(ctx.registries);
  const keys = keyboardPages(ctx.registries);
  let text = request.kind === 'box' ? request.initial : '';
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
  const length = () => [...text].length;
  /** Enters a character; false when the name is full. */
  const enter = (c: string): boolean => {
    if (length() >= request.maxLength) return false;
    const first = text === '';
    text += c;
    if (first && page === 0 && request.kind !== 'gift-code' && autoLowercase()) [page, lowered] = [1, true];
    if (length() >= request.maxLength) [row, col] = [-1, OK_COL];
    return true;
  };
  const del = (): boolean => {
    if (!text) return false;
    text = [...text].slice(0, -1).join('');
    if (!text && lowered) [page, lowered] = [0, false];
    se(SE_CONFIRM);
    return true;
  };
  const toPage = (p: number): boolean => {
    if (p === page) return false;
    [page, lowered] = [p, false];
    sliding = PAGE_TICKS;
    se(SE_PAGE);
    return true;
  };
  const finish = (): Step => {
    se(SE_OK);
    const name = finishName(text);
    return done(name === request.initial ? null : name);
  };
  const press = (): Step => {
    if (row >= 0) {
      const at = { row, col };
      if (enter(keys[page]![row]![col]!)) {
        se(SE_KEY);
        [pressed, pressing] = [{ ...at, n: ++presses }, PRESS_TICKS];
      }
      return;
    }
    const button = HOME_ROW[col]!;
    if (button === OK) return finish();
    if (button === BACK) del();
    else toPage(button);
    return;
  };
  /** Decomp NamingScreen_MoveCursor: a step on, past the gap and past the rest of the button it was on. */
  const move = (b: Button) => {
    const from = row < 0 ? HOME_ROW[col] : undefined;
    do {
      if (b === 'left' || b === 'right') col = (col + (b === 'left' ? -1 : 1) + COLS) % COLS;
      else row = ((row + 1 + (b === 'up' ? -1 : 1) + ROWS + 1) % (ROWS + 1)) - 1;
    } while (row < 0 && (HOME_ROW[col] === null || HOME_ROW[col] === from));
  };
  const species = request.pokemon ? ctx.registries.species.get(request.pokemon.species) : undefined;
  return {
    view(): NamingView {
      return {
        app: 'naming',
        kind: request.kind,
        prompt: request.prompt !== undefined ? request.prompt : request.kind === 'gift-code' ? forLanguage(language, GIFT_CODE_PROMPT) : t.t(PROMPTS[request.kind], species?.name ?? ''),
        ...(request.prompt !== undefined ? { noIcon: true as const } : {}),
        gender: request.gender,
        pokemon: request.pokemon,
        text,
        maxLength: request.maxLength,
        pages: keys.map((p) => p[0]!.slice(0, 3).join('')),
        page,
        keys: keys[page]!.map((r) => [...r]),
        cursor: { row, col: row < 0 ? HOME_ROW[col]! : col },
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
      else if (b === 'start') {
        [row, col] = [-1, OK_COL];
        se(SE_CONFIRM);
      }
      return;
    },
  };
}
