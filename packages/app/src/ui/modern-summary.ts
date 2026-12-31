/**
 * The Modern summary (modern.ts): the Pokémon on the stage, and its pages. With room (a desk, a tablet) the pages are one
 * sheet, every one a section, in the DS's order down the columns; the open page is the section with the cursor. On a phone
 * there is one page at a time under a pager. The same `SummaryView`, modes and taps as summary.ts: left and right go to
 * the next page, up and down change the Pokémon, A picks a move or ribbon of the open page.
 */
import { cursorMark, genderMark, h, hpBar, icon, scrolls } from '@opensinnoh/ui';
import type { SummaryPageId, SummaryView } from '@opensinnoh/contracts';
import { ICON_ANIM, hpColor } from './art.ts';
import { stop, type DrawContext } from './apps.ts';
import { summaryPicture } from './front-picture.ts';
import { bandScale, fields, footButton, frameOf, gameText, item, line, moveParts, plate, prompts, screen, stageScale, statRows, tapButton, typeMark, type Frame } from './modern.ts';
import { DOT_SCALE, FRONT_PX, marks, statusMark } from './modern-party.ts';
import { baseText, levelMark } from './strings.ts';
import { S } from '../strings/index.ts';

const BAND = { max: 'high', green: 'high', yellow: 'mid', red: 'low' } as const;
/** CONDITION's axes, clockwise from the top as the DS draws them: the ROM's contest words. */
const CONDITIONS = ['ContestCommon_Text_Cool', 'ContestCommon_Text_Beauty', 'ContestCommon_Text_Cute', 'ContestCommon_Text_Smart', 'ContestCommon_Text_Tough'];
/** RIBBONS: four to a row, as the DS's cursor moves (up and down a row are four). */
const RIBBONS_PER_ROW = 4;
/** The sheen's most sparkles (decomp MAX_SHEEN_SPRITES). */
const SHEEN_MAX = 12;

/** A sheet this wide has three columns, a narrower one two. */
const THREE_COLUMNS = 860;

/** The Pokémon on the stage: its picture between the steps to its neighbours, and the plate with what every page shares. */
function hero(d: DrawContext, v: SummaryView, f: Frame, steps: HTMLElement[]): Node[] {
  const m = v.mon;
  const small = f.layout === 'phone' || f.layout === 'side';
  const pic = summaryPicture(d.art, m, small ? 1 : f.layout === 'tall' ? bandScale(d) : stageScale(f, FRONT_PX));
  const ballName = d.registries.items.get(m.ball)?.name;
  const ballArt = d.art.sheet('summary/balls') ? d.art.cells('summary/balls', [m.ball.slice(m.ball.indexOf(':') + 1)], DOT_SCALE) : null;
  const ball = ballArt ? h('span', 'mm-ball', ballArt) : null;
  if (ball && ballName) {
    ball.setAttribute('role', 'img');
    ball.setAttribute('aria-label', ballName);
  }
  const named = m.gender === 'none' || /[♂♀㊚㊛]/.test(m.name) ? null : genderMark(m.gender);
  const star = m.shiny && !m.egg ? icon('star', 16, S.aria.shiny) : null;
  const level = m.egg ? null : h('span', 'os-num mm-lv', `${levelMark(d.registries)}${m.level}`);
  // A phone's title bar has the name.
  const facts = plate([ball, small ? null : line('lab', m.name), star, named, level].filter((n) => n !== null), [
    h('div', 'mm-nl mm-wrap', ...v.info.types.map((t) => typeMark(d, t.id, t.name)), statusMark(d, m.status, m.egg), ...pokerusMark(m)),
    marks(d, m.markings),
    fields([m.item], 'mm-helditem'),
  ]);
  return [
    h('span', 'mm-pic', pic ?? d.art.pokemonIcon(m.species, m.form, ICON_ANIM.hpMax, m.egg)),
    steps.length ? h('div', 'mm-monsteps', ...steps) : null,
    // On a phone they alone scroll, when they must: the picture moves over what is around it.
    small ? scrolls(facts) : facts,
  ].filter((n) => n !== null);
}

