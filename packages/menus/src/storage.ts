/**
 * The PC boxes (decomp applications/pc_boxes), one mode per Storage System entry (enum BoxMode):
 * - `withdraw`: the box grid; a Pokémon's menu WITHDRAW / SUMMARY / CANCEL.
 * - `deposit`: the party column; STORE / SUMMARY / CANCEL, then "Deposit in which Box?" on the header.
 * - `move`: the grid and the party; MOVE picks a Pokémon up, and A on another slot then has PLACE or SHIFT first in the
 *   same menu (ours: a tap puts it down at once, B puts it back); its menu also has ITEM (give one from the Bag, or take
 *   the held one off), WITHDRAW or STORE. Several of a box go together (decomp BoxAppMan_MultiSelectAction): the quick
 *   cursor's A held over a Pokémon, or a drag, stretches a rectangle, and letting go picks up what is in it.
 * - `items`: held items; A opens GIVE, SWITCH or TAKE, BAG, INFO; the item in hand goes to a tapped Pokémon at once; B
 *   offers to put it in the Bag.
 * - `compare`: the grid and the party; the compare panel shows the Pokémon under the cursor on its live
 *   side and the one SET ON the other (decomp CompareModeHelper); its menu SET ON LEFT/RIGHT, WITHDRAW or
 *   STORE, MARK, CANCEL.
 * A Pokémon's menu also has MARK (the markings window) and, outside compare mode, RELEASE (decomp
 * BoxAppMan_ReleaseMonAction: the refusals, "Release this Pokémon?" on NO, then released or came back).
 * The header (the box name) switches boxes with left/right (and L/R anywhere); A on it opens the box
 * menu: JUMP (the box list, STORE's too), WALLPAPER (theme, then wallpaper), NAME (the naming screen), CANCEL; compare
 * mode's has JUMP and CANCEL. Y switches the quick cursor: A then runs a menu's first entry at once. X (the DS's touch
 * dial) opens the markings filter, except with the items and in compare mode: a Pokémon without them all is drawn faint.
 * B asks "Continue Box operations?", CLOSE BOX "Exit from the Box?".
 */
import { isShiny, monGender, PARTY_SIZE, type Button, type Id, type Pokemon } from '@opensinnoh/core';
import { BOX_SIZE, dexOf, type AppMenu, type BoxListView, type BoxMonView, type InputFrame, type StorageCompare, type StorageCompareSide, type StorageMode, type StorageView } from '@opensinnoh/contracts';
import {
  availableWallpapers,
  canHold,
  BOX_NAME_MAX,
  boxCount,
  deposit,
  depositRefusal,
  firstFreeSlot,
  giveFromBag,
  giveItemTo,
  isMail,
  isSpecies,
  moveGroup,
  holdsStationery,
  monAt,
  moveMon,
  releaseMon,
  releaseRefusal,
  releaseReturns,
  renameBox,
  setMarkings,
  setWallpaper,
  stowItem,
  takeItemFrom,
  takenOut,
  withdraw,
  type MonPlace,
  type ReleaseRefusal,
  type StorageRefusal,
} from '@opensinnoh/services';
import { bagScreen } from './bag.ts';
import { INSTANT, menuDialog, menuSe, type MenuContext } from './context.ts';
import { mailText } from './mail.ts';
import { monSheet } from './mon-sheet.ts';
import { namingScreen } from './naming.ts';
import { monName } from './party.ts';
import { tapIndex, type Screen, type Step } from './stack.ts';
import type { MenuKey } from './strings.ts';
import { summaryScreen } from './summary.ts';

type Input = { button: Button } | { tap: string };
const COLUMNS = 6;
const storageText = (n: number) => `pl_msg_00000018_${String(n).padStart(5, '0')}`;
/** Storage system bank messages read by number: the box and Pokémon menus (24–27, 58–77) and the themes and wallpapers (28–57). */
export const STORAGE_MESSAGES = Array.from({ length: 54 }, (_, i) => storageText(24 + i));
/** Decomp box themes: 4 wallpapers each; past the default ones the two FRIENDS pages, the unlocked wallpapers in order. */
const WALLPAPERS_PER_THEME = 4;
const MODE_TITLES: Record<StorageMode, MenuKey> = { deposit: 'pcDeposit', withdraw: 'pcWithdraw', move: 'pcMove', items: 'pcItems', compare: 'pcCompare' };
const REFUSALS: Record<StorageRefusal, MenuKey> = { 'party-full': 'boxPartyFull', 'box-full': 'boxBoxFull', 'last-mon': 'boxLastMon', mail: 'boxRemoveMail', capsule: 'boxDetachCapsule' };
const RELEASE_REFUSALS: Record<ReleaseRefusal, MenuKey> = { egg: 'boxCantReleaseEgg', mail: 'boxRemoveMail', capsule: 'boxDetachCapsule', 'last-mon': 'boxLastMon' };
/** The markings window's rows: the six marks, CONFIRM, CANCEL (decomp BOX_MENU_CIRCLE … BOX_MENU_MARK_CANCEL). */
const MARKS = 6;
/** The filter's buttons: all off, holding an item, then the six marks (decomp touch_dial.c). */
const FILTERS = 2 + MARKS;
/** A d-pad step in columns and rows. */
const STEPS: Partial<Record<Button, [number, number]>> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
/** The box list, six boxes a step up or down (ours: the DS reads left and right only). */
const LIST_ROW = 6;
/** The box list's dots (ov19_021DBBA8, enum PokemonColor): an Egg is white, Manaphy's blue. */
const WHITE = 8;
const BLUE = 1;
const MANAPHY = 490;
/** Decomp enum CompareMode, in the compare button's order. */
const COMPARE_PAGES: readonly StorageCompare['page'][] = ['stats', 'contest', 'moves'];
const COMPARE_STATS: MenuKey[] = ['boxNature', 'boxLevel', 'boxHp', 'boxAttack', 'boxDefense', 'boxSpAttack', 'boxSpDefense', 'boxSpeed'];

