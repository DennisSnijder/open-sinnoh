/**
 * The Modern Pokédex (modern.ts). The list: every row of the view (number, name, the caught mark), the cursor's row
 * kept in the middle as the DS's wheel keeps it, and the species under it on the stage (tap it, or the row again, to open
 * it) over its entry's facts. An entry: the Pokémon on the stage, its page in the window under its tabs (a pager on
 * a phone); AREA, CRY and SIZE are the DS's own screens (dex.ts `dexPageBoard`) in the window, as large as fits. The
 * search: a row per filter, ◀ value ▶. The same `PokedexView`, taps and keys as dex.ts.
 */
import { h, icon, scrolls } from '@opensinnoh/ui';
import type { PokedexEntryView, PokedexFacts, PokedexListView, PokedexSearchView, PokedexView } from '@opensinnoh/contracts';
import { ICON_ANIM } from './art.ts';
import { stop, type DrawContext } from './apps.ts';
import { longList, type LongRow } from './long-list.ts';
import { CRY_SHORT, dexPageBoard, pageSize, tapAnywhere, type PageSize } from './dex.ts';
import { bandScale, fields, footButton, frameOf, gameText, item, line, plate, roomOf, screen, stageScale, tapButton, typeMark, type Frame } from './modern.ts';
import { DOT_SCALE, FRONT_PX } from './modern-party.ts';
import { animCell } from './sprites.ts';
import { S } from '../strings/index.ts';

/** The caught mark (`pokedex/body_shapes` animation 1, a ball) at a whole scale; null without the art. */
function caughtMark(d: DrawContext, scale = DOT_SCALE): HTMLElement | null {
  const cell = animCell(d, 'pokedex/body_shapes', 1);
  if (cell === null) return null;
  const mark = h('span', 'mm-caught', d.art.cells('pokedex/body_shapes', [cell], scale)!);
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}

/** A species' front picture, or the DS's unseen picture for an unseen row. */
function picture(d: DrawContext, species: PokedexListView['rows'][number]['species'], form: number, female: boolean, scale: number, shiny = false): HTMLElement {
  if (!species) return h('span', 'mm-pic', d.art.cells('pokedex/unseen_icon', [0], scale) ?? h('span'));
  return h('span', 'mm-pic', d.art.pokemonFront(species, form, shiny, female, scale, false) ?? d.art.pokemonIcon(species, form, ICON_ANIM.hpMax, false));
}

/** The stage's picture scale; a phone's band has room for one and a half (whole device pixels: art.ts rounds). */
const picScale = (f: Frame) => (f.layout === 'phone' ? 1.5 : f.layout === 'side' ? 1 : stageScale(f, FRONT_PX));

const typeMarks = (d: DrawContext, types: PokedexFacts['types']) => (types.length ? h('div', 'mm-nl mm-wrap', ...types.map((t) => typeMark(d, t, d.registries.types.get(t)?.name ?? ''))) : null);

/** The footprint (16 × 16), two dots a DS px: its shape masks the theme's ink. */
function footprint(d: DrawContext, ref: NonNullable<PokedexFacts['footprint']>): HTMLElement {
  const print = h('span', 'mm-foot');
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  print.setAttribute('aria-hidden', 'true');
  print.style.visibility = 'hidden';
  void d.art.image(ref).then((img) => {
    c.getContext('2d')!.drawImage(img, 0, 0);
    print.style.maskImage = `url(${c.toDataURL()})`;
    print.style.visibility = '';
  });
  return print;
}

/** The INFO page's facts under the name: height, weight and the footprint, then the text. */
const infoFacts = (d: DrawContext, x: PokedexFacts): Node[] =>
  [h('div', 'mm-nl mm-dexsize', fields([x.height, x.weight]), x.footprint ? footprint(d, x.footprint) : null), x.description ? h('p', 'mm-desc mm-dextext', ...gameText(x.description)) : null].filter((n) => n !== null);

