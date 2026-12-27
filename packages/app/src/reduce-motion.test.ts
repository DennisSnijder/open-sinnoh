import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reducedMotion } from '@opensinnoh/render/motion';
import { chooseFlashing, flashingOn, startFlashing } from './flashing.ts';
import { chooseMotion, MOTION_KEY, motionMode, startMotion } from './reduce-motion.ts';

let system = false;
let stored: Map<string, string>;
let dataset: Record<string, string>;
beforeEach(() => {
  system = false;
  stored = new Map();
  dataset = {};
  vi.stubGlobal('matchMedia', () => ({ get matches() { return system; }, addEventListener: () => {} }));
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) });
  vi.stubGlobal('document', { documentElement: { dataset } });
});
afterEach(() => vi.unstubAllGlobals());

it('Reduce motion follows the system until it is on, and is kept', () => {
  startMotion();
  const calm = reducedMotion();
  expect([motionMode(), calm.matches, dataset.motion]).toEqual(['system', false, undefined]);
  system = true;
  expect(calm.matches).toBe(true);
  system = false;
  // One that was asked for before the change reads the new choice too: what already draws stops at once.
  chooseMotion('on');
  expect([motionMode(), calm.matches, dataset.motion, stored.get(MOTION_KEY)]).toEqual(['on', true, 'reduce', 'on']);
  chooseMotion('system');
  expect([motionMode(), calm.matches, dataset.motion, stored.get(MOTION_KEY)]).toEqual(['system', false, undefined, 'system']);
  stored.set(MOTION_KEY, 'on');
  startMotion();
  expect(calm.matches).toBe(true);
});

it('Reduce flashing follows it until the player has chosen that one', () => {
  startFlashing();
  startMotion();
  expect(flashingOn()).toBe(false);
  chooseMotion('on');
  expect(flashingOn()).toBe(true);
  chooseMotion('system');
  expect(flashingOn()).toBe(false);
  chooseFlashing(false);
  chooseMotion('on');
  expect(flashingOn()).toBe(false);
});
