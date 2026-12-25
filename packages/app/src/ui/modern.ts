/**
 * The Modern menus (Options › DEVICE › MENUS, menu-style.ts): a second drawing of the same app views in OpenSinnoh's
 * own style, the stage: the menu fills the room over the dimmed field, the list in a window, and what is under the cursor
 * large on the open stage beside its facts. Same `data-tap` ids, same cursor, no state: packages/menus runs exactly as it
 * does for the original screens. Art stays the ROM's (sprites and icons); the text is the game's strings in the design
 * system's faces, with ♂ and ♀ drawn as icons.
 *
 * The party and bag a battle opens follow the setting too. The battle screen itself, the field and message boxes outside
 * these screens stay ROM-drawn.
 */
import { cursorMark, h, icon, titleTab, type IconName, type Tone } from '@opensinnoh/ui';
import type { AppMenu, AppMessage, AppYesNo, MonSheetView } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { stop, type DrawContext } from './apps.ts';
import { says } from './letters.ts';
import { plain } from './long-list.ts';
import { baseText } from './strings.ts';
import { S } from '../strings/index.ts';
import './modern.css';

/** A game string for a kit face: one line (the ROM's line breaks are for its windows), ♂ and ♀ as icons. */
export function gameText(s: string): Node[] {
  return s
    .replace(/\s*\n\s*/g, ' ')
    .split(/([♂♀])/)
    .filter(Boolean)
    .map((part) => (part === '♂' ? icon('male', 16, 'male') : part === '♀' ? icon('female', 16, 'female') : document.createTextNode(part)));
}

/**
 * How a menu uses its room (modern.css reads it from `data-layout`):
 * - `desk`: the list, the stage and the facts side by side;
 * - `tall` (a tablet, a narrow window): the list beside the stage, the facts under it;
 * - `side` (a phone on its side): two full-bleed columns;
 * - `phone`: one full-bleed column, details in a dock or on pages, action windows as bottom sheets.
 */
export type MenuLayout = 'desk' | 'tall' | 'side' | 'phone';
export const roomOf = (d: DrawContext): { width: number; height: number } => d.size ?? { width: innerWidth, height: innerHeight };
export function menuLayout(d: DrawContext): MenuLayout {
  const { width, height } = roomOf(d);
  if (width < 400 || (width <= 480 && height >= 480)) return 'phone';
  if (height < 480) return 'side';
  return width >= 1000 && height >= 600 ? 'desk' : 'tall';
}

/** The windows' widths in CSS px, and what they leave for the stage. */
export interface Frame {
  layout: MenuLayout;
  main: number;
  info: number;
  /** The stage's width, and the height its picture may take. */
  stage: { width: number; height: number };
}

