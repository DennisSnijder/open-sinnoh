import { expect, it } from 'vitest';
import { swipeStep } from './swipe.ts';

it('a swipe goes sideways: to the left on, to the right back, and a scroll or a tap is none', () => {
  expect(swipeStep(-60, 10)).toBe(1);
  expect(swipeStep(60, -10)).toBe(-1);
  expect(swipeStep(-20, 0)).toBe(0);
  expect(swipeStep(-60, 50)).toBe(0);
  expect(swipeStep(0, 200)).toBe(0);
});