/** The Pokérus: infected (the DS shows it while there is no status) or cured, in a chip. */
function pokerusMark(m: SummaryView['mon']): HTMLElement[] {
  if (m.pokerus === 'none' || (m.pokerus === 'infected' && m.status !== 'none')) return [];
  const name = m.pokerus === 'cured' ? S.aria.pokerusCured : S.aria.pokerus;
  const chip = h('span', `os-chip mm-pokerus ${m.pokerus}`, ...(m.pokerus === 'cured' ? [icon('check')] : []), 'PKRS');
  chip.setAttribute('role', 'img');
  chip.setAttribute('aria-label', name);
  chip.title = name;
  return [chip];
}

/** The page's name with the previous and next page beside it (the tabs of the DS); one page: the name alone. */
function pager(d: DrawContext, v: SummaryView): HTMLElement {
  const at = v.pages.findIndex((p) => p.id === v.page);
  const title = h('h3', 'mm-pagetitle', ...gameText(v.pages[at]!.label));
  title.setAttribute('aria-live', 'polite');
  if (v.mode !== 'view' || v.pages.length < 2) return h('div', 'mm-pager', title);
  const step = (by: 1 | -1) => {
    const to = v.pages[(at + by + v.pages.length) % v.pages.length]!;
    return tapButton(d, `page:${to.id}`, [icon(by < 0 ? 'left' : 'right')], 'os-btn icon mm-pagestep', (by < 0 ? S.ui.previous : S.ui.next)(S.modern.page));
  };
  return h('div', 'mm-pager', step(-1), title, h('span', 'os-num mm-pagecount', `${at + 1}/${v.pages.length}`), step(1));
}

function info(d: DrawContext, v: SummaryView): Node[] {
  const types = v.info.types.map((t) => typeMark(d, t.id, t.name));
  // The TYPE row has no value: the DS draws its icons there.
  const rows = v.info.fields.map((f) => ({ label: f.label, value: f.value || (types.length ? types : '') }));
  const exp = h('span', 'mm-exp', h('i'));
  (exp.firstChild as HTMLElement).style.width = `${Math.round(v.info.exp * 100)}%`;
  exp.setAttribute('aria-hidden', 'true');
  return [fields(rows), exp, v.info.rename ? tapButton(d, 'rename', gameText(v.info.rename), 'os-btn mm-pagebtn') : null].filter((n): n is HTMLElement => !!n);
}

function skills(d: DrawContext, v: SummaryView): Node[] {
  const s = v.skills;
  const stats = !s.values || s.values.mode === 'stats';
  const hp = stats ? [hpBar(s.hpNow, s.hpMax, BAND[hpColor(s.hpNow, s.hpMax)])] : s.hp.value;
  const rows = [{ label: s.hp.label, value: hp }, ...statRows(s.stats)];
  return [
    fields(rows, 'mm-stats'),
    fields([{ label: s.ability.label, value: s.ability.value }]),
    h('p', 'mm-desc', ...gameText(s.abilityDescription)),
    s.values && !v.mon.egg ? tapButton(d, 'values', gameText(s.values.label), 'os-btn mm-pagebtn') : null,
  ].filter((n): n is HTMLElement => !!n);
}

/** The spider graph (cool, beauty, cute, smart, tough from the top, clockwise), growing from `from` as the DS's does. */
function graph(d: DrawContext, v: SummaryView): SVGSVGElement {
  const k = v.condition;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '-100 -100 200 200');
  svg.setAttribute('class', 'mm-graph');
  const corner = (i: number, r: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))].join(',');
  };
  const poly = (points: string, className: string) => {
    const p = document.createElementNS(ns, 'polygon');
    p.setAttribute('points', points);
    p.setAttribute('class', className);
    svg.append(p);
  };
  poly([0, 1, 2, 3, 4].map((i) => corner(i, 70)).join(' '), 'rim');
  poly([0, 1, 2, 3, 4].map((i) => corner(i, 35)).join(' '), 'mid');
  // Beside the other sections it stands drawn; it grows on its own page and for a Poffin.
  const step = v.page === 'condition' ? k.graph / 4 : 1;
  poly(k.values.map((to, i) => corner(i, 6 + (64 * (k.from[i]! + (to - k.from[i]!) * step)) / 255)).join(' '), 'value');
  const words = CONDITIONS.map((w) => baseText(d.registries, w));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', words.map((w, i) => `${w} ${k.values[i]}`).join(', '));
  return svg;
}