interface Entry {
  label: string;
  run: () => Step;
}
/** Several Pokémon in hand: their box and slots, and their rectangle's sides from the cursor's slot, in columns and rows. */
interface Group {
  box: number;
  slots: number[];
  at: number;
  left: number;
  right: number;
  up: number;
  down: number;
}

export function storageScreen(ctx: MenuContext, mode: StorageMode): Screen {
  const t = ctx.text;
  const s = ctx.state;
  const dialog = menuDialog(ctx, { yes: t.message(storageText(78)), no: t.message(storageText(79)), ...INSTANT });
  // Decomp BoxAppMan_InitCursor: deposit starts in the party, compare on the box header.
  let area: StorageView['area'] = mode === 'deposit' ? 'party' : mode === 'compare' ? 'header' : 'box';
  let cursor = 0;
  let menu: { entries: Entry[]; cursor: number; message: string | null } | null = null;
  /** Move mode: where the Pokémon in hand came from. */
  let held: MonPlace | null = null;
  /** Items mode: the item in hand. */
  let heldItem: Id | null = null;
  /** The quick cursor (decomp isCursorFastMode). */
  let fast = false;
  /** The rectangle being stretched, from slot to slot; `drag`: a pointer's, which lets go itself. */
  let selecting: { from: number; to: number; drag: boolean } | null = null;
  let group: Group | null = null;
  /** The open box list: the box it is on, its question, and what picking one does. */
  let boxList: { cursor: number; message: string; pick: (box: number) => Step } | null = null;
  /** The box STORE last put a Pokémon in (decomp selectedBoxID). */
  let storedIn = 0;
  /** The markings filter: its buttons, and the cursor while it is open. */
  let filter = 0;
  let filterCursor: number | null = null;
  /** INFO: the item whose description shows. */
  let info: Id | null = null;
  /** The markings window: the Pokémon and the marks being edited. */
  let marking: { place: MonPlace; markings: number; cursor: number } | null = null;
  /** Compare mode: the live side, the Pokémon SET ON each side, the page. */
  let live: 0 | 1 = 0;
  const compared: [Pokemon | null, Pokemon | null] = [null, null];
  let comparePage = 0;
  /** What the item picked in the Bag does, once the Box is back. */
  let pending: (() => Step) | null = null;
  const partyOpen = mode !== 'withdraw';
  /** Party column stops: the members, plus the empty slot after them while a Pokémon is in hand. */
  const partyStops = () => Math.max(1, Math.min(PARTY_SIZE, s.party.length + (held ? 1 : 0)));

  const box = () => s.currentBox;
  const placeOf = (a: StorageView['area'], i: number): MonPlace | null => (a === 'box' ? { area: 'box', box: box(), slot: i } : a === 'party' ? { area: 'party', slot: i } : null);
  const here = () => placeOf(area, cursor);
  const inHand = (p: MonPlace) =>
    p.area === 'box' ? (held?.area === 'box' && held.box === p.box && held.slot === p.slot) || (group?.box === p.box && group.slots.includes(p.slot)) : held?.area === 'party' && held.slot === p.slot;
  /** The Pokémon at a place, unless it is in hand. */
  const shownAt = (p: MonPlace) => (inHand(p) || (p.area === 'party' && p.slot >= s.party.length) ? null : monAt(s, p));
  const monHere = () => {
    const p = here();
    return p && shownAt(p);
  };
  const passes = (m: Pokemon) => (!(filter & 2) || m.heldItem !== null) && ((m.markings << 2) & filter & ~3) === (filter & ~3);
  const view = (m: Pokemon): BoxMonView => ({ species: m.species, form: m.form, egg: m.isEgg, heldItem: m.heldItem, ...(passes(m) ? {} : { faint: true }) });
  const say = (key: MenuKey, slots: string[] = [], then: () => Step = () => undefined) => dialog.say(t.print(key, ...slots), then);
  /** What became of an item between a Pokémon and the Bag: the only presses here that sound (SEQ_SE_DP_DECIDE). */
  const sayItem = (key: MenuKey, slots: string[] = []) => dialog.say(t.print(key, ...slots), undefined, { press: 1501 });
  const openMenu = (entries: Entry[], message: string | null, cancel = 67): Step => {
    menu = { entries: [...entries, { label: t.message(storageText(cancel)), run: () => void (menu = null) }], cursor: 0, message };
    return;
  };
  /** A cursor stop's menu: the quick cursor runs its first entry (decomp BoxMenu_GetDefaultMenuItem). */
  const cursorMenu = (entries: Entry[], message: string, cancel?: number): Step => (fast ? entries[0]!.run() : openMenu(entries, message, cancel));
  const switchBox = (d: number) => {
    const n = s.boxes.length;
    s.currentBox = (box() + d + n) % n;
  };
  const refused = (r: StorageRefusal | null, then: () => Step = () => undefined): Step => (r ? say(REFUSALS[r], [], then) : then());

  // --- the Pokémon menu ---
  const summary = (place: MonPlace): Step => {
    menu = null;
    const list = place.area === 'party' ? () => s.party : () => s.boxes[place.box]!.slots.filter((m): m is Pokemon => m !== null);
    const slot = place.area === 'party' ? place.slot : list().indexOf(monAt(s, place)!);
    return { push: summaryScreen(ctx, { party: list, slot, mode: { kind: 'view' }, boxed: place.area === 'box' }) };
  };
  /** The one in hand may come from the party, and goes back there. */
  const withdrawEntry = (place: MonPlace): Entry => ({
    label: t.message(storageText(62)),
    run: () => {
      menu = null;
      const r = place.area === 'box' ? withdraw(s, ctx.registries, place.box, place.slot) : null;
      if (!r) held = null;
      return refused(r);
    },
  });
  /** Decomp BoxAppMan_StoreMonAction: the refusals, then the box list; a full box says so and asks again. The one in hand may come from another box. */
  const storeEntry = (place: MonPlace): Entry => ({
    label: t.message(storageText(63)),
    run: () => {
      menu = null;
      const r = place.area === 'party' ? depositRefusal(s, ctx.registries, place.slot) : null;
      if (r) return refused(r);
      return openBoxes(storedIn, t.t('boxPickDepositBox'), (b) => {
        storedIn = b;
        if (place.area === 'party') {
          if (deposit(s, ctx.registries, place.slot, b)) return boxFull();
        } else if (place.box !== b) {
          const free = firstFreeSlot(s, b);
          if (free < 0) return boxFull();
          moveMon(s, ctx.registries, place, { area: 'box', box: b, slot: free });
        }
        boxList = null;
        held = null;
        if (area === 'party') cursor = Math.max(0, Math.min(cursor, partyStops() - 1));
        return;
      });
    },
  });
  const boxFull = (): Step => (menuSe(ctx, 1523), refused('box-full'));
  const markEntry = (place: MonPlace): Entry => ({
    label: t.message(storageText(65)),
    run: () => {
      menu = null;
      marking = { place, markings: monAt(s, place)!.markings, cursor: 0 };
      return;
    },
  });
  const pickUp = (place: MonPlace): Step => void ((menu = null), menuSe(ctx, 1515), (held = place));
  /** Decomp box_menu.c BoxMenu_FillTopLevelMenuItems, about the Pokémon at `place`, or the one in hand over it. */
  const monMenu = (place: MonPlace): Step => {
    const entries: Entry[] = [];
    const of = held ?? place;
    const mon = monAt(s, of)!;
    const message = t.t('boxMonSelected', monName(ctx, mon));
    const inOrOut = place.area === 'box' ? withdrawEntry(of) : storeEntry(of);
    if (mode === 'compare') return cursorMenu([{ label: t.message(storageText(76 + live)), run: () => ((menu = null), setCompared()) }, inOrOut, markEntry(of)], message);
    if (mode === 'move') entries.push(held ? { label: t.message(storageText(monHere() ? 60 : 59)), run: () => ((menu = null), putDown(place)) } : { label: t.message(storageText(58)), run: () => pickUp(place) });
    else entries.push(inOrOut);
    entries.push({ label: t.message(storageText(61)), run: () => summary(of) });
    if (mode === 'move') {
      if (!mon.isEgg) entries.push({ label: t.message(storageText(64)), run: () => ((menu = null), mon.heldItem ? takeOff(of) : { push: giveScreen(of) }) });
      entries.push(inOrOut);
    }
    entries.push(markEntry(of), { label: t.message(storageText(66)), run: () => release(of) });
    return cursorMenu(entries, message);
  };

  // --- the box list (decomp BoxAppMan_TrySelectBoxFromPopup): JUMP's and STORE's ---
  const openBoxes = (on: number, message: string, pick: (b: number) => Step): Step => {
    menu = null;
    boxList = { cursor: on, message, pick };
    return;
  };
  const listInput = (i: Input): Step => {
    const list = boxList!;
    const n = s.boxes.length;
    if ('tap' in i) {
      const pick = tapIndex(i.tap, 'jump');
      const to = tapIndex(i.tap, 'jump-to');
      if (i.tap === 'back') boxList = null;
      else if (to !== null && to >= 0 && to < n) list.cursor = to;
      else if (pick !== null && pick >= 0 && pick < n) {
        list.cursor = pick;
        menuSe(ctx, 1500);
        return list.pick(pick);
      }
      return;
    }
    const step = { left: -1, l: -1, right: 1, r: 1, up: -LIST_ROW, down: LIST_ROW }[i.button as string];
    if (step) list.cursor = (list.cursor + step + n) % n;
    else if (i.button === 'a' || i.button === 'b') {
      menuSe(ctx, 1500);
      if (i.button === 'a') return list.pick(list.cursor);
      boxList = null;
    }
    return;
  };
  const listView = (list: { cursor: number }): BoxListView => ({
    cursor: list.cursor,
    boxes: s.boxes.map((b, n) => ({
      name: b.name,
      wallpaper: b.wallpaper,
      count: boxCount(s, n),
      mons: b.slots.map((m) => {
        if (!m) return null;
        if (m.isEgg) return isSpecies(ctx.registries, m, MANAPHY) ? BLUE : WHITE;
        return dexOf(ctx.registries).form(m.species, m.form).bodyColor ?? WHITE;
      }),
    })),
  });

  // --- several at once (decomp BoxAppMan_MultiSelectAction) ---
  const colOf = (slot: number) => slot % COLUMNS;
  const rowOf = (slot: number) => Math.floor(slot / COLUMNS);
  const rectangle = (sel: { from: number; to: number }): number[] => {
    const [c0, c1] = [colOf(sel.from), colOf(sel.to)].sort((x, y) => x - y) as [number, number];
    const [r0, r1] = [rowOf(sel.from), rowOf(sel.to)].sort((x, y) => x - y) as [number, number];
    return Array.from({ length: BOX_SIZE }, (_, i) => i).filter((i) => colOf(i) >= c0 && colOf(i) <= c1 && rowOf(i) >= r0 && rowOf(i) <= r1);
  };
  const letGo = (): Step => {
    const sel = selecting!;
    selecting = null;
    if (sel.from === sel.to) return pickUp({ area: 'box', box: box(), slot: sel.from });
    const [dc, dr] = [colOf(sel.from) - colOf(sel.to), rowOf(sel.from) - rowOf(sel.to)];
    group = {
      box: box(),
      slots: rectangle(sel).filter((i) => monAt(s, { area: 'box', box: box(), slot: i })),
      at: sel.to,
      left: Math.min(0, dc),
      right: Math.max(0, dc),
      up: Math.min(0, dr),
      down: Math.max(0, dr),
    };
    menuSe(ctx, 1515);
    return;
  };
  const selectInput = (i: Input): Step => {
    const sel = selecting!;
    if ('tap' in i) {
      const m = /^select:(\d+):(\d+)$/.exec(i.tap);
      if (m && sel.drag && Number(m[2]) < BOX_SIZE) cursor = sel.to = Number(m[2]);
      else if (i.tap === 'select-end' && sel.drag) return letGo();
      else if (i.tap === 'back') selecting = null;
      return;
    }
    const [dc, dr] = STEPS[i.button] ?? [0, 0];
    if (!dc && !dr) return;
    const [c, r] = [colOf(cursor) + dc, rowOf(cursor) + dr];
    if (c < 0 || c >= COLUMNS || r < 0 || r >= BOX_SIZE / COLUMNS) menuSe(ctx, 1523);
    else cursor = sel.to = r * COLUMNS + c;
    return;
  };
  const groupInput = (i: Input): Step => {
    const g = group!;
    const drop = () => {
      const to = g.slots.map((slot) => slot - g.at + cursor);
      const fits = moveGroup(s, { box: g.box, slots: g.slots }, { box: box(), slots: to });
      menuSe(ctx, fits ? 1514 : 1523);
      if (fits) group = null;
    };
    const fitsAt = (c: number, r: number) => c + g.left >= 0 && c + g.right < COLUMNS && r + g.up >= 0 && r + g.down < BOX_SIZE / COLUMNS;
    if ('tap' in i) {
      const n = tapIndex(i.tap, 'slot');
      const d = tapIndex(i.tap, 'box');
      if (d === -1 || d === 1) switchBox(d);
      else if (n !== null && n >= 0 && n < BOX_SIZE && fitsAt(colOf(n), rowOf(n))) {
        cursor = n;
        drop();
      } else menuSe(ctx, 1523);
      if (i.tap === 'back') group = null;
      return;
    }
    const b = i.button;
    const [dc, dr] = STEPS[b] ?? [0, 0];
    if (dc || dr) {
      if (fitsAt(colOf(cursor) + dc, rowOf(cursor) + dr)) cursor += dr * COLUMNS + dc;
      else if (dc) switchBox(dc);
      else menuSe(ctx, 1523);
    } else if (b === 'l' || b === 'r') switchBox(b === 'l' ? -1 : 1);
    else if (b === 'a') drop();
    else if (b === 'b') {
      menuSe(ctx, 1523);
      group = null;
    }
    return;
  };

  // --- the markings filter (decomp touch_dial.c) ---
  const canFilter = mode !== 'items' && mode !== 'compare';
  const toggleFilter = (n: number) => {
    menuSe(ctx, 1500);
    filter = n === 0 ? 0 : filter ^ (1 << n);
  };
  const filterInput = (b: Button) => {
    if (b === 'left' || b === 'up') filterCursor = (filterCursor! + FILTERS - 1) % FILTERS;
    else if (b === 'right' || b === 'down') filterCursor = (filterCursor! + 1) % FILTERS;
    else if (b === 'a') toggleFilter(filterCursor!);
    else if (b === 'b' || b === 'x') filterCursor = null;
  };

  // --- RELEASE (decomp BoxAppMan_ReleaseMonAction) ---
  const release = (place: MonPlace): Step => {
    menu = null;
    const r = releaseRefusal(s, ctx.registries, place);
    if (r) return say(RELEASE_REFUSALS[r]);
    return dialog.confirm(
      t.print('boxReleaseMon'),
      (yes) => {
        if (!yes) return;
        const name = monName(ctx, monAt(s, place)!);
        if (releaseReturns(s, place)) return say('boxMonReturned', [name], () => say('boxMonWorried'));
        releaseMon(s, place);
        held = null;
        if (area === 'party') cursor = Math.min(cursor, partyStops() - 1);
        return say('boxMonReleased', [name], () => say('boxGoodbye', [name]));
      },
      1,
    );
  };

  // --- MARK (decomp BoxAppMan_MarkAction): A toggles a mark, CONFIRM sets them, CANCEL or B drops them ---
  const markRow = (row: number): Step => {
    const m = marking!;
    m.cursor = row;
    if (row < MARKS) m.markings ^= 1 << row;
    else {
      if (row === MARKS) setMarkings(s, m.place, m.markings);
      marking = null;
    }
    return;
  };

  // --- compare mode ---
  /** SET ON LEFT / RIGHT (decomp BOX_MENU_SET_ON_*): the live side keeps the cursor's Pokémon, the other side goes live. */
  const setCompared = (): Step => {
    const mon = monHere();
    if (!mon) return;
    compared[live] = mon;
    live = live === 0 ? 1 : 0;
    return;
  };

  // --- move mode: putting down ---
  const putDown = (to: MonPlace): Step => {
    const from = held!;
    held = null;
    if (from.area === to.area && from.slot === to.slot && (from.area === 'party' || (to.area === 'box' && from.box === to.box))) return;
    const result = moveMon(s, ctx.registries, from, to);
    menuSe(ctx, result ? 1523 : 1514);
    return refused(result);
  };

  // --- held items ---
  const itemName = (id: Id) => ctx.registries.items.get(id)!.name;
  const cantTakeMail = (): Step => void (menuSe(ctx, 1523), dialog.say(mailText(ctx.registries).printMessage('BoxText_CantTakeMail')));
  /** Whether `item` can go to the Pokémon, saying so when not (Mail is not in the PC's Bag on the DS). */
  const refusesItem = (mon: Pokemon, item: Id, tell = say): boolean => {
    if (canHold(ctx.registries, mon, item) && !isMail(ctx.registries, item)) return false;
    tell('boxCantHoldItem', [itemName(item)]);
    return true;
  };
  /** Decomp BoxAppMan_GiveItemFromBagAction. */
  const giveScreen = (place: MonPlace): Screen =>
    bagScreen(ctx, {
      kind: 'give',
      pick: (item) => {
        pending = () => {
          if (refusesItem(monAt(s, place)!, item, sayItem)) return;
          giveFromBag(s, ctx.registries, place, item);
          return sayItem('boxHoldingItem', [itemName(item)]);
        };
        return 'pop';
      },
    });
  /** Decomp BoxAppMan_MonItemHeldAction: "Take this …?", then into the Bag. */
  const takeOff = (place: MonPlace): Step => {
    const mon = monAt(s, place)!;
    if (holdsStationery(ctx.registries, mon)) return cantTakeMail();
    const item = mon.heldItem!;
    return dialog.confirm(t.print('boxConfirmTake', itemName(item)), (yes) => {
      if (!yes) return;
      if (!stowItem(s, ctx.registries, item)) return sayItem('boxBagFull');
      takeItemFrom(s, ctx.registries, place);
      return sayItem('boxTookItem', [itemName(item)]);
    });
  };

  // --- items mode ---
  /** GIVE and SWITCH from the hand, or TAKE into it. */
  const handOver = (place: MonPlace): Step => {
    menu = null;
    const mon = monAt(s, place)!;
    if (holdsStationery(ctx.registries, mon)) return cantTakeMail();
    if (heldItem && refusesItem(mon, heldItem)) return;
    heldItem = heldItem ? giveItemTo(s, ctx.registries, place, heldItem) : takeItemFrom(s, ctx.registries, place);
    return;
  };
  /** Decomp BoxMenu_FillItemsMenu, about the item in hand or the Pokémon's own; a tap hands over at once (ours). */
  const itemAction = (place: MonPlace, tapped: boolean): Step => {
    const mon = monAt(s, place)!;
    if (mon.isEgg) return void (menuSe(ctx, 1523), say('boxEggNoItem'));
    if (heldItem && tapped) return handOver(place);
    const item = heldItem ?? mon.heldItem;
    if (!item) return cursorMenu([{ label: t.message(storageText(70)), run: () => ((menu = null), { push: giveScreen(place) }) }], t.t('boxGiveToMon'), 75);
    return cursorMenu(
      [
        { label: t.message(storageText(heldItem ? (mon.heldItem ? 73 : 70) : 71)), run: () => handOver(place) },
        { label: t.message(storageText(74)), run: () => ((menu = null), putAway(place)) },
        { label: t.message(storageText(72)), run: () => void ((menu = null), (info = item)) },
      ],
      t.t('boxItemSelected', itemName(item)),
      75,
    );
  };
  /** Decomp BoxAppMan_PutAwayItemAction: the item in hand, or the Pokémon's at `place`, into the Bag. */
  const putAway = (place: MonPlace | null): Step => {
    if (!heldItem && holdsStationery(ctx.registries, monAt(s, place!)!)) return cantTakeMail();
    const item = heldItem ?? monAt(s, place!)!.heldItem!;
    return dialog.confirm(t.print('boxPutAway', itemName(item)), (yes) => {
      if (!yes) return;
      if (!stowItem(s, ctx.registries, item)) return sayItem('boxBagFull');
      if (heldItem) heldItem = null;
      else takeItemFrom(s, ctx.registries, place!);
      return sayItem('boxPlacedInBag', [itemName(item)]);
    });
  };

  // --- the box menu ---
  const boxMenu = (): Step => {
    const jump: Entry = {
      label: t.message(storageText(24)),
      run: () =>
        openBoxes(box(), t.t('boxJumpToBox'), (b) => {
          s.currentBox = b;
          boxList = null;
          return;
        }),
    };
    if (mode === 'compare') return cursorMenu([jump], t.t('boxWhatDo'), 27);
    return cursorMenu(
      [
        jump,
        { label: t.message(storageText(25)), run: themeMenu },
        {
          label: t.message(storageText(26)),
          run: () => {
            menu = null;
            const b = box();
            return {
              push: namingScreen(ctx, { app: 'naming', kind: 'box', initial: s.boxes[b]!.name, maxLength: BOX_NAME_MAX, gender: s.gender, pokemon: null }, (name) => {
                if (name !== null) renameBox(s, b, name);
                return 'pop';
              }, () => ctx.host.options().autoLowercase === 0),
            };
          },
        },
      ],
      t.t('boxWhatDo'),
      27,
    );
  };
  const themeMenu = (): Step => {
    const open = availableWallpapers(s);
    const themes = Array.from({ length: Math.ceil(open.length / WALLPAPERS_PER_THEME) }, (_, th) => open.slice(th * WALLPAPERS_PER_THEME, (th + 1) * WALLPAPERS_PER_THEME));
    return openMenu(
      themes.map((wallpapers, th) => ({
        label: t.message(storageText(28 + th)),
        run: () => openMenu(wallpapers.map((w) => ({ label: t.message(storageText(34 + w)), run: () => void ((menu = null), setWallpaper(s, box(), w)) })), t.t('boxPickWallpaper')),
      })),
      t.t('boxPickTheme'),
    );
  };

  // --- A on the cursor, or a tap ---
  const activate = (tapped: boolean): Step => {
    if (area === 'header') return boxMenu();
    const place = here()!;
    if (held) return tapped ? putDown(place) : monMenu(place);
    if (!monHere()) return;
    if (mode === 'items') return itemAction(place, tapped);
    if (mode === 'move' && fast && area === 'box' && !tapped) {
      menuSe(ctx, 1500);
      selecting = { from: cursor, to: cursor, drag: false };
      return;
    }
    return monMenu(place);
  };
  /** B, or CLOSE BOX (`closing`): out of a choice or the hand first, then the question (decomp BoxAppMan_ContinueBoxOperationsAction, BoxAppMan_CloseBoxAction). */
  const back = (closing: boolean): Step => {
    if (held) { menuSe(ctx, 1523); held = null; return; }
    if (heldItem) return putAway(null);
    const leave: Step = { close: { app: 'storage' } };
    if (closing) return dialog.confirm(t.print('boxConfirmExit'), (yes) => (yes ? leave : undefined), 1);
    return dialog.confirm(t.print('boxConfirmContinue'), (yes) => (yes ? undefined : leave));
  };

  // --- cursor movement over the header, the 6 × 5 grid and the party column ---
  const move = (b: Button) => {
    if (area === 'header') {
      if (b === 'left' || b === 'right') switchBox(b === 'left' ? -1 : 1);
      else if (b === 'down' && mode !== 'deposit') {
        area = 'box';
        cursor = 0;
      }
      return;
    }
    if (area === 'party') {
      if (b === 'up') cursor = cursor === 0 ? (mode === 'deposit' ? 0 : cursor) : cursor - 1;
      else if (b === 'down') cursor = Math.min(partyStops() - 1, cursor + 1);
      else if (b === 'left' && mode !== 'deposit') {
        area = 'box';
        cursor = Math.min(BOX_SIZE - 1, cursor * COLUMNS + COLUMNS - 1);
      }
      return;
    }
    const col = cursor % COLUMNS;
    if (b === 'up') {
      if (cursor < COLUMNS) area = 'header';
      else cursor -= COLUMNS;
    } else if (b === 'down') cursor = Math.min(BOX_SIZE - 1, cursor + COLUMNS);
    else if (b === 'left') cursor = col > 0 ? cursor - 1 : cursor;
    else if (b === 'right') {
      if (col < COLUMNS - 1) cursor++;
      else if (partyOpen) {
        area = 'party';
        cursor = Math.min(partyStops() - 1, Math.floor(cursor / COLUMNS));
      }
    }
  };

  /** Its stats are those of its level and EVs now, where the party's keep to its last level (Pokemon_FromBoxPokemon). */
  const asShown = (m: Pokemon): Pokemon => (s.party.includes(m) ? m : takenOut(ctx.registries, m));
  const previewOf = (m: Pokemon): StorageView['preview'] => {
    const sp = ctx.registries.species.get(m.species)!;
    const natureName = (dexOf(ctx.registries).nature(m.pid) as unknown as { name: string }).name;
    // GetDexNumber: the Sinnoh number until the National Pokédex.
    const dexNumber = m.isEgg ? undefined : ctx.state.pokedex.national ? sp.sourceIndex : sp.regionalDex;
    return {
      mon: view(m),
      shiny: isShiny(m.otId, m.pid),
      // Decomp PC preview setup: an Egg's nickname is the heading, and the name line is empty.
      name: m.isEgg ? '' : monName(ctx, m),
      species: m.isEgg ? monName(ctx, m) : sp.name,
      ...(dexNumber ? { dexNumber: String(dexNumber).padStart(3, '0') } : {}),
      level: m.isEgg ? '' : `${t.t('boxLevel')}${m.level}`,
      gender: m.isEgg ? 'none' : monGender(dexOf(ctx.registries), m),
      fields: m.isEgg
        ? []
        : [
            { label: t.t('boxNature'), value: natureName },
            { label: t.t('sumItem'), value: m.heldItem ? ctx.registries.items.get(m.heldItem)!.name : t.t('boxNoItemLabel') },
            { label: t.t('sumAbility'), value: m.ability ? ctx.registries.abilities.get(m.ability)!.name : t.t('sumNone') },
          ],
      // The preview's type1 and type2 (box_app_manager.c), the second only when it differs.
      types: m.isEgg ? [] : [...new Set(dexOf(ctx.registries).form(m.species, m.form).types)],
      markings: m.markings,
      ...(m.isEgg ? {} : { sheet: monSheet(ctx, asShown(m)) }),
    };
  };

  /** Decomp BoxApp_LoadBoxMonIntoComparison and the compare windows (ov19_021DEC04.c): an Egg shows "???" per row. */
  const compareSide = (m: Pokemon, page: StorageCompare['page']): StorageCompareSide => {
    const unknown = (n: number) => Array.from({ length: n }, () => t.t('boxQuestionMarks'));
    let values: string[] = [];
    if (page === 'stats') {
      const nature = (dexOf(ctx.registries).nature(m.pid) as unknown as { name: string }).name;
      const st = asShown(m).stats;
      values = m.isEgg ? unknown(COMPARE_STATS.length) : [nature, String(m.level), ...[st.hp, st.attack, st.defense, st.spAttack, st.spDefense, st.speed].map(String)];
    } else if (page === 'moves') values = m.isEgg ? unknown(4) : m.moves.map((id) => ctx.registries.moves.get(id)!.name);
    const { cool, beauty, cute, smart, tough } = m.condition;
    return { mon: view(m), name: monName(ctx, m), values, contest: m.isEgg ? null : [cool, beauty, cute, smart, tough] };
  };
  const compareView = (): StorageCompare => {
    const page = COMPARE_PAGES[comparePage]!;
    const under = monHere();
    // Decomp ov19_021DF3AC: the live side shows the Pokémon under the cursor (none over an empty slot), the other the one SET there.
    const side = (i: 0 | 1) => {
      const m = i === live ? under : compared[i];
      return m ? compareSide(m, page) : null;
    };
    return {
      page,
      live,
      labels: page === 'stats' ? COMPARE_STATS.map((k) => t.t(k)) : page === 'moves' ? [t.t('boxMove')] : [],
      sides: [side(0), side(1)],
      set: [t.message(storageText(76)), t.message(storageText(77))],
    };
  };

  const shownView = (p: MonPlace): BoxMonView | null => {
    const m = shownAt(p);
    return m ? view(m) : null;
  };

  return {
    tick(f: InputFrame): Step {
      return selecting && !selecting.drag && !f.held.includes('a') ? letGo() : undefined;
    },
    view(): StorageView {
      const b = s.boxes[box()]!;
      const carried = held ? monAt(s, held) : null;
      const g = group;
      const at = g?.slots.includes(g.at) ? monAt(s, { area: 'box', box: g.box, slot: g.at }) : null;
      const shown = carried ?? at ?? monHere();
      const menuView: AppMenu | null = menu ? { entries: menu.entries.map((e) => ({ label: e.label })), cursor: menu.cursor } : null;
      let message = dialog.message();
      const asks = menu?.message ?? boxList?.message;
      if (!message && asks) message = { text: asks, waiting: false };
      if (!message && marking) message = { text: t.t('boxMarkMon'), waiting: false };
      return {
        app: 'storage',
        mode,
        title: t.t(MODE_TITLES[mode]),
        box: { index: box(), name: b.name, wallpaper: b.wallpaper, count: `${boxCount(s, box())}/${BOX_SIZE}` },
        slots: b.slots.map((_, i) => shownView({ area: 'box', box: box(), slot: i })),
        party: Array.from({ length: PARTY_SIZE }, (_, i) => shownView({ area: 'party', slot: i })),
        partyOpen,
        area,
        cursor,
        held: carried ? { ...view(carried), name: monName(ctx, carried) } : null,
        group: g?.slots.map((slot) => ({ mon: view(monAt(s, { area: 'box', box: g.box, slot })!), dx: colOf(slot) - colOf(g.at), dy: rowOf(slot) - rowOf(g.at) })) ?? null,
        selecting: selecting ? rectangle(selecting) : null,
        fast,
        heldItem,
        preview: shown ? previewOf(shown) : null,
        menu: menuView,
        marking: marking ? { markings: marking.markings, cursor: marking.cursor, confirm: t.message(storageText(68)), cancel: t.message(storageText(69)) } : null,
        compare: mode === 'compare' ? compareView() : null,
        boxList: boxList ? listView(boxList) : null,
        filter: canFilter ? { on: Array.from({ length: FILTERS }, (_, n) => (n === 0 ? filter === 0 : ((filter >> n) & 1) === 1)), cursor: filterCursor } : null,
        itemInfo: info ? { item: info, name: itemName(info), description: t.text(ctx.registries.items.get(info)!.description) } : null,
        message,
        yesNo: dialog.yesNo(),
        partyButton: t.t('startPokemon'),
        close: t.t('pcSeeYa'),
      };
    },
    resume(): Step {
      const next = pending;
      pending = null;
      return next?.();
    },
    dialog,
    input(i: Input): Step {
      if (dialog.active) return dialog.input(i);
      if (marking) {
        const m = marking;
        if ('tap' in i) {
          if (i.tap === 'back') return void (marking = null);
          const n = tapIndex(i.tap, 'mark');
          if (n === null || n < 0 || n > MARKS + 1) return;
          return markRow(n);
        }
        // Decomp BoxMenu_GetMenuNavigation: up/down wrap (8 rows), A picks the row, B cancels.
        if (i.button === 'up' || i.button === 'down') m.cursor = (m.cursor + (i.button === 'up' ? -1 : 1) + MARKS + 2) % (MARKS + 2);
        else if (i.button === 'a') return markRow(m.cursor);
        else if (i.button === 'b') marking = null;
        return;
      }
      if (menu) {
        const m = menu;
        if ('tap' in i) {
          if (i.tap === 'back') { menuSe(ctx, 1500); menu = null; return; }
          const n = tapIndex(i.tap, 'menu');
          if (n === null || n < 0 || n >= m.entries.length) return;
          m.cursor = n;
          menuSe(ctx, 1500);
          return m.entries[n]!.run();
        }
        if (i.button === 'up' || i.button === 'down') { menuSe(ctx, 1500); m.cursor = (m.cursor + (i.button === 'up' ? -1 : 1) + m.entries.length) % m.entries.length; }
        else if (i.button === 'a') { menuSe(ctx, 1500); return m.entries[m.cursor]!.run(); }
        else if (i.button === 'b') { menuSe(ctx, 1500); menu = null; }
        return;
      }
      if (boxList) return listInput(i);
      if (info) {
        info = null;
        return;
      }
      if (selecting) return selectInput(i);
      if (group) return groupInput(i);
      if ('tap' in i) {
        const f = tapIndex(i.tap, 'filter');
        if (canFilter && f !== null && f >= 0 && f < FILTERS) {
          if (filterCursor !== null) filterCursor = f;
          return void toggleFilter(f);
        }
        if (canFilter && i.tap === 'filter') return void (filterCursor = filterCursor === null ? 0 : null);
        if (filterCursor !== null) {
          filterCursor = null;
          if (i.tap === 'back') return;
        }
        const drag = /^select:(\d+):(\d+)$/.exec(i.tap);
        if (drag) {
          const [from, to] = [Number(drag[1]), Number(drag[2])];
          if (mode !== 'move' || held || from >= BOX_SIZE || to >= BOX_SIZE || !monAt(s, { area: 'box', box: box(), slot: from })) return;
          menuSe(ctx, 1500);
          area = 'box';
          cursor = to;
          selecting = { from, to, drag: true };
          return;
        }
        if (i.tap === 'back' || i.tap === 'close') return back(i.tap === 'close');
        if (i.tap === 'header') {
          area = 'header';
          cursor = 0;
          return activate(true);
        }
        const d = tapIndex(i.tap, 'box');
        if (d === -1 || d === 1) return void switchBox(d);
        if (i.tap === 'party-toggle' && partyOpen) {
          area = area === 'party' ? 'box' : 'party';
          cursor = 0;
          return;
        }
        if (mode === 'compare') {
          // Decomp BoxAppMan_RegisterBoxTouchActionOrTryTouchCompareButton: only the live side's button sets, over a Pokémon.
          if (i.tap === 'compare:page') return void (comparePage = (comparePage + 1) % COMPARE_PAGES.length);
          if (tapIndex(i.tap, 'compare') === live) return setCompared();
        }
        const n = tapIndex(i.tap, 'slot');
        if (n !== null && n >= 0 && n < BOX_SIZE && mode !== 'deposit') {
          area = 'box';
          cursor = n;
          return activate(true);
        }
        const p = tapIndex(i.tap, 'party');
        if (p !== null && p >= 0 && p < PARTY_SIZE && partyOpen) {
          area = 'party';
          cursor = p;
          return activate(true);
        }
        return;
      }
      const b = i.button;
      if (filterCursor !== null) return void filterInput(b);
      if (b === 'up' || b === 'down' || b === 'left' || b === 'right') move(b);
      else if (b === 'l' || b === 'r') switchBox(b === 'l' ? -1 : 1);
      else if (b === 'a') return activate(false);
      else if (b === 'y') fast = !fast;
      else if (b === 'x' && canFilter) filterCursor = 0;
      else if (b === 'b') return back(false);
      return;
    },
  };
}

