/** The decoration counter's purchase (decomp shop_menu.c, MART_TYPE_DECOR) on original data. */
import { describe, expect, it } from 'vitest';
import { newUnderground, UNDERGROUND_LIMITS, type Id } from '@opensinnoh/core';
import type { GameState, Registries } from '@opensinnoh/contracts';
import { buyGood, decorStock, goodPrice } from './mart.ts';

const COUNTER = 'test:VAR_COUNTER' as Id;
const registries = {
  newGame: new Map([
    [
      'test:NEW_GAME',
      {
        id: 'test:NEW_GAME',
        underground: { goods: [{ money: 0 }, { money: 0 }, { money: 300 }, { money: 1200 }], decorMarts: [[2, 3]] },
        gameRecords: { highLimit: Array.from({ length: 80 }, () => 0), scoreIncrements: [] },
      },
    ],
  ]),
  vars: new Map([[COUNTER, { id: COUNTER, initial: 0 }]]),
} as unknown as Registries;
const state = (money: number): GameState => ({ money, vars: {}, records: { counts: {} }, underground: newUnderground(1) }) as unknown as GameState;

describe('the decoration counter (Shop_ConfirmItemPurchase, MART_TYPE_DECOR)', () => {
  it('sells the stock at the goods\' money prices; a good without one is not for sale', () => {
    expect(decorStock(registries, 0)).toEqual([2, 3]);
    expect(() => decorStock(registries, 1)).toThrow(/no stock 1/);
    expect(goodPrice(registries, 3)).toBe(1200);
    expect(() => goodPrice(registries, 1)).toThrow(/no price/);
  });

  it('puts one good in the goods PC, takes the money, adds RECORD_MONEY_SPENT and counts the purchase', () => {
    const s = state(1500);
    expect(buyGood(s, registries, 3, COUNTER)).toEqual({ ok: true });
    expect(s.underground!.goodsPc).toEqual([3]);
    expect(s.money).toBe(300);
    expect(s.records.counts[35]).toBe(1200);
    expect(s.vars[COUNTER]).toBe(1);
    expect(buyGood(s, registries, 2, null)).toEqual({ ok: true });
    expect(s.money).toBe(0);
    expect(s.vars[COUNTER]).toBe(1);
  });

  it('refuses when the money falls short or the goods PC holds 200', () => {
    const poor = state(299);
    expect(buyGood(poor, registries, 2, COUNTER)).toEqual({ ok: false, reason: 'money' });
    expect(poor).toMatchObject({ money: 299, vars: {}, records: { counts: {} } });
    const full = state(5000);
    full.underground!.goodsPc = Array.from({ length: UNDERGROUND_LIMITS.goodsPc }, () => 7);
    expect(buyGood(full, registries, 2, COUNTER)).toEqual({ ok: false, reason: 'room' });
    expect(full.money).toBe(5000);
    expect(full.underground!.goodsPc).toHaveLength(UNDERGROUND_LIMITS.goodsPc);
  });
});
