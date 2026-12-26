/**
 * The naming keyboard as one DS screen (a board at the UI unit): the naming screen's striped background with
 * its entry box (the icon, the prompt and the entry), the page row with BACK and OK, and the key panel of the
 * current page, its keys on the keyboard window's 16 × 19 cells. The page row, the cursors and the key press are the ROM's
 * sprites (`naming/sprites`, their labels drawn in); packs without them get plain ones. Phones show the whole screen at the width's unit
 * (never cropped through its windows). Physical typing goes through a hidden text field.
 */
import type { NamingView } from '@opensinnoh/contracts';
import { ICON_ANIM } from './art.ts';
import { stop, type DrawContext } from './apps.ts';
import { at, board, boardContext, DS_HEIGHT, DS_WIDTH } from './board.ts';
import { el } from './core.ts';
import { animCell, playing, sprite } from './sprites.ts';
import { flash, ghost, type Move, Moves, play, TICK } from './transition.ts';
import { S } from '../strings/index.ts';

/** The entry box of naming/bg (its interior) and what goes in it. */
const ICON = { x: 20, y: 8, size: 32 };
/** The icon OBJ's position (NamingScreen_InitIconSprite). */
const SPRITE = { x: 24, y: 8 };
const PROMPT = { x: 60, y: 6 };
const ENTRY = { x: 60, y: 24, cell: 12 };
/** A Pokémon's gender sign after the entry line (NamingScreen_InitIconSprite: 13 px a character from the line's start, y 27). */
const GENDER = { perChar: 13, y: 27, anim: { male: 45, female: 46 } } as const;
/** The page row of packs without the art: ABC, abc, ,.: then BACK and OK (DS px). */
const PAGE_ROW = { y: 52, height: 20, buttons: [[12, 44], [58, 44], [104, 44], [150, 46], [198, 46]] as const };
/**
 * The page row's sprites (sSpriteAnimations: the plate, and on it the page buttons, lit three animations before, BACK and
 * OK), what takes their touches (sTouchHitboxes, up to the next one), and their cursors (sHomeRowCursorXCoords). BACK shows
 * `pressed` for a while as a character goes.
 */
const HOME = {
  sheet: 'naming/sprites',
  plate: { anim: 37, x: 22, y: 56 },
  y: 68,
  buttons: [{ anim: 3, x: 26, hit: [25, 32] }, { anim: 8, x: 58, hit: [57, 32] }, { anim: 13, x: 90, hit: [89, 32] }, { anim: 23, x: 158, hit: [157, 40] }, { anim: 25, x: 198, hit: [197, 40] }],
  lit: -3,
  pressed: { cell: 20, ticks: 8 },
  hit: { y: 56, height: 28 },
  cursors: [{ anim: 40, x: 25 }, { anim: 40, x: 57 }, { anim: 40, x: 89 }, { anim: 41, x: 158 }, { anim: 41, x: 198 }],
} as const;
/** The keys' cursor and the press on a key (NamingScreen_UpdateCursorSpritePosition), and the entry's marks (43; 44 bobs at the next one). */
const KEYS = { anim: 39, press: 60, x: 26, y: 91 };
const MARKS = { anim: 43, next: 44, y: 39 };
/**
 * The key panel (naming/keys_N, 256 × 112) where its BG sits (NamingScreen_InitializeCharsPosition: offset −11, −80;
 * its last 11 columns, past the screen, are clear), and the keyboard window on it (NamingScreen_InitWindows: tiles
 * (2, 1)) whose 13 × 5 cells are 16 × 19 px (NamingScreen_InitializeCharsGraphics). A key's glyph is centred in its
 * cell's width, rounded down, and printed 4 px down (NamingScreen_PrintChars).
 */
const PANEL = { x: 11, y: 80, height: 112, keysX: 16, keysY: 8, keyW: 16, keyH: 19, glyphY: 4 };