function list(d: DrawContext, v: PokedexListView): HTMLElement {
  const row = (r: PokedexListView['rows'][number], i: number): HTMLElement => {
    const b = item(d, `row:${i}`, [h('span', 'os-num mm-dexno', r.number), line(`lab${r.species ? '' : ' off'}`, r.name), r.caught ? (caughtMark(d, 1) ?? h('span')) : h('span')], 'mm-dexrow', i === v.cursor);
    if (r.species) b.dataset.species = r.species;
    return b;
  };
  const rows = v.rows.map((r, i): LongRow => ({ key: JSON.stringify(r), mark: String(i === v.cursor), make: () => row(r, i) }));
  // The DS's wheel keeps the cursor's row in the middle (focus.ts scrollToCursor).
  const l = longList(scrolls(h('div', 'os-list mm-list mm-dexlist'), 'center'), rows);
  l.setAttribute('role', 'group');
  l.setAttribute('aria-label', v.title);
  return l;
}

function drawList(d: DrawContext, v: PokedexListView): HTMLElement {
  const f = frameOf(d, { tall: 0.5, info: false, min: 400, max: 480 });
  const counts = v.counts.map((c) => h('span', 'os-num mm-count', ...gameText(`${c.label} ${c.value}`)));
  const one = (s: string) => h('span', 'mm-actlab', ...gameText(s.replace(/\s*\n\s*/g, ' ')));
  const buttons = [v.searchLabel ? tapButton(d, 'search', [icon('search'), one(v.searchLabel)]) : null, v.switchLabel ? tapButton(d, 'switch', [icon('sort'), one(v.switchLabel)]) : null].filter((n) => n !== null);
  const r = v.rows[v.cursor];
  // The title bar of a phone's side is half as wide: the counts stand under the species.
  const under = f.layout === 'side' ? [h('div', 'mm-dexcounts', fields(v.counts))] : [];
  const pic = r ? picture(d, r.species, r.form, false, picScale(f)) : null;
  return screen({
    className: `mm-dex mm-dex-list${v.national ? ' national' : ''}`,
    title: v.title,
    tone: 'world',
    icon: 'dex',
    end: f.layout === 'side' ? [] : counts,
    frame: f,
    main: [list(d, v)],
    foot: [...buttons, footButton(d, 'quit', v.quitLabel, false)],
    stage: r && pic ? [r.species ? tapButton(d, 'open', [pic], 'mm-dexopen', r.name) : pic, plate([h('span', 'os-num mm-lv', r.number), line('lab', r.name), r.caught ? caughtMark(d, f.layout === 'desk' || f.layout === 'tall' ? DOT_SCALE : 1) : null].filter((n) => n !== null), v.facts ? [line('mm-species', v.facts.category), typeMarks(d, v.facts.types), ...(f.layout === 'phone' ? [] : infoFacts(d, v.facts))] : []), ...under] : under,
  });
}

/** An entry's open pages as tabs: the DS's, in its order. */
function pageTabs(d: DrawContext, v: PokedexEntryView): HTMLElement {
  const strip = h('div', 'mm-tabs', ...v.pages.flatMap((p, i) => {
    if (!p.enabled) return [];
    const b = tapButton(d, `page:${i}`, gameText(p.label), 'mm-tab');
    if (p.id === v.page) b.setAttribute('aria-current', 'page');
    return [b];
  }));
  return strip;
}

