/**
 * The decoration counter (decomp overlay007/shop_menu.c, MART_TYPE_DECOR; ScrCmd_PokeMartDecor): the Veilstone Department
 * Store's 4F counters. The seal mart's screen (BUY / SEE YA!, no item icon: tilemap_no_item), the goods' names and
 * descriptions (TEXT_BANK_UNDERGROUND_GOODS; a description at CloseDescription + good − 1), their money prices. A good is
 * bought one at a time: A asks to confirm at once (no quantity window), the goods PC's 200 refuse (bank 543 #12), and
 * "We'll send the … to your PC." (#11). Rules: services `buyGood`. Rows name a good as `good:<id>` (`MartView.goods`).
 */
import { goodsPcHasRoom, readUnderground, type Button, type Id } from '@opensinnoh/core';
import type { MartView } from '@opensinnoh/contracts';
import { buyGood, decorStock, goodPrice } from '@opensinnoh/services';
import { menuDialog, menuSe, type MenuContext } from './context.ts';
import type { Text } from './dialog.ts';
import { plainText } from './strings.ts';
import { moveCursor, tapIndex, type Screen, type Step } from './stack.ts';

type Input = { button: Button } | { tap: string };

type Phase =
  | { kind: 'menu' }
  | { kind: 'list' }
  /** The clerk speaks (the dialog). */
  | { kind: 'talk'; good: number | null };

const MENU = ['martBuy', 'martSeeYa'] as const;
const goodId = (good: number): Id => `good:${good}`;

export function decorMartScreen(ctx: MenuContext, request: { goods: number; countVar: Id | null; greeting: string | null }): Screen {
  const t = ctx.text;
  const stock = decorStock(ctx.registries, request.goods);
  for (const g of stock) goodPrice(ctx.registries, g);
  const bank = ctx.registries.textBanks.get(t.id('TEXT_BANK_UNDERGROUND_GOODS'));
  if (!bank) throw new Error('decoration mart: the packs have no TEXT_BANK_UNDERGROUND_GOODS');
  const bankText = (i: number) => {
    const id = bank.messages[i];
    if (!id) throw new Error(`decoration mart: TEXT_BANK_UNDERGROUND_GOODS has no message ${i}`);
    return plainText(ctx.registries.texts.get(id)!.text);
  };
  const descriptions = bank.messages.indexOf(t.id('UndergroundGoods_Text_CloseDescription'));
  if (descriptions < 0) throw new Error('decoration mart: TEXT_BANK_UNDERGROUND_GOODS has no CloseDescription');
  const name = (good: number) => bankText(good);
  const price = (good: number) => goodPrice(ctx.registries, good);
  let mode: MartView['mode'] = 'menu';
  let phase: Phase = { kind: 'menu' };
  let menuCursor = 0;
  const dialog = menuDialog(ctx, { yes: t.t('martYes'), no: t.t('martNo') });
  let cursor = 0;
  const talk = (good: number | null = null) => void (phase = { kind: 'talk', good });
  const toList = (): Step => {
    dialog.clear();
    phase = { kind: 'list' };
    return;
  };
  const message = (text: Text, printed?: () => void): Step => {
    talk();
    return dialog.say(text, toList, printed ? { printed } : {});
  };
  const toMenu = (): Step => {
    mode = 'menu';
    talk();
    return dialog.tell(t.print('martAnythingElse'), () => void (phase = { kind: 'menu' }));
  };

  const pickRow = (row: number): Step => {
    menuSe(ctx, 1500);
    cursor = row;
    const good = stock[row];
    if (good === undefined) return toMenu();
    if (ctx.state.money < price(good)) return message(t.print('martNoMoney'));
    // Decomp Shop_ShowPurchaseMessage: Underground_GetGoodsCountPC before asking.
    if (!goodsPcHasRoom(readUnderground(ctx.state))) return message(t.print('martGoodsFull'));
    talk(good);
    return dialog.confirm(t.print('martConfirm', name(good), '1', String(price(good))), (yes) => {
      if (!yes) return toList();
      menuSe(ctx, 1604);
      return message(t.print('martGoodSent', name(good)), () => {
        const r = buyGood(ctx.state, ctx.registries, good, request.countVar);
        if (!r.ok) throw new Error(`decoration mart: good ${good} could not be bought (${r.reason})`);
      });
    });
  };
  const pickMenu = (i: number): Step => {
    menuSe(ctx, 1500);
    menuCursor = i;
    if (i === 0) {
      mode = 'buy';
      cursor = 0;
      return toList();
    }
    mode = 'exit';
    talk();
    return dialog.say(t.print('martComeAgain'), () => ({ close: { app: 'mart' } }), { quiet: true });
  };

  const press = (b: Button): Step => {
    const p = phase;
    if (p.kind === 'menu') {
      if (b === 'up' || b === 'down') {
        menuCursor = moveCursor(menuCursor, MENU.length, 1, b);
        menuSe(ctx, 1500);
      } else if (b === 'a') return pickMenu(menuCursor);
      else if (b === 'b') return pickMenu(MENU.length - 1);
    } else if (p.kind === 'list') {
      if (b === 'up' || b === 'down') {
        const next = moveCursor(cursor, stock.length + 1, 1, b);
        if (next !== cursor) menuSe(ctx, 1592);
        cursor = next;
      } else if (b === 'a') return pickRow(cursor);
      else if (b === 'b') return toMenu();
    }
    return;
  };
  const tap = (id: string): Step => {
    const p = phase;
    if (id === 'back' || (id === 'cancel' && p.kind === 'list')) return press('b');
    if (p.kind === 'menu') {
      const n = tapIndex(id, 'menu');
      if (n !== null && n >= 0 && n < MENU.length) return pickMenu(n);
    } else if (p.kind === 'list') {
      const n = tapIndex(id, 'row');
      if (n !== null && n >= 0 && n < stock.length) return pickRow(n);
    }
    return;
  };

  return {
    view(): MartView {
      const p = phase;
      const focused = (p.kind === 'talk' ? p.good : null) ?? stock[cursor] ?? null;
      return {
        app: 'mart',
        mode,
        menu: mode === 'menu' && p.kind !== 'menu' ? [] : MENU.map((k) => t.t(k)),
        menuCursor,
        money: { label: t.t('martMoney'), value: t.t('martMoneyValue', String(ctx.state.money)) },
        goods: true,
        message: dialog.message() ?? (p.kind === 'menu' && request.greeting !== null ? { text: request.greeting, waiting: false } : null),
        rows: mode === 'buy' ? stock.map((g) => ({ item: goodId(g), label: name(g), right: t.t('martPrice', String(price(g))) })) : [],
        cancel: t.t('martCancel'),
        cursor,
        pockets: [],
        pocket: 0,
        item: focused !== null && mode === 'buy' ? { id: goodId(focused), name: name(focused), description: bankText(descriptions + focused - 1) } : null,
        quantity: null,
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
