import { expect, it } from 'vitest';
import { cameraTranslation, Card } from './spear-app.ts';
it('the native camera helper translates on N−1 calls with truncated signed fx32 steps', () => {
  expect(cameraTranslation(-46, 60)).toBe(-45.2294921875);
  expect(cameraTranslation(70, 60)).toBe(68.82373046875);
  expect(cameraTranslation(-80, 90)).toBe(-79.091796875);
});

it('a card stands on its first picture until it is given moves, and keeps the last one after them', () => {
  const actor = { tick: 0, position: [1, 0, 60] as [number, number, number] };
  const card = new Card(actor);
  const run = (calls: number) => Array.from({ length: calls }, () => (card.step(), actor.tick / 4));
  expect(new Set(run(200))).toEqual(new Set([0]));
  card.play([[4, 4, 4, 4], 1, 0], [[1, 2, 3, 2], 2, 0.25]);
  const shown = run(200).slice(3);
  expect(shown.filter((p, i) => p !== shown[i - 1])).toEqual([4, 1, 2, 3, 2, 1, 2, 3, 2]);
  expect(shown.at(-1)).toBe(2);
  // It stands until its first picture, and on the call that ends a cycle.
  expect(actor.position).toEqual([1, 0, 60 + 0.25 * 27]);
});