function condition(d: DrawContext, v: SummaryView): Node[] {
  const k = v.condition;
  const words = CONDITIONS.map((w) => baseText(d.registries, w));
  const raised = (i: number) => (k.arrows[i] ? h('span', 'mm-nature up', icon('up', 16, S.modern.raised)) : null);
  const rows = words.map((w, i) => ({ label: [...gameText(w), ...[raised(i)].filter((n): n is HTMLElement => !!n)], value: [h('span', 'os-num', String(k.values[i]))] }));
  const sheen = h('span', 'mm-sheen', ...Array.from({ length: SHEEN_MAX }, (_, i) => h('i', i < k.sheen ? 'on' : '')));
  sheen.setAttribute('role', 'img');
  sheen.setAttribute('aria-label', `${k.sheen}/${SHEEN_MAX}`);
  const out: Node[] = [h('div', 'mm-cond', graph(d, v), fields(rows)), h('div', 'mm-nl', line('lab', k.sheenLabel), sheen)];
  if (k.flavor) out.push(fields([{ label: k.flavor.label, value: k.flavor.text }]));
  if (k.prompt) out.push(stop(d, 'ok', gameText(k.prompt), 'os-btn primary mm-pagebtn', true));
  return out;
}

function moves(d: DrawContext, v: SummaryView): Node[] {
  const m = v.moves;
  const rows: HTMLElement[] = m.rows.map((r, i) => {
    const b = item(d, `move:${i}`, moveParts(d, r), `mm-move${r.isNew ? ' is-new' : ''}${m.swapping === i ? ' is-moving' : ''}${m.forget && m.cursor === i ? ' is-asked' : ''}`, m.cursor === i && !m.forget, m.cursor === i && !!m.forget);
    b.dataset.move = r.move;
    return b;
  });
  // Empty slots (decomp PrintMoveNameAndPP with MOVE_NONE): the name and "--", nothing to pick.
  for (let i = m.rows.length; i < 4; i++) rows.push(h('div', 'mm-move mm-move-empty', h('span'), h('span'), line('lab', m.empty.name), h('span', 'os-num mm-pp', m.empty.pp)));
  const list = h('div', `os-list mm-moves${m.forget ? ' is-asking' : ''}`, ...rows);
  const out: Node[] = [list];
  const dt = m.detail;
  if (dt) {
    out.push(
      h('div', 'mm-movedetail', h('div', 'mm-nl', typeMark(d, dt.category, dt.categoryName), line('lab', dt.categoryName)), fields([dt.power, dt.accuracy]), h('p', 'mm-desc', ...gameText(dt.description))),
    );
  }
  return out;
}

function ribbons(d: DrawContext, v: SummaryView): Node[] {
  const r = v.ribbons;
  const scale = d.compact ? 1 : 2;
  const grid = h(
    'div',
    'mm-ribbons',
    ...r.list.map((x, i) => {
      const art = d.art.cells('summary/ribbons', [x.ribbon], scale);
      const b = stop(d, `ribbon:${i}`, art ? [art] : gameText(x.name.slice(0, 2)), 'mm-ribbon', r.cursor === i);
      b.setAttribute('aria-label', x.name);
      b.title = x.name;
      return b;
    }),
  );
  grid.style.setProperty('--per-row', String(RIBBONS_PER_ROW));
  const out: Node[] = [fields([r.count])];
  if (r.list.length) out.push(scrolls(h('div', 'mm-ribbonbox', grid)));
  if (r.detail) out.push(h('div', 'mm-movedetail', h('div', 'mm-nl', line('lab', r.detail.name), h('span', 'os-num', r.detail.index)), h('p', 'mm-desc', ...gameText(r.detail.description))));
  return out;
}

function page(d: DrawContext, v: SummaryView, id: SummaryPageId): Node[] {
  switch (id) {
    case 'info':
      return info(d, v);
    case 'memo':
      return v.memo.map((p) => h('p', 'mm-desc', ...gameText(p)));
    case 'skills':
      return skills(d, v);
    case 'condition':
      return condition(d, v);
    case 'moves':
      return moves(d, v);
    case 'ribbons':
      return ribbons(d, v);
  }
}

/**
 * What of the view this drawing shows: all but the sheen's frame count, which ticks every frame on CONDITION. Redrawn
 * on it, the page's buttons would be replaced under a finger between press and release.
 */
