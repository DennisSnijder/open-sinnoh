import { expect, it } from 'vitest';
import { loadOnce } from './load-once.ts';

it('loads once, shares the load under way, and tries again after a failure', async () => {
  const cache = new Map<string, Promise<number>>();
  let asked = 0;
  const answers = [new Error('gone'), 7];
  const load = () => {
    const a = answers[asked++];
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(a!);
  };
  const [one, two] = [loadOnce(cache, 'a', load), loadOnce(cache, 'a', load)];
  expect(two).toBe(one);
  await expect(one).rejects.toThrow('gone');
  expect(await loadOnce(cache, 'a', load)).toBe(7);
  expect(await loadOnce(cache, 'a', load)).toBe(7);
  expect(asked).toBe(2);
});
