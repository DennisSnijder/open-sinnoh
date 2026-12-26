import { expect, it } from 'vitest';
import type { AppView, InputFrame } from '@opensinnoh/contracts';
import type { Button } from '@opensinnoh/core';
import type { DrawContext } from './apps.ts';
import { turned, turnedTo, turnInput } from './turn.ts';

const room = (width: number, height: number) => ({ size: { width, height }, compact: false }) as DrawContext;
const press = (...pressed: Button[]) => ({ pressed, held: pressed, touch: null }) as InputFrame;
const compare = { app: 'storage', compare: {} } as AppView;
const cry = { app: 'pokedex', screen: 'entry', cry: {} } as AppView;

/** A pair on a phone held sideways, from its first screen: what a press shows, and what of it the app still gets. */
function pair(v: AppView) {
  const taps: string[] = [];
  const step = (...b: Button[]) => turnInput(press(...b), v, false, (id) => taps.push(id)).pressed;
  turnInput(press(), null, false, () => {});
  step();
  turnedTo(room(524, 390));
  return { step, taps };
}

it('the compare page turns on X and back on X, B or left, and A shows its next page', () => {
  const { step, taps } = pair(compare);
  expect([step('left'), turned()]).toEqual([['left'], 'first']);
  for (const back of ['x', 'b', 'left'] as const) {
    expect([step('x'), turned()]).toEqual([[], 'second']);
    expect([step('down'), step('a'), turned()]).toEqual([[], [], 'second']);
    expect([step(back), turned()]).toEqual([[], 'first']);
  }
  expect(taps).toEqual(['compare:page', 'compare:page', 'compare:page']);
  // Left again: the next visit starts on the boxes.
  step('x');
  turnInput(press(), null, false, () => {});
  expect(turned()).toBe('first');
});

it("the cry's machine keeps its own controls; X or B goes back to the page", () => {
  const { step } = pair(cry);
  step('x');
  expect([step('left'), step('a'), step('down'), turned()]).toEqual([['left'], ['a'], ['down'], 'second']);
  expect([step('b'), turned(), step('b')]).toEqual([[], 'first', ['b']]);
});

it('nothing turns where both screens have room, or in the Modern menus', () => {
  pair(cry);
  expect(turnedTo(room(1280, 800))).toBeNull();
  expect(turnInput(press('x'), cry, false, () => {}).pressed).toEqual(['x']);
  turnedTo(room(524, 390));
  expect(turnInput(press('x'), cry, true, () => {}).pressed).toEqual(['x']);
});
