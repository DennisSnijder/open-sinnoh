/**
 * The Modern PC (modern.ts): the box (its name between its arrows, a cursor stop, over the 6 × 5 grid) with the party as
 * one column beside it, as the game's cursor walks it; the Pokémon under the cursor on the stage, its facts beside it, and
 * the action window or the markings in the plate's place. Compare mode's table takes both. On a phone the preview is
 * under the box. The same `StorageView`, modes and taps as storage.ts; the d-pad reaches the game as is.
 */
import { genderMark, h, icon } from '@opensinnoh/ui';
import type { BoxMonView, StorageCompare, StorageView } from '@opensinnoh/contracts';
import { ICON_ANIM } from './art.ts';
import { stop, type DrawContext } from './apps.ts';
import { actions, fields, footButton, frameOf, gameText, item, line, menuLayout, plate, promptLine, prompts, promptSheet, promptWindow, roomOf, screen, scrolls, sheetFacts, stageScale, tapButton, typeMark, type Frame } from './modern.ts';
import { DOT_SCALE, FRONT_PX } from './modern-party.ts';
import { baseText } from './strings.ts';
import { S } from '../strings/index.ts';

/** The six box marks, in bit order (circle, triangle, square, heart, star, diamond): `box/markings` cell i on, 6 + i off. */
const MARKS = 6;
const markCell = (markings: number, i: number) => ((markings >> i) & 1 ? i : MARKS + i);
/** CONDITION's words for compare mode's contest page (the DS's page names them in its art). */
const CONDITIONS = ['ContestCommon_Text_Cool', 'ContestCommon_Text_Beauty', 'ContestCommon_Text_Cute', 'ContestCommon_Text_Smart', 'ContestCommon_Text_Tough'];

function monIcon(d: DrawContext, m: BoxMonView): HTMLElement {
  return d.art.pokemonIcon(m.species, m.form, ICON_ANIM.hpMax, m.egg);
}

/** A box or party cell: the icon, the held item's mark, the Pokémon in hand over the cursor's cell. */
function cell(d: DrawContext, v: StorageView, id: string, m: BoxMonView | null, cursor: boolean, label: string): HTMLButtonElement {
  const hand = cursor && (v.held || v.heldItem) ? h('span', 'mm-hand', v.held ? monIcon(d, v.held) : d.art.itemIcon(v.heldItem!)) : null;
  const b = stop(d, id, [m ? monIcon(d, m) : h('span'), m?.heldItem ? h('span', 'mm-held', icon('bag', 16, S.modern.heldItem)) : null, hand].filter((n): n is HTMLElement => !!n), `mm-cell${m ? ' filled' : ''}`, cursor);
  b.tabIndex = cursor ? 0 : -1;
  b.setAttribute('aria-label', label);
  if (m) b.dataset.species = m.species;
  return b;
}

function header(d: DrawContext, v: StorageView): HTMLElement {
  const name = stop(d, 'header', [...gameText(v.box.name), h('span', 'os-num mm-boxcount', v.box.count)], 'mm-boxname', v.area === 'header');
  name.tabIndex = v.area === 'header' ? 0 : -1;
  return h('div', 'mm-boxhead', tapButton(d, 'box:-1', [icon('left')], 'os-btn icon mm-boxstep', S.aria.previousBox), name, tapButton(d, 'box:1', [icon('right')], 'os-btn icon mm-boxstep', S.aria.nextBox));
}

function box(d: DrawContext, v: StorageView): HTMLElement {
  const grid = h('div', 'mm-box', ...v.slots.map((m, i) => cell(d, v, `slot:${i}`, m, v.area === 'box' && v.cursor === i, m ? speciesName(d, m) : S.modern.emptySlot(i + 1))));
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', v.box.name);
  const party = v.partyOpen ? h('div', 'mm-boxparty', ...v.party.map((m, i) => cell(d, v, `party:${i}`, m, v.area === 'party' && v.cursor === i, m ? speciesName(d, m) : S.modern.emptySlot(i + 1)))) : null;
  if (party) {
    party.setAttribute('role', 'group');
    party.setAttribute('aria-label', v.partyButton);
  }
  return scrolls(h('div', `mm-boxarea${party ? ' with-party' : ''}`, grid, party));
}

const speciesName = (d: DrawContext, m: BoxMonView) => d.registries.species.get(m.species)!.name;

