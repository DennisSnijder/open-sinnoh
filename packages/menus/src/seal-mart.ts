/**
 * The seal mart (decomp overlay007/shop_menu.c, MART_TYPE_SEAL; ScrCmd_PokeMartSeal): the Sunyshore Market seal merchant.
 * The mart's screen with BUY / SEE YA! only (Shop_InitContextMenu), the seal names (bank 12 by the seal table's
 * `name`), the descriptions (bank 542 by `description`), no item icon (tilemap_no_item), the table's prices, "In Bag"
 * counting the seals owned, the quantity window (at most 99 and what the money buys), the Seal Case's 99 refusal
 * (bank 543 #14, Shop_ShowPurchaseMessage), and "You placed the … in the Seal Case." (#13, plural for more than one).
 * Rules: services `buySeals`. Rows name a seal as `seal:<id>` (contracts `MartView.seals`).
 */
import type { Button, Id } from '@opensinnoh/core';
import type { MartView } from '@opensinnoh/contracts';
import { buySeals, canGiveOrTakeSeal, maxBuySeals, sealPrice, sealsOwned, sealTables } from '@opensinnoh/services';
import { menuDialog, menuSe, type MenuContext } from './context.ts';
import type { Text } from './dialog.ts';
import { moveCursor, stepCount, tapIndex, type Screen, type Step } from './stack.ts';

type Input = { button: Button } | { tap: string };

type Phase =
  | { kind: 'menu' }
  | { kind: 'list' }
  | { kind: 'qty'; seal: number; count: number; max: number }
  /** The clerk speaks (the dialog). */
  | { kind: 'talk'; seal: number | null };

const MENU = ['martBuy', 'martSeeYa'] as const;
const pad = (n: number) => String(n).padStart(5, '0');
/** TEXT_BANK_BALL_SEAL_NAMES (12), _PLURAL (13), TEXT_BANK_UNK_0542 (the shop's descriptions). */
export const sealNameText = (nameIndex: number, plural = false) => `pl_msg_000000${plural ? 13 : 12}_${pad(nameIndex)}`;
const descriptionText = (n: number) => `pl_msg_00000542_${pad(n)}`;
const sealId = (seal: number): Id => `seal:${seal}`;

export function sealMartScreen(ctx: MenuContext, request: { seals: number; greeting: string | null }): Screen {
  const t = ctx.text;
  const tables = sealTables(ctx.registries);
  const stock = tables.marts[request.seals];
  if (!stock) throw new Error(`seal mart: no stock ${request.seals}`);
  for (const id of stock) sealPrice(ctx.registries, id);
  const type = (seal: number) => tables.types[seal]!;
  const name = (seal: number, count = 1) => t.message(sealNameText(type(seal).name, count > 1));
  let mode: MartView['mode'] = 'menu';
  let phase: Phase = { kind: 'menu' };
  let menuCursor = 0;
  const dialog = menuDialog(ctx, { yes: t.t('martYes'), no: t.t('martNo') });
  let cursor = 0;
  const talk = (seal: number | null = null) => void (phase = { kind: 'talk', seal });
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
    const seal = stock[row];
    if (seal === undefined) return toMenu();
    const max = maxBuySeals(ctx.state, ctx.registries, seal);
    if (max === 0) return message(t.print('martNoMoney'));
    talk(seal);
    return dialog.tell(t.print('martHowMany', name(seal)), () => void (phase = { kind: 'qty', seal, count: 1, max }));
  };
  const setCount = (p: Extract<Phase, { kind: 'qty' }>, b: Button) => {
    const next = stepCount(p.count, p.max, b);
    if (next !== p.count) menuSe(ctx, 1592);
    p.count = next;
  };
  const pickCount = ({ seal, count }: Extract<Phase, { kind: 'qty' }>): Step => {
    menuSe(ctx, 1500);
    // Decomp Shop_ShowPurchaseMessage: SealCase_CheckSealCount before asking.
    if (!canGiveOrTakeSeal(ctx.state.sealCase, seal, count)) return message(t.print('martSealFull'));
    talk(seal);
    return dialog.confirm(t.print('martConfirm', name(seal), String(count), String(sealPrice(ctx.registries, seal) * count)), (yes) => {
      if (!yes) return toList();
      menuSe(ctx, 1604);
      return message(t.print('martSealPlaced', name(seal, count)), () => {
        const r = buySeals(ctx.state, ctx.registries, seal, count);
        if (!r.ok) throw new Error(`seal mart: ${count} of seal ${seal} could not be bought (${r.reason})`);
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
      if (n !== null && n >= 0 && n < MENU.length) return pickMenu(n);
    } else if (p.kind === 'list') {
      const n = tapIndex(id, 'row');
      if (n !== null && n >= 0 && n < stock.length) return pickRow(n);
    } else if (p.kind === 'qty') {
      const m = /^qty:([+-])(1|10)$/.exec(id);
      if (m) setCount(p, m[2] === '1' ? (m[1] === '+' ? 'up' : 'down') : m[1] === '+' ? 'right' : 'left');
      else if (id === 'ok') return pickCount(p);
    }
    return;
  };

  return {
    view(): MartView {
      const p = phase;
      const focused = p.kind === 'qty' ? p.seal : ((p.kind === 'talk' ? p.seal : null) ?? stock[cursor] ?? null);
      return {
        app: 'mart',
        mode,
        menu: mode === 'menu' && p.kind !== 'menu' ? [] : MENU.map((k) => t.t(k)),
        menuCursor,
        money: { label: t.t('martMoney'), value: t.t('martMoneyValue', String(ctx.state.money)) },
        seals: true,
        message: dialog.message() ?? (p.kind === 'menu' && request.greeting !== null ? { text: request.greeting, waiting: false } : null),
        rows: mode === 'buy' ? stock.map((s) => ({ item: sealId(s), label: name(s), right: t.t('martPrice', String(sealPrice(ctx.registries, s))) })) : [],
        cancel: t.t('martCancel'),
        cursor,
        pockets: [],
        pocket: 0,
        item: focused !== null && mode === 'buy' ? { id: sealId(focused), name: name(focused), description: t.message(descriptionText(type(focused).description)) } : null,
        quantity:
          p.kind === 'qty'
            ? {
                count: t.t('martCount', String(p.count).padStart(2, '0')),
                total: t.t('martTotal', String(sealPrice(ctx.registries, p.seal) * p.count)),
                inBag: t.t('martInBag', String(sealsOwned(ctx.state.sealCase, p.seal))),
              }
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