export function naming(outer: DrawContext, v: NamingView): HTMLElement {
  const d = boardContext(outer);

  const screen = board(`naming-board naming-sheet naming-${v.kind}`, DS_WIDTH, DS_HEIGHT);
  if (d.art.picture(screen, 'naming/bg')) screen.dataset.backdrop = 'naming/bg';

  // The player's, the rival's, the PC box's and the tablet's icons are the screen's own OBJ (decomp
  // NamingScreen_InitIconSprite: the boy 48, the girl 49, Barry 51, the box 47, the Shaymin tablet 55, at (24, 8)); packs
  // without it (the fixture) get stand-ins.
  const icons: Partial<Record<NamingView['kind'], number>> = { player: v.gender === 'female' ? 49 : 48, rival: 51, box: 47, tablet: 55 };
  const anim = v.noIcon ? undefined : icons[v.kind];
  const obj = anim === undefined ? [] : playing(d, 'naming/sprites', anim, SPRITE.x, SPRITE.y, `naming-icon naming-icon-${v.kind}`);
  if (obj.length) screen.append(...obj);
  else if (!v.noIcon) {
    const icon =
      v.pokemon ? d.art.pokemonIcon(v.pokemon.species, v.pokemon.form, ICON_ANIM.hpMax, false)
      : v.kind === 'box' ? el('span', 'naming-box-icon')
      : v.kind === 'rival' ? el('span', 'card-portrait rival')
      : (d.art.picture(el('span', 'naming-portrait'), `trainer_case/portrait_${v.gender}`) ?? el('span', `card-portrait ${v.gender}`));
    screen.append(at(el('span', `naming-icon naming-icon-${v.kind}`, icon), ICON.x, ICON.y, ICON.size, ICON.size));
  }
  screen.append(at(el('div', 'naming-prompt', d.text(v.prompt)), PROMPT.x, PROMPT.y));
  // The entry: the typed characters, then an underscore per free slot (decomp the text cursors).
  const chars = [...v.text];
  const entry = at(el('div', 'naming-entry'), ENTRY.x, ENTRY.y);
  for (let i = 0; i < v.maxLength; i++) {
    entry.append(el('span', `naming-cell${i === chars.length ? ' next' : ''}`, d.text(chars[i] ?? ' ')));
    screen.append(...playing(d, HOME.sheet, i === chars.length ? MARKS.next : MARKS.anim, ENTRY.x + i * ENTRY.cell, MARKS.y));
  }
  const gender = v.pokemon?.gender;
  if (gender && gender !== 'none') screen.append(...playing(d, 'naming/sprites', GENDER.anim[gender], ENTRY.x + v.maxLength * GENDER.perChar, GENDER.y, 'naming-gender'));
  // A real text field takes physical typing (it is visually hidden; the pixel entry shows its text).
  const input = el('input', 'naming-input sr-only');
  Object.assign(input, { value: v.text, maxLength: v.maxLength, autocomplete: 'off', spellcheck: false });
  input.setAttribute('aria-label', v.prompt);
  input.dataset.typing = '';
  screen.append(entry, input);

  const press = presses.next(screen, v);
  const home = homeRow(d, v, press?.kind === 'back' ? press : null);
  const panel = keyPanel(d, v);
  // The backdrop's colours are the screen's as seen, the keys over the stripes (the panel's last row is clear, so
  // the stripes are the bottom edge); its split is the panel's top.
  if (panel.classList.contains('rom-picture') && screen.dataset.backdrop) {
    screen.dataset.backdrop = `naming/bg naming/keys_${v.page}@${PANEL.y}`;
    panel.dataset.backdropSplit = '';
  }
  screen.append(panel, home);
  if (d.art.sheet(HOME.sheet)) {
    screen.classList.add('rom-cursors');
    if (press?.kind === 'key' && v.press) screen.append(pressMark(d, press, v.press));
    else if (!v.cursorHidden) screen.append(...cursor(d, v));
  }
  const move = moves.next(screen, v);
  if (move) slidePanels(d, panel, home, move, v);
  return screen;
}

