/**
 * The Modern bag (modern.ts): the pockets as a rail beside the pocket's items, and the item under the cursor large on the
 * stage by the player's open bag (the ROM's), over its name and description, with its action window below (a sheet on
 * phones, where the dock is the description). The same `BagView`, modes and taps as bag.ts.
 */
import { h, icon, rail, scrolls, type IconName } from '@opensinnoh/ui';
import type { AppMenu, BagMove, BagView } from '@opensinnoh/contracts';
import { stop, type DrawContext } from './apps.ts';
import { longList, plain, type LongRow } from './long-list.ts';
import { actions, fields, footButton, frameOf, gameText, item, line, plate, promptLine, prompts, screen, stageScale, tapButton, typeMark, type Frame } from './modern.ts';
import { animCell } from './sprites.ts';
import { swipeTabs } from './swipe.ts';
import { S } from '../strings/index.ts';

/** By the DS pocket type (`BagView.pocketTypes`). */
const POCKET_ICONS: IconName[] = ['bag', 'heart', 'ball', 'disc', 'berry', 'mail', 'spark', 'key'];
/** The battle bag's pockets by place: HP/PP RESTORE and STATUS HEALERS are both the medicine pocket's. */
const BATTLE_ICONS: IconName[] = ['heart', 'cure', 'ball', 'spark'];

function pockets(d: DrawContext, v: BagView): HTMLElement {
  const r = rail(v.pockets.map((label, i) => ({ label, icon: v.mode === 'battle' ? BATTLE_ICONS[i]! : POCKET_ICONS[v.pocketTypes[i]!]! })), v.pocket, { label: S.modern.pockets, onPick: (i) => d.tap(`pocket:${i}`) });
  r.querySelectorAll<HTMLElement>('[role="tab"]').forEach((t, i) => (t.dataset.tap = `pocket:${i}`));
  return r;
}

function row(d: DrawContext, v: BagView, i: number, phone: boolean): LongRow {
  const r = v.rows[i]!;
  const moving = v.moving ?? null;
  // While an item moves, the cursor is the line before the row it would go before (after the last: the list's end).
  const drop = moving === null ? '' : v.cursor === i ? ' mm-drop' : v.cursor === v.rows.length && i === v.rows.length - 1 ? ' mm-drop-end' : '';
  const cursor = drop ? true : v.cursor === i && !v.menu;
  const selected = moving === null ? v.cursor === i : moving === i;
  return { key: JSON.stringify(r), mark: JSON.stringify([drop, cursor, selected]), make: () => itemRow(d, r, i, phone, `mm-bagrow${drop}`, cursor, selected) };
}

function itemRow(d: DrawContext, r: BagView['rows'][number], i: number, phone: boolean, className: string, cursor: boolean, selected: boolean): HTMLElement {
  // A machine's label has its number; a berry's stands before its name (on the plate where there is one).
  const name = phone && r.numbered?.kind === 'berry' ? h('span', 'mm-nl', h('span', 'os-num mm-no', r.numbered.number), line('lab', r.label)) : line('lab', r.label);
  const b = item(
    d,
    `row:${i}`,
    [d.art.itemIcon(r.item), name, r.registered ? h('span', 'mm-reg', icon('star', 16, S.modern.registered)) : h('span'), r.count ? h('span', 'os-num', r.count) : h('span')],
    className,
    cursor,
    selected,
  );
  b.dataset.item = r.item;
  return b;
}

const desc = (d: DrawContext, v: BagView) => (v.move ? moveData(d, v.move) : h('p', 'mm-desc', ...gameText(v.description)));

/** The machine's move while its actions are open, in the description's place. */
const moveData = (d: DrawContext, m: BagMove) => h('div', 'mm-machine', h('div', 'mm-nl', typeMark(d, m.type.id, m.type.name), typeMark(d, m.category.id, m.category.name)), fields([m.pp, m.power, m.accuracy]));

/** The item's name, with a berry's number before it and the count after. */
const nameParts = (r: BagView['rows'][number]) => [...(r.numbered?.kind === 'berry' ? [h('span', 'os-num mm-no', r.numbered.number)] : []), line('lab', r.label), ...(r.count ? [h('span', 'os-num mm-lv', r.count)] : [])];