/** The six marks as the game draws them (`box/markings`), named for a screen reader; squares without the art. */
function marks(d: DrawContext, markings: number): HTMLElement {
  const names = S.modern.marks;
  const row = h(
    'span',
    'mm-marks',
    ...Array.from({ length: MARKS }, (_, i) => {
      const art = d.art.cells('box/markings', [markCell(markings, i)], DOT_SCALE);
      return art ?? h('span', `mm-markcss${(markings >> i) & 1 ? ' on' : ''}`);
    }),
  );
  row.setAttribute('role', 'img');
  row.setAttribute('aria-label', names.filter((_, i) => (markings >> i) & 1).join(', ') || S.aria.noMarks);
  return row;
}

/** The Pokémon under the cursor (or in hand) on the stage, with `window` (the actions, the markings) in the plate's place. */
function stage(d: DrawContext, v: StorageView, f: Frame, window: HTMLElement | null): Node[] {
  const p = v.preview;
  const over = window ? [window] : [];
  if (!p) return [h('div', 'os-win mm-win mm-plate mm-nothing', h('p', 'mm-prompt-line', S.modern.nothingHere)), ...over];
  const small = f.layout === 'phone' || f.layout === 'side';
  const front = d.art.pokemonFront(p.mon.species, p.mon.form, p.shiny, p.gender === 'female', small ? 1 : stageScale(f, FRONT_PX), p.mon.egg);
  const named = p.gender === 'none' || /[♂♀]/.test(p.name) ? null : genderMark(p.gender);
  return [
    h('span', 'mm-pic', front ?? monIcon(d, p.mon)),
    plate(
      [line('lab', p.name || p.species), named, p.level ? h('span', 'os-num mm-lv', p.level) : null].filter((n) => n !== null),
      [
        p.name && p.name !== p.species ? line('mm-species', p.species) : null,
        // A phone has the whole preview beside the picture, the marks after the types.
        h('div', 'mm-nl mm-wrap', ...p.types.map((t) => typeMark(d, t, d.registries.types.get(t)?.name ?? '')), f.layout === 'phone' ? marks(d, p.markings) : null),
        f.layout === 'phone' ? null : marks(d, p.markings),
        // With the summary's facts beside it, the nature is all the PC's own list adds.
        f.layout === 'side' ? null : fields(f.layout === 'phone' ? p.fields : p.fields.slice(0, 1)),
      ],
      !!window,
    ),
    ...over,
  ];
}

/** Its nature, item and ability as the PC prints them; with room, the summary's facts. */
function facts(d: DrawContext, v: StorageView, f: Frame): Node[] {
  const p = v.preview;
  if (!p || f.layout === 'phone') return [];
  if (f.layout === 'side') return p.fields.length ? [fields(p.fields)] : [];
  return p.sheet ? sheetFacts(d, p.sheet, p.mon.heldItem) : [];
}

/** The markings window: the six marks (A toggles one), then CONFIRM and CANCEL. */
function markRows(d: DrawContext, m: NonNullable<StorageView['marking']>): HTMLElement[] {
  const rows = Array.from({ length: MARKS }, (_, i) => {
    const art = d.art.cells('box/markings', [markCell(m.markings, i)], DOT_SCALE) ?? h('span', `mm-markcss${(m.markings >> i) & 1 ? ' on' : ''}`);
    const b = item(d, `mark:${i}`, [art, h('span', 'lab', S.modern.marks[i]!)], 'mm-action mm-markrow', m.cursor === i);
    b.setAttribute('aria-pressed', String(((m.markings >> i) & 1) === 1));
    return b;
  });
  return [...rows, item(d, 'mark:6', [line('lab', m.confirm)], 'mm-action', m.cursor === 6), item(d, 'mark:7', [line('lab', m.cancel)], 'mm-action', m.cursor === 7)];
}