/** The page buttons, BACK and OK on their plate. */
function homeRow(d: DrawContext, v: NamingView, back: Move<NamingView, 'back' | 'key'> | null): HTMLElement {
  const art = !!d.art.sheet(HOME.sheet);
  const row = at(el('div', 'naming-home'), 0, 0, DS_WIDTH, DS_HEIGHT);
  const draw = (anim: number, x: number, y: number) => row.append(sprite(d, HOME.sheet, animCell(d, HOME.sheet, anim)!, x, y)!);
  if (art) draw(HOME.plate.anim, HOME.plate.x, HOME.plate.y);
  const stops = [...v.pages.map((label, i) => [`page:${i}`, label, `naming-page${i === v.page ? ' on' : ''}`]), ['del', v.back, 'naming-back'], ['ok', v.ok, 'naming-ok']] as [string, string, string][];
  stops.forEach(([id, label, className], i) => {
    const lit = i === v.page;
    const button = stop(d, id, art ? [] : [d.text(label, lit || id === 'ok' ? 'light' : 'ink')], className, !v.cursorHidden && v.cursor.row === -1 && v.cursor.col === i);
    if (!art) return void row.append(at(button, PAGE_ROW.buttons[i]![0], PAGE_ROW.y, PAGE_ROW.buttons[i]![1], PAGE_ROW.height));
    const { anim, x, hit } = HOME.buttons[i]!;
    draw(anim + (lit ? HOME.lit : 0), x, HOME.y);
    if (back && id === 'del') row.append(flash(back, sprite(d, HOME.sheet, HOME.pressed.cell, x, HOME.y)!, 0, HOME.pressed.ticks * TICK));
    button.setAttribute('aria-label', label);
    row.append(at(button, hit[0], HOME.hit.y, hit[1], HOME.hit.height));
  });
  return row;
}

/** The cursor, its colour rising and falling (NamingScreen_PaletteGlowEffect): its brightest fades in and out over it. */
function cursor(d: DrawContext, v: NamingView): HTMLElement[] {
  const { row, col } = v.cursor;
  const place = row < 0 ? { ...HOME.cursors[col]!, y: HOME.y } : { anim: KEYS.anim, x: KEYS.x + col * PANEL.keyW, y: KEYS.y + row * PANEL.keyH };
  const [shape, lit] = [HOME.sheet, 'naming/cursors_lit'].map((sheet) => playing(d, sheet, place.anim, place.x, place.y)) as [HTMLElement[], HTMLElement[]];
  return [...shape, el('span', 'naming-glow', ...lit)];
}

/** The mark that grows and shrinks on the key just pressed, half transparent, in the cursor's place. */
function pressMark(d: DrawContext, move: Move<NamingView, 'back' | 'key'>, at: { row: number; col: number }): HTMLElement {
  const { frames } = d.art.sheet(HOME.sheet)!.animations![KEYS.press]!;
  let start = 0;
  return el('span', 'naming-press', ...frames.map((f) => flash(move, sprite(d, HOME.sheet, f.cell, KEYS.x + at.col * PANEL.keyW, KEYS.y + at.row * PANEL.keyH)!, start * TICK, (start += f.ticks) * TICK)));
}

/** The current page's panel at its place, its keys on it. */
function keyPanel(d: DrawContext, v: NamingView): HTMLElement {
  const panel = at(el('div', `naming-keys page-${v.page}`), PANEL.x, PANEL.y, DS_WIDTH - PANEL.x, PANEL.height);
  d.art.picture(panel, `naming/keys_${v.page}`);
  const ink = d.art.sheet(`naming/keys_${v.page}`)?.textColors?.[0];
  const glyph = (c: string) => {
    const g = d.text(c, ink ? [ink.fg, ink.shadow] : 'ink', 'px naming-glyph');
    g.style.setProperty('--glyph-x', String(Math.floor((PANEL.keyW - d.measure(c)) / 2)));
    g.style.setProperty('--glyph-y', String(PANEL.glyphY));
    return g;
  };
  v.keys.forEach((row, r) =>
    row.forEach((c, k) => {
      const key = at(stop(d, `key:${r}:${k}`, c === ' ' ? [] : [glyph(c)], `naming-key${c === ' ' ? ' space' : ''}`, !v.cursorHidden && v.cursor.row === r && v.cursor.col === k), PANEL.keysX + k * PANEL.keyW, PANEL.keysY + r * PANEL.keyH, PANEL.keyW, PANEL.keyH);
      key.setAttribute('aria-label', c === ' ' ? S.aria.space : c);
      panel.append(key);
    }),
  );
  return panel;
}