export const summaryDrawn = (v: SummaryView): SummaryView => ({ ...v, condition: { ...v.condition, sheenFrame: 0 } });

/** Marks the open page's element: with nothing picked in it, it holds the cursor, so the d-pad and A go to the game from it. */
function openPage(v: SummaryView, e: HTMLElement, label: string): HTMLElement {
  const choosing = v.moves.cursor !== null || v.ribbons.cursor !== null;
  e.classList.add('mm-page');
  e.classList.toggle('is-cursor', !choosing && !v.condition.prompt);
  e.tabIndex = 0;
  e.dataset.page = v.page;
  e.setAttribute('role', 'region');
  e.setAttribute('aria-label', label);
  return e;
}

/** The sheet's sections by column, in the DS's page order down the columns; the forget-a-move question needs only the moves and the stats. */
function sheetColumns(v: SummaryView, wide: boolean): SummaryPageId[][] {
  if (v.mode === 'teach') return [['moves'], ['skills']];
  const has = (id: SummaryPageId) => v.pages.some((p) => p.id === id);
  const columns: SummaryPageId[][] = wide ? [['info', 'memo'], ['skills', 'condition'], ['moves', 'ribbons']] : [['info', 'memo', 'skills'], ['condition', 'moves', 'ribbons']];
  return columns.map((c) => c.filter(has)).filter((c) => c.length);
}

/** Every page as a section. A tap in one opens its page first, so what it hits there answers as on that page. */
function sheet(d: DrawContext, v: SummaryView, wide: boolean): HTMLElement {
  const section = (id: SummaryPageId) => {
    const label = v.pages.find((p) => p.id === id)!.label;
    const open = v.page === id;
    const turns = v.mode === 'view' && v.pages.length > 1;
    const name = turns ? h('button', 'mm-sectname', cursorMark(), line('lab', label)) : h('span', 'mm-sectname', line('lab', label));
    if (name instanceof HTMLButtonElement) name.type = 'button';
    const e = h('section', `mm-sect mm-sect-${id}`, h('h3', '', name), ...page(d, v, id));
    if (turns) name.dataset.tap = `page:${id}`;
    if (turns && !open) e.addEventListener('click', () => d.tap(`page:${id}`), { capture: true });
    return open ? openPage(v, e, label) : e;
  };
  const columns = sheetColumns(v, wide);
  const e = scrolls(h('div', 'mm-sheetpages', ...columns.map((c) => h('div', 'mm-sheetcol', ...c.map(section)))));
  e.style.setProperty('--cols', String(columns.length));
  return e;
}

export function modernSummary(d: DrawContext, v: SummaryView): HTMLElement {
  const f = frameOf(d, { desk: 0.7, tall: 1, side: 0.66, info: false, max: 1600 });
  const choosing = v.moves.cursor !== null || v.ribbons.cursor !== null;
  const hint = v.moves.question ? h('p', 'mm-prompt-line mm-question', ...gameText(v.moves.question)) : null;
  const paged = f.layout === 'phone' || f.layout === 'side';
  const main = paged ? [hint ?? pager(d, v), openPage(v, scrolls(h('div', '', ...page(d, v, v.page))), v.pages.find((p) => p.id === v.page)!.label)] : [hint, sheet(d, v, f.main >= THREE_COLUMNS)];
  const steps = (v.mode === 'view' || v.mode === 'feed') && !choosing ? [tapButton(d, 'prev', [icon('up')], 'os-btn icon', S.aria.previousMon), tapButton(d, 'next', [icon('down')], 'os-btn icon', S.aria.nextMon)] : [];
  return screen({
    className: `mm-sum mm-sum-${v.mode}`,
    title: v.mon.name,
    tone: 'team',
    icon: 'party',
    frame: f,
    main: main.filter((n) => n !== null),
    // FORGET and CANCEL for the picked move stand where BACK does: always in view, under its details.
    foot: v.moves.forget
      ? [stop(d, 'yes', gameText(v.moves.forget.yes), 'os-btn big', v.moves.forget.cursor === 0), stop(d, 'no', gameText(v.moves.forget.no), 'os-btn big', v.moves.forget.cursor === 1)]
      : [footButton(d, 'back', S.ui.back, false)],
    stage: hero(d, v, f, steps),
    stageScrolls: true,
    extras: prompts(d, { message: v.message, yesNo: null }),
  });
}
