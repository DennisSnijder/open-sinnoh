/**
 * The Floaroma Flower Shop's accessory exchange (decomp overlay007/accessory_shop.c; behaviour only): the list of
 * accessories beside the berry each one costs, a YES/NO on the pick, and the trade. The table comes from the import
 * (`newGame.accessoryShop`); without it (a build where it was not found) the clerk does nothing and the op is logged.
 */
import { itemCount, takeItem, type InputFrame } from '@opensinnoh/contracts';
import { addAccessory, canFitAccessory } from '@opensinnoh/services';
import { plainMarkup, TextPrinter, toPrintOps } from '@opensinnoh/text';
import { MENU_RESULT, ScriptMenu } from './menu.ts';
import { formatNumber, M1B_BANKS, PADDING_SPACES } from './m1b-ops.ts';
import { measureText } from './ops.ts';
import type { Handler, Runner } from './runner.ts';

/** TEXT_BANK_FLOWER_SHOP and its FlowerShop_Text_* numbers. */
const TEXT = {
  bank: 572, greet: 4, thanks: 5, purchase: 6, confirm: 7, success: 8, notEnough: 9, cantCarry: 10, comeAgain: 11, postSuccess: 12, tradedAll: 13, needed: 17, inBag: 18, exit: 19,
} as const;
const TILE = 8;
/** Window_Add(…, 17, 1, 14, 16, …): the list; Window_Add(…, 1, 11, 14, 6, …): the berry, the berries asked and those in the bag. */
const LIST = { x: 17, y: 1, width: 14 } as const;
const COST = { x: 1 * TILE, y: 11 * TILE, width: 14 * TILE, height: 6 * TILE } as const;
const LINE = 16;
const COUNT_DIGITS = 3;
const SE_CONFIRM = 1500;

export function accessoryShopHandlers(r: Runner): Record<string, Handler> {
  const text = (n: number) => r.textOf(r.bankText(TEXT.bank, n));
  return {
    show_accessory_shop: (t, c) => {
      const goods = [...r.registries.newGame.values()][0]?.accessoryShop;
      if (!goods) {
        r.log.stub('scripts:accessory-shop', "the import has no accessory exchange table (this ROM build's was not found): the Flower Shop trades nothing");
        return 'continue';
      }
      const { fashionCase } = r.state;
      const accessory = (n: number) => r.textOf(r.bankText(M1B_BANKS.accessoryNames, n));
      const berryName = (id: (typeof goods)[number]['berry'], count: number) =>
        count === 1 ? plainMarkup(r.registries.items.get(id)!.name) : r.textOf(r.bankText(M1B_BANKS.itemNamesPlural, r.registries.items.get(id)!.sourceIndex!));

      const list = new ScriptMenu({ x: LIST.x, y: LIST.y }, 0, true, TEXT.bank);
      goods.forEach((g, i) => list.add({ text: accessory(g.accessory), index: i }));
      list.add({ text: text(TEXT.exit), index: MENU_RESULT.cancel });
      list.show('list', (s) => measureText(r, s), 1, LIST.width);

      const say = (n: number, slots: string[] = []) => (r.ui.message = { printer: new TextPrinter(toPrintOps(text(n), slots), { speed: r.textSpeed(), canSpeedUp: true }) });
      const showCost = () => {
        const g = goods[list.current.index];
        if (!g) return void (r.ui.floorWindow = null);
        const count = (n: number) => formatNumber(n, PADDING_SPACES, COUNT_DIGITS);
        const lines = [r.registries.items.get(g.berry)!.name, r.plainSlots(text(TEXT.needed), [undefined, count(g.count)]), r.plainSlots(text(TEXT.inBag), [undefined, undefined, count(itemCount(r.state, g.berry))])];
        r.ui.floorWindow = { view: { ...COST, lines: lines.map((line, i) => ({ text: line, x: 0, y: i * LINE })) }, thread: t, closeVar: null };
      };
      const close = () => {
        r.ui.menu = null;
        r.ui.floorWindow = null;
      };

      /** The step running now; it returns the next one, or true when the shop is left. */
      type Step = (input: InputFrame) => Step | true | null;
      /** A message, then A or B; `slots` stay set through a trade (the messages after the question name them too). */
      const tell = (n: number, next: () => Step | true, slots: string[] = []): Step => {
        say(n, slots);
        return (input) => {
          if (!r.ui.message!.printer.done) return null;
          r.ui.buttonWait = true;
          if (!input.pressed.includes('a') && !input.pressed.includes('b')) return null;
          r.ui.buttonWait = false;
          r.playFieldSe(SE_CONFIRM);
          return next();
        };
      };
      const leave = (n: number) => () => {
        close();
        return tell(n, () => {
          r.ui.message = null;
          return true;
        });
      };
      const allFull = () => goods.every((g) => !canFitAccessory(fashionCase, g.accessory, 1));
      const browse = (): Step => {
        say(TEXT.purchase);
        r.ui.menu = list;
        showCost();
        return (input) => {
          const tap = input.touch?.screen === 'main' && !r.lastTouch ? input.touch : null;
          const before = list.current;
          const picked = list.step(input, tap);
          if (picked !== null || list.current !== before) r.playFieldSe(SE_CONFIRM);
          if (list.current !== before) showCost();
          if (picked === null) return null;
          return picked === MENU_RESULT.cancel ? leave(TEXT.comeAgain)() : ask(goods[picked]!);
        };
      };
      const ask = (g: (typeof goods)[number]): Step => {
        const slots = [berryName(g.berry, g.count), String(g.count), accessory(g.accessory)];
        say(TEXT.confirm, slots);
        let box: { cursor: 0 | 1 } | null = null;
        return (input) => {
          if (!r.ui.message!.printer.done) return null;
          if (!box) {
            box = r.ui.yesNo = { cursor: 0 };
            return null;
          }
          const before = box.cursor;
          let yes: boolean | null = null;
          if (input.pressed.includes('a')) yes = box.cursor === 0;
          else if (input.pressed.includes('b')) yes = false;
          else if (input.pressed.includes('up')) box.cursor = 0;
          else if (input.pressed.includes('down')) box.cursor = 1;
          if (yes !== null || box.cursor !== before) r.playFieldSe(SE_CONFIRM);
          if (yes === null) return null;
          r.ui.yesNo = null;
          return yes ? trade(g, slots) : browse();
        };
      };
      const trade = (g: (typeof goods)[number], slots: string[]): Step => {
        if (itemCount(r.state, g.berry) < g.count) return tell(TEXT.notEnough, browse, slots);
        if (!canFitAccessory(fashionCase, g.accessory, 1)) return tell(TEXT.cantCarry, browse, slots);
        return tell(TEXT.success, () => {
          addAccessory(fashionCase, g.accessory, 1);
          if (!takeItem(r.state, g.berry, g.count)) throw new Error(`accessory shop: ${g.count} ${g.berry} could not be taken`);
          showCost();
          return tell(TEXT.postSuccess, () => (allFull() ? tell(TEXT.tradedAll, leave(TEXT.thanks)) : browse()), slots);
        }, slots);
      };

      let step: Step = tell(TEXT.greet, () => (allFull() ? leave(TEXT.thanks)() : browse()));
      return r.pause(c, (input) => {
        const next = step(input);
        if (next === true) return true;
        if (next) step = next;
        return false;
      });
    },
  };
}
