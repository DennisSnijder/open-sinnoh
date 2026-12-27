import { expect, test } from 'vitest';
import type { InputFrame } from '@opensinnoh/contracts';
import { SetupFlow } from './setup.ts';

test('the setup\'s HeartGold question starts at Skip: pressing A through it adds no ROM', () => {
  const answers: [string, number][] = [];
  const setup = new SetupFlow({
    questions: ['reports', 'addon', 'textSpeed'],
    textSpeed: () => 1,
    textDelay: () => 1,
    answer: (q, choice) => void answers.push([q, choice]),
    pickAddon: () => {
      throw new Error('asked for a ROM');
    },
  });
  const a = { held: ['a'], pressed: ['a'] } as unknown as InputFrame;
  for (let i = 0; i < 3; i++) setup.tick(a);
  expect(answers).toEqual([['reports', 0], ['addon', 1], ['textSpeed', 1]]);
});
