import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { forgetChecked, rememberChecked, wasChecked } from './checked-import.ts';

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

const BUILD = 'https://example.test/assets/game-view-DbN2-_x1.js';

it('an import is checked once by a build: another import, another build and a start that failed check again', () => {
  expect(wasChecked('rom:1', BUILD)).toBe(false);
  rememberChecked('rom:1', BUILD);
  expect(wasChecked('rom:1', BUILD)).toBe(true);
  expect(wasChecked('rom:2', BUILD)).toBe(false);
  expect(wasChecked('rom:1', BUILD.replace('DbN2', 'AbN2'))).toBe(false);
  forgetChecked();
  expect(wasChecked('rom:1', BUILD)).toBe(false);
});

it('the dev server, whose files keep their names when they change, checks every time', () => {
  const dev = 'http://localhost:5173/packages/app/src/game-view.ts?t=1';
  rememberChecked('rom:1', dev);
  expect(wasChecked('rom:1', dev)).toBe(false);
});