/** The pager over an entry's pages: the enabled ones, in order (the DS's tabs). */
function pager(d: DrawContext, v: PokedexEntryView): HTMLElement {
  const at = v.pages.findIndex((p) => p.id === v.page);
  const enabled = v.pages.map((p, i) => (p.enabled ? i : -1)).filter((i) => i >= 0);
  const title = h('h3', 'mm-pagetitle', ...gameText(v.pages[at]!.label));
  title.setAttribute('aria-live', 'polite');
  if (enabled.length < 2) return h('div', 'mm-pager', title);
  const k = enabled.indexOf(at);
  const step = (by: 1 | -1) => tapButton(d, `page:${enabled[(k + by + enabled.length) % enabled.length]}`, [icon(by < 0 ? 'left' : 'right')], 'os-btn icon mm-pagestep', (by < 0 ? S.ui.previous : S.ui.next)(S.modern.page));
  return h('div', 'mm-pager', step(-1), title, h('span', 'os-num mm-pagecount', `${k + 1}/${enabled.length}`), step(1));
}

/** What stands around a page's DS screen, by layout (modern.css): beside it, and over and under it. */
const AROUND = { desk: [44, 240], tall: [44, 220], side: [4, 96], phone: [0, 284] } as const;

/** What a page's DS screen takes (the cry page's with its machine), and the largest scale in whole device pixels it fits at. */
function boardFit(d: DrawContext, f: Frame, v: PokedexEntryView): { unit: number; size: PageSize } {
  const room = roomOf(d);
  const [x, y] = AROUND[f.layout];
  const dpr = devicePixelRatio || 1;
  const band = f.layout === 'tall' ? FRONT_PX * bandScale(d) : 0;
  const space = { width: f.main - x, height: room.height - band - y };
  const fit = (size: PageSize) => ({ unit: Math.max(1, Math.floor(Math.min(space.width / size.width, space.height / size.height) * dpr) / dpr), size });
  const whole = fit(pageSize(v, space));
  // Under twice its size the machine is small to press: the page then leaves off the picture, which the stage has too, and the meter.
  const short = v.cry && whole.unit < 2 ? fit(CRY_SHORT) : whole;
  return short.unit > whole.unit ? short : whole;
}

function entryPage(d: DrawContext, v: PokedexEntryView, f: Frame): Node[] {
  if (v.page === 'info') return infoFacts(d, v);
  const { unit, size } = boardFit(d, f, v);
  const page = h('div', 'mm-dexboard', dexPageBoard(d, v, unit, size));
  // Every form at hand too, where the DS's button steps through them (Unown has 28).
  if (!v.forms || v.forms.list.length < 3) return [page];
  const picks = v.forms.list.map((o, i) => {
    const b = tapButton(d, `form:${i}`, gameText(o.label), 'os-btn');
    b.setAttribute('aria-pressed', String(i === v.forms!.cursor));
    return b;
  });
  return [page, h('div', 'mm-forms', ...picks)];
}

function drawEntry(d: DrawContext, v: PokedexEntryView): HTMLElement {
  const f = frameOf(d, { desk: 0.64, tall: 1, side: 0.68, info: false, max: 1400 });
  const paged = f.layout === 'phone' || f.layout === 'side';
  const sel = v.forms?.list[v.forms.cursor];
  const steps = [tapButton(d, 'prev', [icon('up')], 'os-btn icon', S.aria.previous), tapButton(d, 'next', [icon('down')], 'os-btn icon', S.aria.next)];
  const scale = paged ? 1 : f.layout === 'tall' ? bandScale(d) : stageScale(f, FRONT_PX);
  const body = scrolls(h('div', 'mm-page is-cursor', ...entryPage(d, v, f)));
  body.tabIndex = 0;
  body.dataset.page = v.page;
  body.setAttribute('role', 'region');
  body.setAttribute('aria-label', v.pages.find((p) => p.id === v.page)!.label);
  const pic = picture(d, v.species, sel?.form ?? v.form, sel?.female ?? v.female, scale, v.registered?.shiny);
  const label = v.registered?.label ?? null;
  if (v.registered) pic.dataset.caught = '';
  const root = screen({
    className: 'mm-dex mm-sum mm-dex-entry',
    title: `${v.number} ${v.name}`,
    tone: 'world',
    icon: 'dex',
    frame: f,
    // A new catch's entry has no other pages and no other species: the banner's line over the page, and a tap goes on.
    main: v.registered ? [label === null ? h('span') : h('h3', 'mm-pagetitle mm-registered', ...gameText(label)), body] : [paged ? pager(d, v) : pageTabs(d, v), body],
    foot: v.registered ? [] : [footButton(d, 'back', S.ui.back, false)],
    stage: [
      pic,
      ...(v.registered ? [] : [h('div', 'mm-monsteps', ...steps)]),
      // A phone's title bar has the number and the name.
      paged
        ? plate([line('mm-species', v.category), v.caught ? caughtMark(d, 1) : null].filter((n) => n !== null), [typeMarks(d, v.types)])
        : plate([h('span', 'os-num mm-lv', v.number), line('lab', v.name), v.caught ? caughtMark(d) : null].filter((n) => n !== null), [line('mm-species', v.category), typeMarks(d, v.types)]),
    ],
  });
  return v.registered ? tapAnywhere(d, root) : root;
}

