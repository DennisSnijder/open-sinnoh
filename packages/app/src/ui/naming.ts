/**
 * The naming keyboard as one DS screen (a board at the UI unit): the naming screen's striped background with
 * its entry box (the icon, the prompt and the entry), the page row with BACK and OK, and the key panel of the
 * current page, its keys on the keyboard window's 16 × 19 cells. Phones show the whole screen at the width's unit
 * (never cropped through its windows). Physical typing goes through a hidden text field.
 */
import type { NamingView } from '@opensinnoh/contracts';
import { ICON_ANIM } from './art.ts';
import { stop, type DrawContext } from './apps.ts';
import { at, board, boardContext, DS_HEIGHT, DS_WIDTH } from './board.ts';
import { el } from './core.ts';
import { playing } from './sprites.ts';
import { ghost, type Move, Moves, play, TICK } from './transition.ts';
import { S } from '../strings/index.ts';

/** The entry box of naming/bg (its interior) and what goes in it. */
const ICON = { x: 20, y: 8, size: 32 };
/** The icon OBJ's position (NamingScreen_InitIconSprite). */
const SPRITE = { x: 24, y: 8 };
const PROMPT = { x: 60, y: 6 };
const ENTRY = { x: 60, y: 24, cell: 12 };
/** A Pokémon's gender sign after the entry line (NamingScreen_InitIconSprite: 13 px a character from the line's start, y 27). */
const GENDER = { perChar: 13, y: 27, anim: { male: 45, female: 46 } } as const;
/** The page row: ABC, abc, ,.: then BACK and OK (DS px). */
const PAGE_ROW = { y: 52, height: 20, buttons: [[12, 44], [58, 44], [104, 44], [150, 46], [198, 46]] as const };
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
  for (let i = 0; i < v.maxLength; i++) entry.append(el('span', `naming-cell${i === chars.length ? ' next' : ''}`, d.text(chars[i] ?? ' ')));
  const gender = v.pokemon?.gender;
  if (gender && gender !== 'none') screen.append(...playing(d, 'naming/sprites', GENDER.anim[gender], ENTRY.x + v.maxLength * GENDER.perChar, GENDER.y, 'naming-gender'));
  // A real text field takes physical typing (it is visually hidden; the pixel entry shows its text).
  const input = el('input', 'naming-input sr-only');
  Object.assign(input, { value: v.text, maxLength: v.maxLength, autocomplete: 'off', spellcheck: false });
  input.setAttribute('aria-label', v.prompt);
  input.dataset.typing = '';
  screen.append(entry, input);

  const on = (i: number) => !v.cursorHidden && v.cursor.row === -1 && v.cursor.col === i;
  const home = (i: number, node: HTMLElement) => {
    const [bx, bw] = PAGE_ROW.buttons[i]!;
    return at(node, bx, PAGE_ROW.y, bw, PAGE_ROW.height);
  };
  v.pages.forEach((p, i) => screen.append(home(i, stop(d, `page:${i}`, [d.text(p, i === v.page ? 'light' : 'ink')], `naming-page${i === v.page ? ' on' : ''}`, on(i)))));
  screen.append(
    home(3, stop(d, 'del', [d.text(v.back)], 'naming-back', on(3))),
    home(4, stop(d, 'ok', [d.text(v.ok, 'light')], 'naming-ok', on(4))),
  );

  const panel = keyPanel(d, v);
  // The backdrop's colours are the screen's as seen, the keys over the stripes (the panel's last row is clear, so
  // the stripes are the bottom edge); its split is the panel's top.
  if (panel.classList.contains('rom-picture') && screen.dataset.backdrop) {
    screen.dataset.backdrop = `naming/bg naming/keys_${v.page}@${PANEL.y}`;
    panel.dataset.backdropSplit = '';
  }
  screen.append(panel);
  const move = moves.next(screen, v);
  if (move) slidePanels(d, screen, panel, move, v);
  return screen;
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
 * tick while the old one drops behind it at 10. Both are pictures: the new page's keys and the cursor are at their
 * places from the start.
 */
const SLIDE = { wait: 2, in: { from: -249, ticks: 249 / 24 }, out: { to: 116, ticks: 12 } };
const SLIDE_MS = (SLIDE.wait + SLIDE.out.ticks) * TICK;
const moves = new Moves<NamingView, 'page'>((from, to) => (from.page !== to.page ? ['page', SLIDE_MS] : null));

function slidePanels(d: DrawContext, screen: HTMLElement, panel: HTMLElement, move: Move<NamingView, 'page'>, v: NamingView): void {
  const px = (n: number) => `${n * d.unit}px`;
  const [old, next] = [move.from, v].map((view) => at(ghost(move, keyPanel(d, view), SLIDE_MS), PANEL.x, 0)) as [HTMLElement, HTMLElement];
  play(move, old, [{ transform: 'none' }, { transform: `translateY(${px(SLIDE.out.to)})` }], SLIDE.wait * TICK, SLIDE.out.ticks * TICK).effect!.updateTiming({ fill: 'both' });
  play(move, next, [{ transform: `translateX(${px(SLIDE.in.from)})` }, { transform: 'none' }], SLIDE.wait * TICK, SLIDE.in.ticks * TICK);
  const slide = at(el('div', 'naming-slide', old, next), 0, PANEL.y, DS_WIDTH, PANEL.height);
  panel.before(slide);
  panel.classList.add('arriving');
  setTimeout(() => (slide.remove(), panel.classList.remove('arriving')), move.end - performance.now());
}
