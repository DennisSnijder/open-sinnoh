/**
 * The mart (decomp overlay007/shop_menu.c, MART_TYPE_NORMAL; selling is the bag app in sell mode,
 * applications/bag/main.c). BUY / SELL / SEE YA!, the stock list with prices, the quantity window
 * (up/down ±1 wrapping, right/left ±10), the confirmation and the clerk's messages. The rules live in
 * packages/services. The clerk's messages print; the menu, the quantity and YES / NO open once they are said.
 * 0.34.0 `currency: 'bp'`, the Battle Frontier's exchange counters (MART_TYPE_FRONTIER): a YES / NO menu (no selling),
 * prices, the total and the purse in BP (Shop_GetItemBPPrice) and its own messages.
 */
import type { Button, Id } from '@opensinnoh/core';
import { badgeCount, canGiveItem, gameOf, itemCount, saveTvSegment, type Item, type Mart, type MartView } from '@opensinnoh/contracts';
import { battlePoints, bpPrice, buy, buyWithBp, canSell, martStock, maxBuy, maxBuyBp, maxSell, sell, sellPrice } from '@opensinnoh/services';
import { plainMarkup, toPrintOps } from '@opensinnoh/text';
import { menuDialog, menuSe, type MenuContext } from './context.ts';
import type { Text } from './dialog.ts';
import { keptRows } from './kept-rows.ts';
import { numbered } from './numbered.ts';
import { MENU_TEXT } from './strings.ts';
import { moveCursor, stepCount, tapIndex, type Screen, type Step } from './stack.ts';

type Input = { button: Button } | { tap: string };

type Phase =
  | { kind: 'menu' }
  | { kind: 'list' }
  | { kind: 'qty'; item: Id; count: number; max: number }
  /** The clerk speaks (the dialog). */
  | { kind: 'talk'; item: Id | null };

const MENU = ['martBuy', 'martSell', 'martSeeYa'] as const;