function stage(d: DrawContext, v: BagView, f: Frame): Node[] {
  const r = v.rows[v.moving ?? v.cursor];
  const menu = v.menu ? actions(d, v.menu, null).onStage() : null;
  const poffins = v.poffins ? h('p', 'mm-prompt-line', ...gameText(`${v.poffins.label} ${v.poffins.value}`)) : null;
  const out: Node[] = [bagPicture(d, v, f)];
  if (r) out.push(plate(nameParts(r), [desc(d, v), poffins]));
  else if (poffins) out.push(plate([line('lab', v.pockets[v.pocket]!)], [poffins]));
  // A phone's side shows the actions in the plate's place.
  if (menu && v.move && f.layout === 'side') menu.prepend(moveData(d, v.move));
  if (menu) out.push(menu);
  return out;
}

/** A phone's actions under the item they are for, a machine's move over them (its dock is under the sheet). */
function actionSheet(d: DrawContext, v: BagView, menu: AppMenu): HTMLElement[] {
  const [scrim, sheet] = actions(d, menu, null).asSheet() as [HTMLElement, HTMLElement];
  sheet.prepend(h('div', 'mm-nl mm-name', ...nameParts(v.rows[v.cursor]!)), ...(v.move ? [moveData(d, v.move)] : []));
  return [scrim, sheet];
}

/** The player's bag, open at the pocket (`bag/bag_<gender>`, as the DS shows it), with the item in front of it. */
function bagPicture(d: DrawContext, v: BagView, f: Frame): HTMLElement {
  const sheet = `bag/bag_${d.gender ?? 'male'}`;
  const cell = animCell(d, sheet, v.pocketTypes[v.pocket]!);
  const r = v.rows[v.moving ?? v.cursor];
  const scale = f.layout === 'side' ? 1 : stageScale(f, BAG_PX, 4);
  const icon = r ? d.art.itemIcon(r.item, true) : null;
  const pic = h('span', 'mm-pic mm-bagpic', cell === null ? null : d.art.cells(sheet, [cell], scale), icon);
  pic.style.setProperty('--k', String(scale));
  return pic;
}
/** The bag picture's side in DS px. */
const BAG_PX = 96;

/** TOSS: how many. The game's arrows (±1, ±10) and OK. */
function quantity(d: DrawContext, count: string): HTMLElement {
  const step = (id: string, label: string, text: string) => {
    const b = stop(d, id, gameText(text), 'os-btn', false);
    b.setAttribute('aria-label', label);
    return b;
  };
  return h('div', 'mm-qty', step('qty:-10', S.aria.tenFewer, '-10'), step('qty:-1', S.aria.oneFewer, '-1'), stop(d, 'ok', [h('span', 'os-num', count)], 'os-btn primary', true), step('qty:+1', S.aria.oneMore, '+1'), step('qty:+10', S.aria.tenMore, '+10'));
}

export function modernBag(d: DrawContext, v: BagView): HTMLElement {
  // `min` and `tall`: room for the widest rail and the longest name (a TM's) with its count.
  const f = frameOf(d, { desk: 0.42, tall: 0.67, side: 0.6, info: false, min: 552, max: 800 });
  const phone = f.layout === 'phone';
  const rows = v.rows.map((_, i) => row(d, v, i, phone));
  const moving = v.moving !== undefined;
  const list = longList(scrolls(h('div', 'os-list mm-list')), rows.length ? rows : [{ key: '', make: () => h('p', 'mm-empty', S.modern.emptyPocket) }]);
  list.dataset.keeps = `${v.mode} ${v.pocketTypes[v.pocket]}`;
  const root = screen({
    className: `mm-bag mm-${v.mode}`,
    title: v.title,
    tone: 'items',
    icon: 'bag',
    // The rail shows icons alone where there is no room: the pocket's name stands in the title bar.
    end: phone || f.layout === 'side' ? [line('mm-pocket', v.pockets[v.pocket]!)] : [],
    frame: f,
    main: [plain(pockets(d, v)), list],
    line: moving && v.message ? promptLine(v.message.text) : null,
    foot: [
      // SELECT for a finger or a mouse; moving, a tapped row is the place and the button lets go.
      ...(v.canMove && !moving ? [tapButton(d, 'move', [icon('sort'), ...gameText(S.modern.move)], 'os-btn big')] : []),
      footButton(d, 'cancel', moving ? S.modern.cancelMove : v.cancel, v.cursor === v.rows.length && !v.menu && !moving),
    ],
    stage: phone ? [h('p', 'mm-desc', ...gameText(v.description))] : stage(d, v, f),
    extras: [...(v.menu && phone ? actionSheet(d, v, v.menu) : []), ...prompts(d, moving ? { ...v, message: null } : v, v.quantity ? quantity(d, v.quantity.count) : undefined)],
  });
  swipeTabs(root);
  return root;
}
