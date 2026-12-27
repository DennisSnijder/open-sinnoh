/**
 * The camera of every shop (decomp overlay007/shop_menu.c, SHOP_STATE_INIT_CAMERA to MOVE_CAMERA_BACK): after BUY the field's
 * camera slides right, 8 units a tick, so the counter stays beside the list, which opens once it is there; leaving the list
 * slides it back before the shop goes on. No window stands meanwhile (Shop_InitCamera closes the menu), and input waits.
 * SELL (the bag) moves nothing.
 */
import type { MartView } from '@opensinnoh/contracts';
import type { MenuContext } from './context.ts';
import type { Screen } from './stack.ts';

const UNITS = 8;

/** A shop's screen with its camera; the screen as it is in a host without a field. */
export function withShopCamera(ctx: MenuContext, shop: Screen): Screen {
  const move = ctx.host.shopCamera;
  if (!move) return shop;
  const steps = ctx.state.player.facing === 'left' ? 8 : 10;
  const mode = () => (shop.view() as MartView).mode;
  /** The camera's x of each tick still to come; the last tick finds it there and goes on. */
  let slide: number[] = [];
  return {
    view() {
      const v = shop.view() as MartView;
      return slide.length ? { ...v, mode: 'exit', menu: [], message: null, rows: [], item: null } : v;
    },
    tick() {
      const x = slide.shift();
      if (x !== undefined) move(x);
      return undefined;
    },
    get dialog() {
      return slide.length ? undefined : shop.dialog;
    },
    input(i) {
      if (slide.length) return;
      const before = mode();
      const step = shop.input(i);
      if (step) return step;
      const at = Array.from({ length: steps + 1 }, (_, n) => UNITS * n);
      if (before === 'menu' && mode() === 'buy') slide = [...at, UNITS * steps];
      else if (before === 'buy' && mode() !== 'buy') slide = [...at.slice(0, -1).reverse(), 0];
      return;
    },
  };
}
