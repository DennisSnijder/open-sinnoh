/**
 * The bag (decomp applications/bag): pockets, the item list, the description and, per mode:
 * - `field` (start menu): the action window USE / GIVE / TOSS / REGISTER (DESELECT) / CANCEL built as
 *   MakeItemActionsMenu does; USE runs the item's check (the host's canUseItemFunc, its refusal printed
 *   here), then its use: party items and TMs/HMs open the party, Repel starts its steps, the Coin Case
 *   shows the coins, the Bicycle closes the bag and mounts or dismounts on the field; the rest are logged stubs.
 *   SELECT picks the item under the cursor up to move it within its pocket (not in the sorted ones).
 * - `give`: the party's ITEM → GIVE picks an item.
 * Every pocket keeps its cursor while the game runs (decomp BagCursor), whichever of these bags it was left in.
 * The battle bag (`bag-select`) is battle.ts.
 */
import type { Button, Id } from '@opensinnoh/core';
import { isHmItem, itemCount, newGameRecord, type BagMove, type BagView, type Item } from '@opensinnoh/contracts';
import { battlePoints, facingSoil, FIELD_USE, fieldUseOf, isRegistered, itemRecord, moveInPocket, playFlute, toggleRegistered, tossItem, totalAccessories, totalBackdrops, totalSeals, useRepel } from '@opensinnoh/services';
import { apricornBoxScreen } from './apricorn-box.ts';
import { berryTagScreen, hasBerryTag } from './berry-tag.ts';
import { poffinCaseScreen } from './poffin-case.ts';
import { checkMailScreen, mailText } from './mail.ts';
import { menuDialog, menuSe, sePlaying, type MenuContext } from './context.ts';
import { keptRows } from './kept-rows.ts';
import { partyScreen } from './party.ts';
import { numbered } from './numbered.ts';
import { moveCursor, stepCount, tapIndex, type Screen, type Step } from './stack.ts';
import type { MenuKey } from './strings.ts';

type Input = { button: Button } | { tap: string };

/**
 * `pick` (0.29.0): a script's one-pocket bag (decomp FieldSystem_CreateBagContext with one pocket: OpenItemsBag,
 * OpenBerriesBag): A on an item picks it, B or CLOSE BAG picks none.
 */
export type BagMode =
  | { kind: 'field' }
  | { kind: 'give'; pick: (item: Id) => Step }
  | { kind: 'pick'; pocket: string; done: (item: Id | null) => Step }
  /** 0.31.0: the cooking's berry (decomp BAG_MODE_POFFIN_SINGLEPLAYER): A opens CONFIRM / CANCEL, CONFIRM picks the berry. */
  | { kind: 'poffin'; done: (item: Id | null) => Step };

/** SEQ_SE_DP_PC_LOGIN: a TM or HM boots up. */
const SE_BOOT = 1549;
/** The bag's `{wait n}` codes (decomp BagUITextPrinterCallback): 3 the boot's sound, 4 its end. */
const bagCues = (ctx: MenuContext) => (param: number): boolean => {
  if (param === 3) menuSe(ctx, SE_BOOT);
  return param === 4 && sePlaying(ctx, SE_BOOT);
};

interface Entry {
  label: string;
  run: () => Step;
}