function drawSearch(d: DrawContext, v: PokedexSearchView): HTMLElement {
  const rows = v.rows.map((r, i) => {
    const n = r.options.length;
    const k = r.value;
    const type = (r.id === 'type1' || r.id === 'type2') && k > 0 ? v.types[k] : null;
    const shapeCell = r.id === 'shape' && k > 0 ? d.art.sheet('pokedex/shapes')?.names?.indexOf(`shape_${v.shapes[k]}`) : undefined;
    const shape = shapeCell !== undefined && shapeCell >= 0 ? d.art.cells('pokedex/shapes', [shapeCell], DOT_SCALE) : null;
    const value = type ? typeMark(d, type, d.registries.types.get(type)?.name ?? r.options[k]!) : shape ? h('span', 'mm-shape', shape) : line('lab', r.options[k]!);
    if (shape) {
      value.setAttribute('role', 'img');
      value.setAttribute('aria-label', S.aria.bodyShape(v.shapes[k]! + 1));
    }
    const arrow = (by: -1 | 1) => tapButton(d, `${r.id}:${(k + by + n) % n}`, [icon(by < 0 ? 'left' : 'right')], 'os-btn icon mm-pagestep', by < 0 ? S.aria.previousOption : S.aria.nextOption);
    const row = h('div', `os-item mm-searchrow${i === v.cursor ? ' is-cursor' : ''}`, h('span', 'cur', icon('cursor')), line('lab', r.label), h('span', 'mm-searchvalue', arrow(-1), h('span', 'mm-searchchoice', value), arrow(1)));
    row.dataset.row = r.id;
    // The cursor's row holds the focus, so Space is the game's A (it steps to the next row).
    if (i === v.cursor) row.tabIndex = 0;
    return row;
  });
  const ok = stop(d, 'ok', gameText(v.ok), 'os-btn primary big', v.cursor === v.rows.length);
  const list = h('div', 'os-list mm-search', ...rows);
  return screen({
    className: 'mm-dex mm-dex-search',
    title: v.title,
    tone: 'world',
    icon: 'search',
    frame: frameOf(d, { desk: 0.5, tall: 1, side: 1, info: false, max: 720 }),
    main: [scrolls(list), h('p', 'mm-desc mm-searchhelp', ...gameText(v.message ?? v.description))],
    foot: [ok, footButton(d, 'back', S.ui.back, false)],
  });
}

/** What of the list view this drawing shows: all but the wheel's position between rows (it moves every frame). */
export const dexDrawn = (v: PokedexView): PokedexView => (v.screen === 'list' ? { ...v, scrollPosition: 0 } : v);

export function modernDex(d: DrawContext, v: PokedexView): HTMLElement {
  if (v.screen === 'list') return drawList(d, v);
  return v.screen === 'entry' ? drawEntry(d, v) : drawSearch(d, v);
}