/** The gaps modern.css draws with: the room's edge, between windows, the top (the title tab, the HUD's corner) and the plate. */
const EDGE = 24;
const GAP = 16;
const TOP = 60;
const PLATE = 140;
/** What an action window needs under the plate's top edge beyond the plate itself. */
const UNDER = 176;
/** What the picture keeps in a low window, where the facts scroll: two dots a DS px of a front picture. */
const LEAST = 160;
/** A phone's side: a list's row with a whole ten-letter name, its gender and its level. */
const SIDE_LIST = 264;
const clamp = (lo: number, v: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * `desk`, `tall`, `side`: the list's part of the width there, at a desk within `min` and `max`; `info`: the facts' window's
 * width at a desk, or false when nothing stands beside or under the stage; `facts`: its height under a tablet's stage.
 */
export function frameOf(d: DrawContext, o: { layout?: MenuLayout; desk?: number; tall?: number; side?: number; info?: number | false; facts?: number; min?: number; max?: number } = {}): Frame {
  const layout = o.layout ?? menuLayout(d);
  const { width, height } = roomOf(d);
  if (layout === 'desk') {
    const main = Math.round(clamp(o.min ?? 340, width * (o.desk ?? 0.3), o.max ?? 480));
    const facts = o.info === false ? 0 : (o.info ?? Math.round(clamp(352, width * 0.3, 480)));
    return { layout, main, info: facts, stage: { width: width - 2 * EDGE - main - GAP - (facts ? facts + GAP : 0), height: height - TOP - EDGE - PLATE - UNDER } };
  }
  if (layout === 'tall') {
    const main = Math.round((width - 2 * GAP) * (o.tall ?? 0.45));
    const right = width - 3 * GAP - main;
    const free = height - TOP - GAP - PLATE;
    // Facts under the stage take what they need and the picture gets the rest; without any it stands over the middle.
    return { layout, main, info: right, stage: { width: right, height: o.info === false ? Math.min(free / 2, free - UNDER) : Math.max(LEAST, free - (o.facts ?? 456)) } };
  }
  const main = layout === 'side' ? Math.round(Math.max(SIDE_LIST, width * (o.side ?? 0.56))) : width;
  return { layout, main, info: width - main, stage: { width: layout === 'side' ? width - main : width, height } };
}

/** The picture's scale in the band a tablet's summary and Pokédex entry have over their sheet. */
export const bandScale = (d: DrawContext): number => (roomOf(d).height >= 1000 ? 3 : 2);

/** The largest whole scale of a `size`-px picture on the stage. */
export const stageScale = (f: Frame, size: number, max = 7): number => clamp(1, Math.floor(Math.min(f.stage.width / size, f.stage.height / size)), max);

export const line = (className: string, s: string): HTMLElement => h('span', className, ...gameText(s));

/** A cursor stop in a list: the ▶ and its parts. `selected` keeps its look while a window above holds the cursor. */
export function item(d: DrawContext, id: string, parts: Node[], className: string, cursor: boolean, selected = false): HTMLButtonElement {
  const b = stop(d, id, [cursorMark(), ...parts], `os-item ${className}${selected ? ' is-selected' : ''}`, cursor);
  b.tabIndex = cursor ? 0 : -1;
  return b;
}

/** A tap-only button (not a cursor stop): the title tab's arrows, a page's own buttons. */
export function tapButton(d: DrawContext, id: string, content: Node[], className = 'os-btn', label?: string): HTMLButtonElement {
  const b = h('button', className, ...content);
  b.type = 'button';
  b.dataset.tap = id;
  if (label) {
    b.setAttribute('aria-label', label);
    b.title = label;
  }
  b.addEventListener('click', () => d.tap(id));
  return b;
}

/** Marks where a scrolling region goes on (`more-up`, `more-down`: modern.css fades that edge), and lets the app scroll it. */
export function scrolls<T extends HTMLElement>(e: T, mode: '' | 'center' = ''): T {
  e.dataset.scrolls = mode;
  e.classList.add('mm-scroll');
  const edges = () => {
    e.classList.toggle('more-up', e.scrollTop > 1);
    e.classList.toggle('more-down', e.scrollTop + e.clientHeight < e.scrollHeight - 1);
  };
  e.addEventListener('scroll', edges, { passive: true });
  // Its first call comes once the screen is laid out.
  new ResizeObserver(edges).observe(e);
  return e;
}

/** The parts of a screen; `stage` and `info` are what stands under the cursor, none on a phone whose list says it all. */
export interface ScreenParts {
  className: string;
  title: string;
  tone: Tone;
  icon: IconName;
  /** Beside the title. */
  end?: Node[];
  frame: Frame;
  main: Node[];
  /** The screen's line, left of the footer's buttons. */
  line?: Node | null;
  foot: HTMLElement[];
  stage?: Node[];
  info?: Node[];
  /** On a phone a part of the stage scrolls by itself (the summary's plate), not the whole detail. */
  stageScrolls?: true;
  /** Sheets, messages and dialogs over the screen. */
  extras?: Node[];
}

/** The screen: the list's window (its title tab and footer), then the stage and the facts' window. */
export function screen(p: ScreenParts): HTMLElement {
  const { layout } = p.frame;
  const tab = titleTab(p.title, { tone: p.tone, icon: p.icon, end: p.end ?? [], bar: layout === 'phone' || layout === 'side' });
  tab.querySelector('.t')!.replaceChildren(...gameText(p.title));
  const main = h('section', 'os-win mm-win mm-main', plain(tab), h('div', 'mm-left', ...p.main), plain(h('footer', 'os-foot', p.line ?? h('span', 'fill'), ...p.foot)));
  const right = p.stage || p.info ? h('div', 'mm-right', p.stage ? h('div', 'mm-stage', ...p.stage) : null, p.info ? h('section', 'os-win mm-win mm-info', layout === 'side' || layout === 'phone' ? h('div', 'mm-facts', ...p.info) : scrolls(h('div', 'mm-facts', ...p.info))) : null) : null;
  // A phone has the detail in one column over the footer.
  if (right && !p.stageScrolls && (layout === 'side' || layout === 'phone')) scrolls(right);
  const root = h('div', `os mm ${p.className}`, main, right, ...(p.extras ?? []));
  root.dataset.layout = layout;
  root.style.setProperty('--main', `${p.frame.main}px`);
  root.style.setProperty('--info', `${p.frame.info}px`);
  root.setAttribute('aria-label', p.title.replace(/\s*\n\s*/g, ' '));
  return root;
}

/** The screen's line in the footer ("Choose a Pokémon."). */
export const promptLine = (s: string): HTMLElement => h('p', 'mm-prompt-line', ...gameText(s));

/** The plate the picture stands on: the name large, then what belongs to it. `covered`: an action window stands in its place. */
export function plate(name: Node[], rows: (Node | null)[], covered = false): HTMLElement {
  const p = h('div', `os-win mm-win mm-plate${covered ? ' is-covered' : ''}`, h('div', 'mm-nl mm-name', ...name), ...rows);
  p.dataset.frame = 'slim';
  if (covered) p.inert = true;
  return p;
}

/** A label and value list (the summary's fields, the PC's preview): the game's words on both sides. */
export function fields(rows: { label: string | Node[]; value: Node[] | string }[], className = ''): HTMLElement {
  const dl = h('dl', `mm-kv ${className}`.trim());
  for (const r of rows) dl.append(h('dt', '', ...(typeof r.label === 'string' ? gameText(r.label) : r.label)), h('dd', '', ...(typeof r.value === 'string' ? gameText(r.value) : r.value)));
  return dl;
}

/** A type (or a move's category) as the ROM draws it, named for a screen reader; the name in a chip without the art. */
export function typeMark(d: DrawContext, type: Id | 'physical' | 'special' | 'status', name: string, scale = TYPE_SCALE): HTMLElement {
  const art = d.art.typeIcon(type, scale);
  const e = art ? h('span', 'mm-type', art) : h('span', 'os-chip mm-type', ...gameText(name));
  e.setAttribute('role', 'img');
  e.setAttribute('aria-label', name);
  e.title = name;
  return e;
}
/** The ROM's type icons (32 × 16) at a whole scale. */
const TYPE_SCALE = 2;

/** A footer button (CANCEL, CONFIRM) as a cursor stop. */
export function footButton(d: DrawContext, id: string, label: string, cursor: boolean, primary = false, withIcon = true): HTMLButtonElement {
  return stop(d, id, [...(withIcon ? [icon('back')] : []), ...gameText(label)], `os-btn big${primary ? ' primary' : ''}`, cursor);
}

function actionRows(d: DrawContext, menu: AppMenu): HTMLElement[] {
  return menu.entries.map((e, i) => item(d, `menu:${i}`, [line('lab', e.label), ...(e.right ? [line('os-num', e.right)] : [])], 'mm-action', i === menu.cursor));
}

/** The action window: `rows` under their line, on the stage in the plate's place (a phone's: a bottom sheet, `promptSheet`). */
export function promptWindow(rows: HTMLElement[], prompt: string | null): HTMLElement {
  const list = scrolls(h('div', 'os-list mm-actions', ...rows));
  const win = h('div', 'os-win mm-win mm-prompt', prompt ? promptLine(prompt) : null, list);
  win.setAttribute('role', 'menu');
  return win;
}

/** The game's action window (USE, GIVE, …), on the stage or as a sheet. */
export const actions = (d: DrawContext, menu: AppMenu, prompt: string | null) => ({
  onStage: () => promptWindow(actionRows(d, menu), prompt),
  asSheet: () => promptSheet(d, actionRows(d, menu), prompt),
});

/** A window of cursor rows as a bottom sheet (a tap outside is B). */
export function promptSheet(d: DrawContext, rows: HTMLElement[], prompt: string | null): HTMLElement[] {
  const scrim = h('div', 'os-sheet-scrim');
  scrim.addEventListener('click', () => d.tap('back'));
  const sheet = h('div', 'os-sheet mm-sheet mm-prompt', prompt ? promptLine(prompt) : null, scrolls(h('div', 'os-list mm-actions', ...rows)));
  sheet.setAttribute('role', 'menu');
  return [scrim, sheet];
}

/** Something is held: the bag, or the letter as the party draws Mail (party.ts), named. */
export function heldMark(d: DrawContext, id: Id): HTMLElement {
  const rec = d.registries.items.get(id);
  return h('span', 'mm-held', rec?.pocket === 'mail' ? icon('mail', 16, rec.name) : icon('bag', 16, S.modern.heldItem));
}

/** The nature's mark beside a stat's name. */
export const natureMark = (n: 'up' | 'down' | null): HTMLElement | null => (n ? h('span', `mm-nature ${n}`, icon(n, 16, n === 'up' ? S.modern.natureUp : S.modern.natureDown)) : null);

/** The stats as rows, the nature's marks beside their names. */
export const statRows = (stats: MonSheetView['stats']) => stats.map((s) => ({ label: [...gameText(s.label), ...[natureMark(s.nature)].filter((n) => n !== null)], value: [h('span', 'os-num', s.value)] }));

/** A move's parts: its type as the ROM draws it, its name, its PP. */
export function moveParts(d: DrawContext, m: { name: string; type: Id; pp: string }): Node[] {
  return [typeMark(d, m.type, d.registries.types.get(m.type)?.name ?? ''), line('lab', m.name), h('span', 'mm-pp', h('span', 'mm-pplab', baseText(d.registries, 'PokemonSummary_Text_LabelPp')), h('span', 'os-num', m.pp))];
}

/** A Pokémon's facts beside a list: its stats, ability, held item (`item`: its picture) and moves. */
export function sheetFacts(d: DrawContext, s: MonSheetView, item: Id | null): Node[] {
  const moves = h('ul', 'mm-factmoves', ...s.moves.map((m) => h('li', 'mm-factmove', ...moveParts(d, m))));
  return [
    h('div', 'mm-fact', fields(statRows(s.stats), 'mm-stats')),
    h('div', 'mm-fact', fields([s.ability]), h('p', 'mm-desc', ...gameText(s.abilityDescription))),
    h('div', 'mm-fact mm-factitem', fields([{ label: s.item.label, value: [...(item ? [d.art.itemIcon(item)] : []), ...gameText(s.item.value)] }])),
    h('div', 'mm-fact', moves),
  ];
}

/**
 * The game's message (bottom box) or question (a dialog, on the model's cursor), its answers' room kept while the question
 * prints. `extra`: the bag's toss count.
 */
export function prompts(d: DrawContext, v: { message: AppMessage | null; yesNo: AppYesNo | null }, extra?: HTMLElement): HTMLElement[] {
  if (v.yesNo || extra || v.message?.asks) {
    const acts = v.yesNo ? [stop(d, 'yes', gameText(v.yesNo.yes), 'os-btn', v.yesNo.cursor === 0), stop(d, 'no', gameText(v.yesNo.no), 'os-btn', v.yesNo.cursor === 1)] : [];
    const dlg = h('div', 'os-win mm-win os-dlg', v.message ? says(h('h3', '', ...gameText(v.message.text)), v.message.text) : null, extra ?? null, acts.length || v.message?.asks ? h('div', 'acts', ...acts) : null);
    dlg.setAttribute('role', 'alertdialog');
    if (v.message?.asks) {
      // The question has the focus until its answers do.
      dlg.tabIndex = 0;
      dlg.dataset.tap = 'next';
      dlg.setAttribute('aria-label', v.message.text.replace(/\n/g, ' '));
    }
    return [h('div', 'os-layer', dlg)];
  }
  if (!v.message) return [];
  const text = says(h('span', 'mm-msgtext', ...gameText(v.message.text)), v.message.text);
  if (!v.message.waiting) {
    const box = h('div', 'os-win mm-win mm-msg', text);
    box.dataset.frame = 'slim';
    box.setAttribute('aria-live', 'polite');
    return [h('div', 'os-layer mm-msglayer', box)];
  }
  const box = stop(d, 'next', [text, ...(v.message.arrow ? [h('span', 'mm-next', icon('down'))] : [])], 'os-win mm-win mm-msg', true);
  box.dataset.frame = 'slim';
  box.setAttribute('aria-live', 'polite');
  const layer = h('div', 'os-layer mm-msglayer', box);
  layer.addEventListener('click', (e) => e.target === layer && d.tap('next'));
  return [layer];
}