export function bagScreen(ctx: MenuContext, mode: BagMode): Screen {
  const t = ctx.text;
  const dialog = menuDialog(ctx, { yes: t.t('bagYes'), no: t.t('bagNo'), cues: bagCues(ctx) });
  // The cooking has cursors of its own (poffin_berry_selection BagCursor_New).
  const cursors: Record<string, number> = mode.kind === 'poffin' ? {} : ctx.memory.pocketCursors;
  const cursor = () => Math.min(cursors[pocketIds[pocket]!] ?? 0, rows().length);
  const setCursor = (row: number) => void (cursors[pocketIds[pocket]!] = row);
  let rustle = 0;
  const rowCursor = (next: number) => {
    if (next !== cursor()) { menuSe(ctx, 1740 + rustle); rustle = (rustle + 1) % 3; }
    setCursor(next);
  };
  /** The row being moved (SELECT); the cursor is then the row it goes before. */
  let moving: number | null = null;
  let menu: { entries: Entry[]; cursor: number } | null = null;
  let toss: { item: Id; count: number; max: number } | null = null;
  const pocketIds = t.pocketIds;
  const pocketCount = pocketIds.length;
  const onePocket = mode.kind === 'pick' ? mode.pocket : mode.kind === 'poffin' ? 'berries' : null;
  const only = onePocket ? pocketIds.indexOf(onePocket) : -1;
  if (onePocket && only < 0) throw new Error(`bag: no pocket ${onePocket}`);
  let pocket = onePocket ? only : ctx.memory.bagPocket;
  const setPocket = (p: number) => {
    if (onePocket) return;
    const next = (p + pocketCount) % pocketCount;
    if (next === pocket) return;
    menuSe(ctx, 1738);
    pocket = next;
    ctx.memory.bagPocket = pocket;
    menu = null;
  };
  const item = (id: Id): Item => itemRecord(ctx.registries, id);
  const rows = (): { item: Id; count: number }[] => {
    return ctx.state.bag[pocketIds[pocket]!] ?? [];
  };
  /** A TM or HM's row has its move beside its number (decomp LoadTMHMMoveName). */
  const rowLabel = (rec: Item) => (rec.tm ? `${rec.name} ${ctx.registries.moves.get(rec.tm)!.name}` : rec.name);
  /** BagUI_PrintTMHMMoveStats. */
  const moveOf = (id: Id): BagMove => {
    const move = ctx.registries.moves.get(id)!;
    const c = move.category;
    return {
      type: { label: t.t('bagMoveType'), id: move.type, name: ctx.registries.types.get(move.type)!.name },
      category: { label: t.t('bagMoveCategory'), id: c, name: t.t(c === 'physical' ? 'sumPhysical' : c === 'special' ? 'sumSpecial' : 'sumStatus') },
      pp: { label: t.t('bagMovePp'), value: String(move.pp) },
      power: { label: t.t('bagMovePower'), value: move.power > 1 ? String(move.power) : t.t('bagMoveNone') },
      accuracy: { label: t.t('bagMoveAccuracy'), value: move.accuracy > 0 ? String(move.accuracy) : t.t('bagMoveNone') },
    };
  };
  const say = (key: MenuKey, slots: string[], then: () => Step = () => undefined) => dialog.say(t.print(key, ...slots), then);
  const cancel = (): Step => {
    menuSe(ctx, 1500);
    return mode.kind === 'pick' || mode.kind === 'poffin' ? mode.done(null) : 'pop';
  };

  // --- field actions (MakeItemActionsMenu) ---
  const actions = (id: Id): Entry[] => {
    const rec = item(id);
    const out: Entry[] = [];
    // MakeItemActionsMenu: the Bicycle reads WALK while cycling (ITEM_ACTION_WALK runs the same USE).
    const walk = rec.fieldUse === FIELD_USE.bicycle && ctx.state.playerState === 'cycle';
    // MakeItemActionsMenu: a berry while facing empty soil reads PLANT (BerryPatch_IsEmpty) and plants it on the field.
    // MakeItemActionsMenu: a berry's CHECK TAG comes first.
    if (rec.pocket === 'berries' && hasBerryTag(ctx, id)) out.push({ label: t.t('bagCheckTag'), run: checkTag });
    const plant = rec.pocket === 'berries' && !rec.useLabel && facingSoil(ctx.registries, ctx.state)?.patch.stage === 'none';
    if (plant) out.push({ label: t.t('bagPlant'), run: () => ((menu = null), ctx.host.useFieldItem(id), { close: { app: 'start-menu' } }) });
    // MakeItemActionsMenu: the Poffin Case reads OPEN (ITEM_ACTION_OPEN).
    else if (fieldUseOf(ctx.registries, id) === 'poffin-case') out.push({ label: t.t('bagOpen'), run: () => use(id) });
    // MakeItemActionsMenu: Mail reads CHECK (ITEM_ACTION_CHECK) and shows the stationery.
    else if (fieldUseOf(ctx.registries, id) === 'mail') out.push({ label: mailText(ctx.registries).message('Bag_Text_Check'), run: () => use(id) });
    else if (fieldUseOf(ctx.registries, id) !== null) out.push({ label: t.t(walk ? 'bagWalk' : 'bagUse'), run: () => use(id) });
    if (!rec.preventToss) {
      out.push({ label: t.t('bagGive'), run: () => ((menu = null), { push: partyScreen(ctx, { kind: 'give', item: id }, () => 'pop') }) });
      if (rec.pocket !== 'tmhms') out.push({ label: t.t('bagToss'), run: () => startToss(id) });
    }
    // With the item wheel (OpenSinnoh option) REGISTER adds to the wheel; otherwise the DS's one registered item.
    const wheel = ctx.host.options().itemWheel === 0;
    if (rec.canRegister) out.push({ label: t.t(isRegistered(ctx.state, id, wheel) ? 'bagDeselect' : 'bagRegister'), run: () => void ((menu = null), toggleRegistered(ctx.state, ctx.registries, id, wheel)) });
    return out;
  };
  const checkTag = (): Step => {
    menu = null;
    return { push: berryTagScreen(ctx, rows().map((r) => r.item), cursor(), setCursor) };
  };
  /** BagContext_FormatErrorMessage: why a field item cannot be used here. */
  const ERROR_TEXT = { dismount: 'bagCannotDismount', partner: 'bagCannotUseWithPartner', fish: 'bagCannotFish', generic: 'bagCantDoThat', elsewhere: 'townMapElsewhere' } as const;
  // Decomp ItemActionFunc_Use: the item's canUseItemFunc first (its refusal is printed in the bag), then the use.
  const use = (id: Id): Step => {
    menu = null;
    const error = ctx.host.fieldItemCheck(id);
    if (error) return say(ERROR_TEXT[error], error === 'generic' ? [ctx.state.names.player] : error === 'elsewhere' ? [ctx.registries.zones.get(ctx.state.player.zone)!.name] : []);
    const kind = fieldUseOf(ctx.registries, id);
    switch (kind) {
      case 'field':
        // UseBicycleFromMenu: back to the field (the bag and the start menu close), where the use runs.
        ctx.host.useFieldItem(id);
        return { close: { app: 'start-menu' } };
      case 'coins':
        return say('bagCoinCase', [String(ctx.state.coins)]);
      case 'fashion':
        // BagContext_FormatUsageMessage: the accessories and backdrops held.
        return say('bagFashionCase', [String(totalAccessories(ctx.state.fashionCase)), String(totalBackdrops(ctx.state.fashionCase))]);
      case 'seals':
        // BagContext_FormatUsageMessage (CalcTotalBallSeals): every seal owned.
        return say('bagSealCase', [String(totalSeals(ctx.state.sealCase))]);
      case 'poffin-case':
        // UsePoffinCaseFromMenu: the Poffin Case app over the bag.
        return { push: poffinCaseScreen(ctx, () => 'pop') };
      case 'apricorn-box':
        return { push: apricornBoxScreen(ctx, id, () => 'pop') };
      case 'mail':
        return { push: checkMailScreen(ctx, id) };
      case 'party':
        return { push: partyScreen(ctx, { kind: 'use', item: id }, () => 'pop') };
      case 'tm': {
        const move = ctx.registries.moves.get(item(id).tm!)!.name;
        const boot = t.print(isHmItem(ctx.registries, id) ? 'bagBootedHm' : 'bagBootedTm');
        return dialog.confirm([boot, t.print('bagTmContained', move)], (yes) => (yes ? { push: partyScreen(ctx, { kind: 'teach', item: id }, () => 'pop') } : undefined));
      }
      case 'repel':
        if (!useRepel(ctx.state, ctx.registries, id)) return say('bagRepelLingers', []);
        menuSe(ctx, 1536);
        return say('bagUsedRepel', [ctx.state.names.player, item(id).name]);
      case 'flute': {
        // UseItemInBag: it plays nothing, and the effect lasts until the next zone (GameState.flute).
        const flute = playFlute(ctx.state, id);
        return say(flute === 'black' ? 'bagUsedBlackFlute' : 'bagUsedWhiteFlute', [ctx.state.names.player, item(id).name]);
      }
      case 'points':
        // BagContext_FormatUsageMessage (the Point Card).
        return say('bagPointCard', [String(battlePoints(ctx.state))]);
      case 'wireless':
        // Their screens show friends and battles of the wireless play: refused, not silent.
        ctx.log.stub(`menus:item-use:${id}`, `${id} needs wireless play`);
        return say('bagCantDoThat', [ctx.state.names.player]);
      case 'stub':
      case null:
        ctx.log.stub(`menus:item-use:${id}`, `using ${id} from the bag is not implemented yet (field use ${item(id).fieldUse})`);
        return;
    }
  };
  /** BufferPocketSlotItemNamePlural: more than one by its plural. */
  const itemNames = (id: Id, count: number) => (count > 1 ? t.text(item(id).plural) : item(id).name);
  const startToss = (id: Id): Step => {
    menu = null;
    const have = itemCount(ctx.state, id);
    if (have === 1) return askToss(id, 1);
    toss = { item: id, count: 1, max: Math.min(999, have) };
    return;
  };
  const askToss = (id: Id, count: number): Step =>
    dialog.confirm(t.print('bagTossOk', itemNames(id, count), String(count)), (yes) => {
      if (!yes) return;
      tossItem(ctx.state, id, count);
      return say('bagThrewAway', [itemNames(id, count), String(count)]);
    });

  // --- moving an item within its pocket (StartMovingItem … StopMovingItem) ---
  const canMove = (): boolean => mode.kind === 'field' && !newGameRecord(ctx.registries).pockets[pocket]!.sorted && cursor() < rows().length;
  const startMove = () => {
    if (!canMove()) return;
    menuSe(ctx, 1500);
    moving = cursor();
  };
  /** Puts the moved item before row `before`; null leaves it where it was. The cursor stays on the row it pointed at. */
  const endMove = (before: number | null) => {
    menuSe(ctx, 1500);
    const from = moving!;
    if (before !== null) setCursor(moveInPocket(ctx.state, pocketIds[pocket]!, from, before));
    else if (cursor() > from) setCursor(cursor() - 1);
    moving = null;
  };

  const select = (row: number): Step => {
    setCursor(row);
    const r = rows()[row];
    if (!r) return cancel();
    menuSe(ctx, 1500);
    switch (mode.kind) {
      case 'field': {
        const entries = actions(r.item);
        menu = { entries: [...entries, { label: t.t('bagCancel'), run: () => void (menu = null) }], cursor: 0 };
        return;
      }
      case 'give':
        return mode.pick(r.item);
      case 'pick':
        // ProcessItemListInput_Gardening: of the items only mulch goes on the soil; the berries are all fine.
        if (mode.pocket === 'items' && item(r.item).fieldUse !== FIELD_USE.mulch) return say('bagCantDoThat', [ctx.state.names.player]);
        return mode.done(r.item);
      case 'poffin': {
        // MakeItemActionsMenu (BAG_MODE_POFFIN_SINGLEPLAYER): CONFIRM, CHECK TAG, CANCEL.
        const pick = mode.done;
        menu = { entries: [{ label: t.t('bagConfirm'), run: () => ((menu = null), pick(r.item)) }, { label: t.t('bagCheckTag'), run: checkTag }, { label: t.t('bagCancel'), run: () => void (menu = null) }], cursor: 0 };
        return;
      }
    }
  };

  const viewRows = keptRows<BagView['rows'][number]>();
  const pocketLabels = (): string[] => (onePocket ? [t.pocket(onePocket)] : pocketIds.map((p) => t.pocket(p)));

  return {
    view(): BagView {
      const keyPocket = pocketIds[pocket] === 'key_items';
      const wheel = ctx.host.options().itemWheel === 0;
      const list = viewRows(String(keyPocket), rows(), (id) => isRegistered(ctx.state, id, wheel), ({ item: id, count }, registered) => ({ item: id, label: rowLabel(item(id)), count: keyPocket || isHmItem(ctx.registries, id) ? null : `${t.t('bagCountX')}${count}`, registered, numbered: numbered(ctx.registries, item(id)) }));
      const selected = list[moving ?? cursor()];
      const machine = menu && selected ? item(selected.item).tm : undefined;
      return {
        app: 'bag',
        mode: mode.kind,
        title: t.t('startBag'),
        pockets: pocketLabels(),
        pocketTypes: onePocket ? [only] : pocketIds.map((_, i) => i),
        pocket: onePocket ? 0 : pocket,
        rows: list,
        cancel: t.t(mode.kind === 'field' || mode.kind === 'pick' || mode.kind === 'poffin' ? 'bagCloseBag' : 'bagCancel'),
        cursor: cursor(),
        description: selected ? t.text(item(selected.item).description) : t.t('bagCloseDescription'),
        menu: menu ? { entries: menu.entries.map((e) => ({ label: e.label })), cursor: menu.cursor } : null,
        message: dialog.message() ?? (toss ? { text: t.t('bagTossHowMany', item(toss.item).name), waiting: false } : moving !== null ? { text: t.t('bagMoveWhere', item(rows()[moving]!.item).name), waiting: false } : null),
        ...(machine ? { move: moveOf(machine) } : {}),
        quantity: toss ? { count: t.t('bagTossCount', String(toss.count).padStart(3, '0')) } : null,
        yesNo: dialog.yesNo(),
        canMove: canMove(),
        ...(moving !== null ? { moving } : {}),
        ...(mode.kind === 'poffin' ? { poffins: { label: t.t('bagPoffinCount'), value: t.t('bagPoffinCountNum', String(ctx.state.poffins.length)) } } : {}),
      };
    },
    dialog,
    // main.c: SetAutorepeat(3, 8).
    repeatEvery: 3,
    input(i: Input): Step {
      if (dialog.active) return dialog.input(i);
      if (toss) {
        const q = toss;
        const quantity = (next: number) => { if (q.count !== next) menuSe(ctx, 1592); q.count = next; };
        if ('tap' in i) {
          const m = /^qty:([+-])(1|10)$/.exec(i.tap);
          if (m) quantity(stepCount(q.count, q.max, m[2] === '1' ? (m[1] === '+' ? 'up' : 'down') : m[1] === '+' ? 'right' : 'left'));
          else if (i.tap === 'ok') return (menuSe(ctx, 1500), (toss = null), askToss(q.item, q.count));
          else if (i.tap === 'back') { menuSe(ctx, 1500); toss = null; }
          return;
        }
        const b = i.button;
        if (b === 'up' || b === 'down' || b === 'left' || b === 'right') quantity(stepCount(q.count, q.max, b));
        else if (b === 'a') return (menuSe(ctx, 1500), (toss = null), askToss(q.item, q.count));
        else if (b === 'b') { menuSe(ctx, 1500); toss = null; }
        return;
      }
      if (moving !== null) {
        if ('tap' in i) {
          // The tapped row's place: past the item's own, that is after the row.
          const n = tapIndex(i.tap, 'row');
          if (n !== null && n >= 0 && n < rows().length) endMove(n > moving ? n + 1 : n);
          else if (i.tap === 'move') endMove(cursor());
          else if (i.tap === 'cancel' || i.tap === 'back') endMove(null);
          return;
        }
        const b = i.button;
        if (b === 'up' || b === 'down') rowCursor(moveCursor(cursor(), rows().length + 1, 1, b));
        else if (b === 'a' || b === 'select') endMove(cursor());
        else if (b === 'b') endMove(null);
        return;
      }
      if (menu) {
        const m = menu;
        if ('tap' in i) {
          if (i.tap === 'back') { menuSe(ctx, 1500); menu = null; return; }
          const n = tapIndex(i.tap, 'menu');
          if (n === null || n < 0 || n >= m.entries.length) return;
          m.cursor = n;
          menuSe(ctx, 1500); return m.entries[n]!.run();
        }
        if (i.button === 'up' || i.button === 'down') {
          const next = moveCursor(m.cursor, m.entries.length, 1, i.button);
          if (next !== m.cursor) menuSe(ctx, 1500);
          m.cursor = next;
        }
        else if (i.button === 'a') { menuSe(ctx, 1500); return m.entries[m.cursor]!.run(); }
        else if (i.button === 'b') { menuSe(ctx, 1500); menu = null; }
        return;
      }
      if ('tap' in i) {
        if (i.tap === 'cancel' || i.tap === 'back') return cancel();
        if (i.tap === 'prev' || i.tap === 'next') return void setPocket(pocket + (i.tap === 'prev' ? -1 : 1));
        if (i.tap === 'move') return void startMove();
        const p = tapIndex(i.tap, 'pocket');
        if (p !== null && p >= 0 && p < pocketCount && !onePocket) return void setPocket(p);
        const n = tapIndex(i.tap, 'row');
        return n !== null && n >= 0 && n < rows().length ? select(n) : undefined;
      }
      const b = i.button;
      // D-pad left/right and the shoulders switch pockets (decomp DoDPadPocketSwitch).
      if (b === 'left' || b === 'l') setPocket(pocket - 1);
      else if (b === 'right' || b === 'r') setPocket(pocket + 1);
      else if (b === 'up' || b === 'down') rowCursor(moveCursor(cursor(), rows().length + 1, 1, b));
      else if (b === 'select') startMove();
      else if (b === 'a') return select(cursor());
      else if (b === 'b') return cancel();
      return;
    },
  };
}
