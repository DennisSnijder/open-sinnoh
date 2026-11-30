/**
 * The decoration counter (decomp overlay007/shop_menu.c, MART_TYPE_DECOR; ScrCmd_PokeMartDecor): the Veilstone Department
 * Store's 4F counters. The seal mart's screen (BUY / SEE YA!, no item icon: tilemap_no_item), the goods' names and
 * descriptions (TEXT_BANK_UNDERGROUND_GOODS; a description at CloseDescription + good − 1), their money prices. A good is
 * bought one at a time: A asks to confirm at once (no quantity window), the goods PC's 200 refuse (bank 543 #12), and
 * "We'll send the … to your PC." (#11). Rules: services `buyGood`. Rows name a good as `good:<id>` (`MartView.goods`).
 */
import type { Button, Id } from '@opensinnoh/core';
import type { MartView } from '@opensinnoh/contracts';
import { buyGood, decorStock, goodPrice } from '@opensinnoh/services';
import { menuSe, type MenuContext } from './context.ts';
import { plainText } from './strings.ts';
import { moveCursor, tapIndex, type Screen, type Step } from './stack.ts';

type Input = { button: Button } | { tap: string };

type Phase =
  | { kind: 'menu' }
  | { kind: 'list' }
  | { kind: 'message'; pages: string[]; page: number; then: () => Phase }
  | { kind: 'confirm'; good: number; yes: boolean }
  | { kind: 'exit' };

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
  let menuMessage: string | null = request.greeting;
  let cursor = 0;
  const message = (pages: string[], then: () => Phase): Phase => ({ kind: 'message', pages, page: 0, then });
  const toList = (): Phase => ({ kind: 'list' });
  const toMenu = (): Phase => {
    mode = 'menu';
    menuMessage = t.t('martAnythingElse');
    return { kind: 'menu' };
  };

  const pickRow = (row: number): Phase => {
    menuSe(ctx, 1500);
    cursor = row;
    const good = stock[row];
    if (good === undefined) return toMenu();
    if (ctx.state.money < price(good)) return message([t.t('martNoMoney')], toList);
    return { kind: 'confirm', good, yes: true };
  };
  const pickMenu = (i: number): Phase => {
    menuSe(ctx, 1500);
    menuCursor = i;
    if (i === 0) {
      mode = 'buy';
      cursor = 0;
      menuMessage = null;
      return toList();
    }
    mode = 'exit';
    return { kind: 'exit' };
  };
  const answer = (p: Extract<Phase, { kind: 'confirm' }>, yes: boolean): Phase => {
    menuSe(ctx, 1500);
    if (!yes) return toList();
    const r = buyGood(ctx.state, ctx.registries, p.good, request.countVar);
    if (!r.ok) return message([t.t(r.reason === 'money' ? 'martNoMoney' : 'martGoodsFull')], toList);
    menuSe(ctx, 1604);
    return message(t.pages('martGoodSent', name(p.good)), toList);
  };

  const press = (b: Button): Phase | 'close' => {
    const p = phase;
    switch (p.kind) {
      case 'menu':
        if (b === 'up' || b === 'down') menuCursor = moveCursor(menuCursor, MENU.length, 1, b);
        else if (b === 'a') return pickMenu(menuCursor);
        else if (b === 'b') return pickMenu(MENU.length - 1);
        return p;
      case 'list':
        if (b === 'up' || b === 'down') cursor = moveCursor(cursor, stock.length + 1, 1, b);
        else if (b === 'a') return pickRow(cursor);
        else if (b === 'b') return toMenu();
        return p;
      case 'message':
        if (b !== 'a' && b !== 'b') return p;
        menuSe(ctx, 1500);
        if (p.page + 1 < p.pages.length) return { ...p, page: p.page + 1 };
        return p.then();
      case 'confirm':
        if (b === 'up' || b === 'down') return { ...p, yes: !p.yes };
        if (b === 'a') return answer(p, p.yes);
        if (b === 'b') return toList();
        return p;
      case 'exit':
        return b === 'a' || b === 'b' ? 'close' : p;
    }
  };

  const tap = (id: string): Phase | 'close' => {
    const p = phase;
    if (p.kind === 'message') return id === 'next' || id === 'back' ? press('a') : p;
    if (p.kind === 'exit') return id === 'next' || id === 'back' ? 'close' : p;
    if (p.kind === 'menu') {
      if (id === 'back') return pickMenu(MENU.length - 1);
      const n = tapIndex(id, 'menu');
      return n !== null && n >= 0 && n < MENU.length ? pickMenu(n) : p;
    }
    if (p.kind === 'list') {
      if (id === 'cancel' || id === 'back') return toMenu();
      const n = tapIndex(id, 'row');
      return n !== null && n >= 0 && n < stock.length ? pickRow(n) : p;
    }
    if (id === 'yes' || id === 'no') return answer(p, id === 'yes');
    if (id === 'back') return toList();
    return p;
  };

  return {
    view(): MartView {
      const p = phase;
      const focused = p.kind === 'confirm' ? p.good : (stock[cursor] ?? null);
      let msg: MartView['message'] = null;
      if (p.kind === 'menu' && menuMessage) msg = { text: menuMessage, waiting: false };
      else if (p.kind === 'message') msg = { text: p.pages[p.page]!, waiting: true };
      else if (p.kind === 'confirm') msg = { text: t.t('martConfirm', name(p.good), '1', String(price(p.good))), waiting: false };
      else if (p.kind === 'exit') msg = { text: t.t('martComeAgain'), waiting: true };
      return {
        app: 'mart',
        mode,
        menu: MENU.map((k) => t.t(k)),
        menuCursor,
        money: { label: t.t('martMoney'), value: t.t('martMoneyValue', String(ctx.state.money)) },
        goods: true,
        message: msg,
        rows: mode === 'buy' ? stock.map((g) => ({ item: goodId(g), label: name(g), right: t.t('martPrice', String(price(g))) })) : [],
        cancel: t.t('martCancel'),
        cursor,
        pockets: [],
        pocket: 0,
        item: focused !== null && mode === 'buy' ? { id: goodId(focused), name: name(focused), description: bankText(descriptions + focused - 1) } : null,
        quantity: null,
        yesNo: p.kind === 'confirm' ? { yes: t.t('martYes'), no: t.t('martNo'), cursor: p.yes ? 0 : 1 } : null,
      };
    },
    input(i: Input): Step {
      const before = phase;
      const oldCursor = cursor;
      const oldMenu = menuCursor;
      const next = 'tap' in i ? tap(i.tap) : press(i.button);
      if (next === 'close') return { close: { app: 'mart' } };
      if (before.kind === 'list' && next.kind === 'list' && oldCursor !== cursor) menuSe(ctx, 1592);
      else if (before.kind === 'menu' && next.kind === 'menu' && oldMenu !== menuCursor) menuSe(ctx, 1500);
      else if (before.kind === 'confirm' && next.kind === 'confirm' && before.yes !== next.yes) menuSe(ctx, 1500);
      phase = next;
      return;
    },
  };
}