/** Compare mode: both sides' names and icons, the page's rows, SET ON LEFT / RIGHT and the next page. */
function compare(d: DrawContext, c: StorageCompare): HTMLElement {
  const labels = c.page === 'contest' ? CONDITIONS.map((w) => baseText(d.registries, w)) : c.labels;
  const value = (side: StorageCompare['sides'][number], r: number) => (c.page === 'contest' ? (side?.contest ? String(side.contest[r]) : '') : (side?.values[r] ?? ''));
  const rows = c.page === 'moves' ? Math.max(...c.sides.map((s) => s?.values.length ?? 0), 0) : labels.length;
  const table = h('table', 'mm-compare');
  const head = h('tr', '', ...c.sides.map((s, i) => h('th', `side-${i}${c.live === i ? ' is-live' : ''}`, s ? h('span', 'mm-nl', monIcon(d, s.mon), line('lab', s.name)) : '-')));
  head.insertBefore(h('th'), head.children[1]!);
  table.append(head);
  for (let r = 0; r < rows; r++) {
    const label = c.page === 'moves' ? (r === 0 ? labels[0] ?? '' : '') : labels[r]!;
    table.append(h('tr', '', h('td', 'os-num', ...gameText(value(c.sides[0], r))), h('th', '', ...gameText(label)), h('td', 'os-num', ...gameText(value(c.sides[1], r)))));
  }
  const set = c.set.map((label, i) => {
    const b = tapButton(d, `compare:${i}`, gameText(label), `os-btn${c.live === i ? ' primary' : ''}`);
    if (c.live !== i) b.setAttribute('aria-disabled', 'true');
    return b;
  });
  return h('div', 'mm-comparebox', table, h('div', 'mm-nl mm-wrap', set[0]!, tapButton(d, 'compare:page', [icon('right')], 'os-btn icon', S.aria.nextComparePage), set[1]!));
}

const SMALL_DESK = 1200;
/**
 * The box's room by layout (modern.css draws it): the gap between cells, what stands between the box and the party, and
 * what is beside and over and under the cells; `least`: a finger's target.
 */
const WINDOW = { gap: 4, party: 24, beside: 44, around: 250, least: 0 };
const BOX = { desk: WINDOW, tall: WINDOW, side: { gap: 2, party: 10, beside: 20, around: 104, least: 44 }, phone: { gap: 2, party: 10, beside: 20, around: 300, least: 44 } };
/** The cell a party icon's DS px at scale 1 suits: its Pokémon is about half of its 32 px. */
const CELL_PER_ICON = 27;
/** The box's part of a phone's side: seven targets and what is beside them. */
const SIDE_BOX = 352;
const SIDE_FACTS = 140;

/** Square cells as large as there is room for: seven across (the party's column too), six down. */
function cellSize(d: DrawContext, f: Frame): number {
  const b = BOX[f.layout];
  return Math.max(b.least, Math.floor(Math.min((f.main - b.beside - b.party - 5 * b.gap) / 7, (roomOf(d).height - b.around - 5 * b.gap) / 6)));
}

export function modernStorage(d: DrawContext, v: StorageView): HTMLElement {
  // The box wants the width: in a small window its facts go under the stage, as on a tablet, and on a small phone's side
  // it has the screen.
  const { width } = roomOf(d);
  const own = menuLayout(d);
  const layout = own === 'desk' && width < SMALL_DESK ? 'tall' : own === 'side' && width < SIDE_BOX + SIDE_FACTS ? 'phone' : own;
  const f = frameOf(d, { layout, desk: 0.48, tall: 0.56, side: Math.max(0.5, SIDE_BOX / width), info: 340, facts: 460, max: 1100 });
  const phone = f.layout === 'phone';
  // "Deposit in which Box?", "Mark your Pokémon.": the game's lines while it waits for a pick, not a message box.
  const asked = v.message && !v.message.waiting && !v.yesNo ? v.message.text : null;
  const rows = v.marking ? markRows(d, v.marking) : null;
  const window = phone ? null : v.menu ? actions(d, v.menu, asked).onStage() : rows ? promptWindow(rows, asked) : null;
  const sheets = !phone ? [] : v.menu ? actions(d, v.menu, asked).asSheet() : rows ? promptSheet(d, rows, asked) : [];
  // A YES/NO's question belongs to its dialog ("Release this Pokémon?").
  const spoken = v.message?.waiting || v.yesNo ? v.message : null;
  const info = facts(d, v, f);
  const root = screen({
    className: `mm-pc mm-pc-${v.mode}${v.compare ? ' mm-comparing' : ''}`,
    title: v.title,
    tone: 'team',
    icon: 'party',
    frame: f,
    main: [header(d, v), box(d, v)],
    line: asked && !v.menu && !rows ? promptLine(asked) : null,
    foot: [footButton(d, 'close', v.close, false)],
    ...(v.compare ? { info: [compare(d, v.compare)], ...(window ? { stage: [window] } : {}) } : { stage: stage(d, v, f, window), ...(info.length ? { info } : {}) }),
    extras: [...sheets, ...prompts(d, { message: spoken, yesNo: v.yesNo })],
  });
  const cell = cellSize(d, f);
  root.style.setProperty('--cell', `${cell}px`);
  root.style.setProperty('--cell-k', String(Math.round(cell / CELL_PER_ICON)));
  return root;
}