/**
 * The page change (NamingScreen_ChangeChars): two ticks to set up, then the new panel comes in from the left at 24 px a
 * tick while the old one drops behind it at 10; as the new one is in, the page row shakes (NamingScreen_WiggleOverlayTask).
 * The panels are pictures: the new page's keys and the cursor are at their places from the start.
 */
const SLIDE = { wait: 2, in: { from: -249, ticks: 249 / 24 }, out: { to: 116, ticks: 12 } };
const SLIDE_MS = (SLIDE.wait + SLIDE.out.ticks) * TICK;
/** The shake's x, two ticks each, from the tick the new panel is in. */
const SHAKE = { from: 12, x: [4, -3, 2], ticks: 6 };
const moves = new Moves<NamingView, 'page'>((from, to) => (from.page !== to.page ? ['page', (SHAKE.from + SHAKE.ticks) * TICK] : null));
/** The mark on a key as it enters a character, and BACK going in as one goes. */
const presses = new Moves<NamingView, 'key' | 'back'>((from, to) => {
  if (to.press && to.press.n !== from.press?.n) return ['key', 18 * TICK];
  return [...to.text].length < [...from.text].length ? ['back', HOME.pressed.ticks * TICK] : null;
});

/** A board that fills the view with its backdrop: a phone's (index.ts), the title's (new-game-flow.ts). */
const OPEN = '.ui-scrim.opaque + .ui-frame, .tm-flow';

function slidePanels(d: DrawContext, panel: HTMLElement, home: HTMLElement, move: Move<NamingView, 'page'>, v: NamingView): void {
  const px = (n: number) => `${n * d.unit}px`;
  const length = SHAKE.from + SHAKE.ticks;
  play(move, home, [0, ...SHAKE.x, 0].map((x, i) => ({ transform: `translateX(${px(x)})`, offset: i ? (SHAKE.from + 2 * (i - 1)) / length : 0, easing: 'steps(1, end)' })), 0, length * TICK);
  const left = move.start + SLIDE_MS - performance.now();
  if (left <= 0) return;
  // The old one goes under the page row's plate, the new one comes over it.
  const [old, next] = [move.from, v].map((view) => {
    const picture = at(ghost(move, keyPanel(d, view), SLIDE_MS), PANEL.x, 0);
    const slide = at(el('div', 'naming-slide', picture), 0, PANEL.y, DS_WIDTH, PANEL.height);
    setTimeout(() => slide.remove(), left);
    return picture;
  }) as [HTMLElement, HTMLElement];
  home.before(old.parentElement!);
  home.after(next.parentElement!);
  // Once the board stands on the page: on a backdrop of its own (naming.css) they come from and go to the view's edges.
  queueMicrotask(() => {
    const slide = old.parentElement!;
    const view = slide.closest(OPEN) && slide.closest('.ui-layer')?.getBoundingClientRect();
    const box = slide.getBoundingClientRect();
    const [left, below] = view ? [box.left - view.left, view.bottom - box.bottom] : [0, 0];
    play(move, old, [{ transform: 'none' }, { transform: `translateY(calc(${px(SLIDE.out.to)} + ${below}px))` }], SLIDE.wait * TICK, SLIDE.out.ticks * TICK);
    play(move, next, [{ transform: `translateX(calc(${px(SLIDE.in.from)} - ${left}px))` }, { transform: 'none' }], SLIDE.wait * TICK, SLIDE.in.ticks * TICK);
  });
  panel.classList.add('arriving');
  setTimeout(() => panel.classList.remove('arriving'), left);
}
