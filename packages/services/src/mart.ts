/**
 * Mart rules (decomp scrcmd_shop.c, overlay007/shop_menu.c; selling: applications/bag/main.c). Headless:
 * the mart menu model (packages/menus) calls these, and so may scripts and tests. Money is clamped as
 * TrainerInfo_TakeMoney / GiveMoney do.
 */
import { goodsPcHasRoom, tryAddGoodPc, underground, type Id } from '@opensinnoh/core';
import { canGiveItem, giveItem, itemCount, MONEY_MAX, newGameRecord, takeItem, type GameState, type Item, type Mart, type Registries, type UndergroundTables } from '@opensinnoh/contracts';
import { addToGameRecord } from './score.ts';
import { RECORD_MONEY_SPENT } from './seals.ts';

/** At most this many of one item per purchase or sale (decomp shop_menu.c, bag/main.c: capped at 99). */
export const MAX_TRANSACTION = 99;
/** Buying this many of `NewGame.pokeBall` at once adds one `premierBall` (decomp Shop_FinishPurchase). */
export const PREMIER_BALL_MIN = 10;
/** Decomp SystemVars_IncrementDepartmentStoreBuyCount: the counter stops here. */
export const PURCHASE_COUNT_MAX = 10000;

function item(registries: Registries, id: Id): Item {
  const rec = registries.items.get(id);
  if (!rec) throw new Error(`mart: unknown item ${id}`);
  return rec;
}

/** The items a mart shows for a badge count, in stock order (decomp ScrCmd_PokeMartCommon; specialty marts list 0). */
export function martStock(mart: Mart, badges: number): Id[] {
  return mart.items.filter((e) => e.minBadges <= badges).map((e) => e.item);
}

/** How many the player can buy at once: what the money pays for, at most 99 (decomp Shop_SelectBuyMenu). 0 = not enough money. */
export function maxBuy(state: GameState, registries: Registries, id: Id): number {
  const price = item(registries, id).price;
  if (price === 0) throw new Error(`mart: ${id} has no price`);
  return Math.min(MAX_TRANSACTION, Math.floor(state.money / price));
}

/** Decomp RECORD_UNK_050: the Premier Balls given with ten Poké Balls. */
const RECORD_PREMIER_BALLS = 50;

export type BuyResult = { ok: true; premierBall: boolean } | { ok: false; reason: 'money' | 'room' };

/**
 * Buys `count` (decomp Shop_ShowPurchaseMessage → Shop_ConfirmItemPurchase → Shop_FinishPurchase): refused
 * when the money does not cover it or the bag has no room; else the items go into the bag, the money is
 * taken, the purchase counter (Veilstone) counts one, and 10+ Poké Balls add a Premier Ball when it fits.
 */
export function buy(state: GameState, registries: Registries, id: Id, count: number, countVar: Id | null): BuyResult {
  if (!Number.isInteger(count) || count < 1 || count > MAX_TRANSACTION) throw new Error(`mart: buy count ${count}`);
  const total = item(registries, id).price * count;
  if (total > state.money) return { ok: false, reason: 'money' };
  if (!canGiveItem(state, registries, id, count)) return { ok: false, reason: 'room' };
  giveItem(state, registries, id, count);
  state.money = Math.max(0, state.money - total);
  countPurchase(state, registries, countVar);
  const game = newGameRecord(registries);
  const premierBall = !!game.premierBall && id === game.pokeBall && count >= PREMIER_BALL_MIN && giveItem(state, registries, game.premierBall, 1);
  // HeartGold's base has no record tables yet: no records are kept there (menus evolution.ts logs it).
  if (game.gameRecords) {
    addToGameRecord(state, registries, RECORD_MONEY_SPENT, total);
    if (premierBall) addToGameRecord(state, registries, RECORD_PREMIER_BALLS, 1);
  }
  return { ok: true, premierBall };
}

/** Decomp SystemVars_IncrementDepartmentStoreBuyCount: the Veilstone Department Store's counter, up to 10000. */
function countPurchase(state: GameState, registries: Registries, countVar: Id | null): void {
  if (!countVar) return;
  const def = registries.vars.get(countVar);
  if (!def) throw new Error(`mart: unknown purchase counter ${countVar}`);
  const next = Math.min(PURCHASE_COUNT_MAX, (state.vars[countVar] ?? def.initial) + 1);
  if (next === def.initial) delete state.vars[countVar];
  else state.vars[countVar] = next;
}

function undergroundTables(registries: Registries): UndergroundTables {
  const t = newGameRecord(registries).underground;
  if (!t) throw new Error('decoration mart: the packs have no Underground (NewGame.underground)');
  return t;
}

/** A decoration mart's goods (decomp VeilstoneDeptStoreDecorationStocks[martID]). */
export function decorStock(registries: Registries, mart: number): number[] {
  const stock = undergroundTables(registries).decorMarts[mart];
  if (!stock) throw new Error(`decoration mart: no stock ${mart}`);
  return stock;
}

/** A good's money price (decomp Good_GetMoneyPrice); a good without one is not sold. */
export function goodPrice(registries: Registries, good: number): number {
  const price = undergroundTables(registries).goods[good]?.money;
  if (!price) throw new Error(`decoration mart: good ${good} has no price`);
  return price;
}

/**
 * The decoration counter's purchase (decomp Shop_SelectBuyMenu → Shop_ShowPurchaseMessage → Shop_ConfirmItemPurchase,
 * MART_TYPE_DECOR): one good at a time, refused when the money does not cover it or the goods PC is full
 * (Underground_GetGoodsCountPC == MAX_GOODS_PC_SLOTS); else the good goes into the goods PC, the money is taken,
 * RECORD_MONEY_SPENT grows and the store's counter counts one. The state has its Underground block (the script command
 * makes it).
 */
export function buyGood(state: GameState, registries: Registries, good: number, countVar: Id | null): { ok: true } | { ok: false; reason: 'money' | 'room' } {
  const price = goodPrice(registries, good);
  if (price > state.money) return { ok: false, reason: 'money' };
  const u = underground(state);
  if (!goodsPcHasRoom(u)) return { ok: false, reason: 'room' };
  tryAddGoodPc(u, good);
  state.money -= price;
  addToGameRecord(state, registries, RECORD_MONEY_SPENT, price);
  countPurchase(state, registries, countVar);
  return { ok: true };
}

/** Whether the mart buys it: not a key item kind (decomp ITEM_PARAM_PREVENT_TOSS) and priced. */
export function canSell(registries: Registries, id: Id): boolean {
  const rec = item(registries, id);
  return !rec.preventToss && rec.price !== 0;
}

/** What the mart pays for one: half the price (decomp `soldItemPrice >>= 1`). */
export function sellPrice(registries: Registries, id: Id): number {
  return item(registries, id).price >> 1;
}

/** How many the player can sell at once: the bag's count, at most 99 (decomp ShowSaleCountValueWindow). */
export function maxSell(state: GameState, id: Id): number {
  return Math.min(MAX_TRANSACTION, itemCount(state, id));
}

/** Sells `count` (decomp ResolveSale): the items leave the bag and half their price is paid, up to the money cap. */
export function sell(state: GameState, registries: Registries, id: Id, count: number): void {
  if (!canSell(registries, id)) throw new Error(`mart: ${id} cannot be sold`);
  const price = sellPrice(registries, id);
  if (!Number.isInteger(count) || count < 1 || count > maxSell(state, id)) throw new Error(`mart: sell count ${count} of ${id} (have ${itemCount(state, id)})`);
  takeItem(state, id, count);
  state.money = Math.min(MONEY_MAX, state.money + price * count);
}