export function martScreen(ctx: MenuContext, request: { mart: Id; countVar: Id | null; greeting: string | null; currency?: 'bp'; start?: 'buy' | 'sell' }): Screen {
  const mart: Mart | undefined = ctx.registries.marts.get(request.mart);
  if (!mart) throw new Error(`mart: unknown mart ${request.mart}`);
  const t = ctx.text;
  // The stock is fixed when the mart opens (decomp ScrCmd_PokeMartCommon filters by the badge count then).
  // Each game counts its own badges (contracts badgeCount): Johto's marts the Johto badges, Platinum's the eight.
  const stock = martStock(mart, badgeCount(ctx.state.badges, gameOf(ctx.registries, mart.id)));
  for (const id of stock) if (!ctx.registries.items.has(id)) throw new Error(`mart ${mart.id}: unknown item ${id}`);
  // 0.62.0 `start`: the script chose BUY or SELL in its own menu (HeartGold's MartBuy, MartSell): the list opens at once
  // and leaving it closes the mart.
  let mode: 'menu' | 'buy' | 'sell' | 'exit' = request.start ?? 'menu';
  let phase: Phase = request.start ? { kind: 'list' } : { kind: 'menu' };
  let menuCursor = 0;
  const dialog = menuDialog(ctx, { yes: t.t('martYes'), no: t.t('martNo') });
  let cursor = 0;
  let pocket = 0;
  const pockets = t.pocketIds;
  const bp = request.currency === 'bp';
  /** Decomp itemPurchaseCount and the bag's soldAmount (a new count each SELL visit): +1 per single item (to 255), 2 for more. */
  let bought = 0;
  let sold = 0;
  const tally = (n: number, count: number) => (count > 1 ? 2 : Math.min(255, n + 1));
  /** The menu: BUY / SELL / SEE YA!, or the exchange counter's YES / NO (decomp Shop_InitOptionsMenu). */
  const menuKeys = bp ? (['bpMenuYes', 'bpMenuNo'] as const) : MENU;
  const exitIndex = menuKeys.length - 1;
  const price = (id: Id) => (bp ? bpPrice(ctx.registries, id) : item(id).price);

  const item = (id: Id): Item => ctx.registries.items.get(id)!;
  const money = (n: number) => t.t('martMoneyValue', String(n));
  const rows = (): { item: Id; count: number }[] =>
    mode === 'sell' ? (ctx.state.bag[pockets[pocket]!] ?? []).map((s) => ({ item: s.item, count: s.count })) : stock.map((id) => ({ item: id, count: 0 }));
  const close = (): Step => ({ close: { app: 'mart', ...(bp ? {} : { bought, sold }) } });
  const talk = (item: Id | null = null) => void (phase = { kind: 'talk', item });
  const toList = (): Step => {
    dialog.clear();
    phase = { kind: 'list' };
    return;
  };
  const message = (text: Text, then: () => Step = toList, printed?: () => void): Step => {
    talk();
    return dialog.say(text, then, printed ? { printed } : {});
  };
  const toMenu = (): Step => {
    if (request.start) return close();
    mode = 'menu';
    talk();
    return dialog.tell(t.print('martAnythingElse'), () => void (phase = { kind: 'menu' }));
  };
  const itemName = (id: Id, count: number) => (count > 1 ? t.text(item(id).plural) : item(id).name);

  // --- buying (Shop_SelectBuyMenu … Shop_FinishPurchase) ---
  const askCount = (id: Id, max: number, text: Text): Step => {
    talk(id);
    return dialog.tell(text, () => void (phase = { kind: 'qty', item: id, count: 1, max }));
  };
  const ask = (id: Id, count: number): Step => {
    talk(id);
    return dialog.confirm(confirmText(id, count), (yes) => (!yes ? toList() : mode === 'sell' ? sellNow(id, count) : buyNow(id, count)));
  };
  const pickToBuy = (id: Id): Step => {
    const max = bp ? maxBuyBp(ctx.state, ctx.registries, id) : maxBuy(ctx.state, ctx.registries, id);
    if (max === 0) return message(t.print(bp ? 'bpNotEnough' : 'martNoMoney'));
    return askCount(id, max, t.print(bp ? 'bpHowMany' : 'martHowMany', item(id).name));
  };
  const confirmText = (id: Id, count: number): Text => {
    const total = String(price(id) * count);
    if (mode === 'sell') return t.print('bagConfirmSell', String(sellPrice(ctx.registries, id) * count));
    const tm = item(id).tm;
    if (tm) return t.print(bp ? 'bpConfirmTm' : 'martConfirmTm', item(id).name, String(count), total, ctx.registries.moves.get(tm)!.name);
    return t.print(bp ? 'bpConfirm' : 'martConfirm', item(id).name, String(count), total);
  };
  /** Shop_ConfirmItemPurchase: the register rings as the thanks begin; they change hands as it ends. */
  const buyNow = (id: Id, count: number): Step => {
    let premierBall = false;
    menuSe(ctx, 1604);
    return message(
      { ops: toPrintOps(t.markup(t.id(MENU_TEXT.martThanks)), [plainMarkup(itemName(id, count)), t.pocketMarkup(item(id).pocket)]) },
      () => (premierBall ? message(t.print('martPremier')) : toList()),
      () => {
        const failed = (reason: string) => new Error(`mart: ${count} ${id} could not be bought (${reason})`);
        if (bp) {
          const r = buyWithBp(ctx.state, ctx.registries, id, count);
          if (!r.ok) throw failed(r.reason);
          return;
        }
        const r = buy(ctx.state, ctx.registries, id, count, request.countVar);
        if (!r.ok) throw failed(r.reason);
        premierBall = r.premierBall;
        bought = tally(bought, count);
        // Ten or more at once are the Sinnoh Shopping Champ Corner's (FieldSystem_SaveTVSegment_SinnohShoppingChampCorner).
        if (count >= 10) saveTvSegment(ctx.state, { kind: 'shopping', item: id, amount: count });
      },
    );
  };

  // --- selling (bag/main.c sell mode) ---
  const pickToSell = (id: Id): Step => {
    if (!canSell(ctx.registries, id)) return message(t.print('bagCantSell', item(id).name));
    if (itemCount(ctx.state, id) === 1) return ask(id, 1);
    return askCount(id, maxSell(ctx.state, id), t.print('bagSellHowMany', item(id).name));
  };
  /** ResolveSale: the sale as the text ends, with the register. */
  const sellNow = (id: Id, count: number): Step =>
    message(t.print('bagSold', itemName(id, count), String(sellPrice(ctx.registries, id) * count)), toList, () => {
      menuSe(ctx, 1604);
      sell(ctx.state, ctx.registries, id, count);
      sold = tally(sold, count);
      cursor = Math.min(cursor, rows().length);
    });

  const pickRow = (row: number): Step => {
    menuSe(ctx, 1500);
    cursor = row;
    const r = rows()[row];
    if (!r) return toMenu();
    return mode === 'sell' ? pickToSell(r.item) : pickToBuy(r.item);
  };
  const pickMenu = (i: number): Step => {
    menuSe(ctx, 1500);
    menuCursor = i;
    if (i < exitIndex) {
      mode = i === 0 ? 'buy' : 'sell';
      if (mode === 'sell') sold = 0;
      cursor = 0;
      return toList();
    }
    mode = 'exit';
    talk();
    return dialog.say(t.print(bp ? 'bpComeAgain' : 'martComeAgain'), close);
  };
  // Decomp Shop_ShowPurchaseMessage checks the bag before asking.
  const canFitBuy = (id: Id, count: number) => canGiveItem(ctx.state, ctx.registries, id, count);
  const setCount = (p: Extract<Phase, { kind: 'qty' }>, b: Button) => {
    const next = stepCount(p.count, p.max, b);
    if (next !== p.count) menuSe(ctx, 1592);
    p.count = next;
  };
  const pickCount = (p: Extract<Phase, { kind: 'qty' }>): Step => {
    menuSe(ctx, 1500);
    if (mode === 'buy' && !canFitBuy(p.item, p.count)) return message(t.print('martNoRoom'));
    return ask(p.item, p.count);
  };
  const setPocket = (k: number) => {
    if (k === pocket) return;
    menuSe(ctx, 1738);
    pocket = k;
    cursor = 0;
  };

  const press = (b: Button): Step => {
    const p = phase;
    if (p.kind === 'menu') {
      if (b === 'up' || b === 'down') {
        menuCursor = moveCursor(menuCursor, menuKeys.length, 1, b);
        menuSe(ctx, 1500);
      } else if (b === 'a') return pickMenu(menuCursor);
      else if (b === 'b') return pickMenu(exitIndex);
    } else if (p.kind === 'list') {
      if (mode === 'sell' && (b === 'left' || b === 'right' || b === 'l' || b === 'r')) setPocket((pocket + (b === 'left' || b === 'l' ? -1 : 1) + pockets.length) % pockets.length);
      else if (b === 'up' || b === 'down') {
        const next = moveCursor(cursor, rows().length + 1, 1, b);
        if (next !== cursor) menuSe(ctx, 1592);
        cursor = next;
      } else if (b === 'a') return pickRow(cursor);
      else if (b === 'b') return toMenu();
    } else if (p.kind === 'qty') {
      if (b === 'up' || b === 'down' || b === 'left' || b === 'right') setCount(p, b);
      else if (b === 'a') return pickCount(p);
      else if (b === 'b') return toList();
    }
    return;
  };
  const tap = (id: string): Step => {
    const p = phase;
    if (id === 'back' || (id === 'cancel' && p.kind === 'list')) return press('b');
    if (p.kind === 'menu') {
      const n = tapIndex(id, 'menu');
      if (n !== null && n >= 0 && n < menuKeys.length) return pickMenu(n);
    } else if (p.kind === 'list') {
      const k = tapIndex(id, 'pocket');
      if (mode === 'sell' && k !== null && k >= 0 && k < pockets.length) return void setPocket(k);
      const n = tapIndex(id, 'row');
      if (n !== null && n >= 0 && n < rows().length) return pickRow(n);
    } else if (p.kind === 'qty') {
      const m = /^qty:([+-])(1|10)$/.exec(id);
      if (m) setCount(p, m[2] === '1' ? (m[1] === '+' ? 'up' : 'down') : m[1] === '+' ? 'right' : 'left');
      else if (id === 'ok') return pickCount(p);
    }
    return;
  };

  const viewRows = keptRows<MartView['rows'][number]>();

  return {
    view(): MartView {
      const p = phase;
      const list = viewRows(`${mode} ${pocket}`, rows(), () => false, (r) => ({
        item: r.item,
        label: item(r.item).name,
        numbered: numbered(ctx.registries, item(r.item)),
        right: mode === 'sell' ? (pockets[pocket] === 'key_items' ? '' : `${t.t('bagCountX')}${r.count}`) : t.t(bp ? 'bpPrice' : 'martPrice', String(price(r.item))),
      }));
      const focused = p.kind === 'qty' ? p.item : ((p.kind === 'talk' ? p.item : null) ?? list[cursor]?.item ?? null);
      const unit = p.kind === 'qty' ? (mode === 'sell' ? sellPrice(ctx.registries, p.item) : price(p.item)) : 0;
      return {
        app: 'mart',
        mode,
        menu: mode === 'menu' && p.kind !== 'menu' ? [] : menuKeys.map((k) => t.t(k)),
        menuCursor,
        money: bp ? { label: '', value: t.t('bpValue', String(battlePoints(ctx.state))) } : { label: t.t('martMoney'), value: money(ctx.state.money) },
        ...(bp ? { currency: 'bp' as const } : {}),
        message: dialog.message() ?? (p.kind === 'menu' && request.greeting !== null ? { text: request.greeting, waiting: false } : null),
        rows: mode === 'buy' || mode === 'sell' ? list : [],
        cancel: t.t('martCancel'),
        cursor,
        pockets: mode === 'sell' ? pockets.map((q) => t.pocket(q)) : [],
        pocket,
        item: focused && (mode === 'buy' || mode === 'sell') ? { id: focused, name: item(focused).name, description: t.text(item(focused).description) } : null,
        quantity:
          p.kind === 'qty'
            ? { count: t.t('martCount', String(p.count).padStart(2, '0')), total: t.t(bp ? 'bpTotal' : 'martTotal', String(unit * p.count)), inBag: t.t('martInBag', String(itemCount(ctx.state, p.item))) }
            : null,
        yesNo: dialog.yesNo(),
      };
    },
    dialog,
    input(i: Input): Step {
      if (dialog.active) return dialog.input(i);
      return 'tap' in i ? tap(i.tap) : press(i.button);
    },
  };
}
