import { expect, it } from 'vitest';
import { HAND_TICKS, handDy } from './pointing-hand.ts';

it('the pointing hand hops 14 px high every 9 ticks, drops at the press and lifts (battle/indicator.c)', () => {
  const at = Array.from({ length: HAND_TICKS.gone }, (_, t) => handDy(t));
  expect(at.slice(0, 10)).toEqual([0, -4, -8, -12, -13, -13, -12, -8, -4, 0]);
  expect(at.slice(27, 36)).toEqual(at.slice(0, 9));
  expect(at.slice(36)).toEqual([-2, -2, 8, 8, 2]);
});
