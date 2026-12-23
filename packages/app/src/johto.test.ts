import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JOHTO_KEY, johtoAdded, johtoOn, keepJohto, storeJohto, turnOnJohto } from './johto.ts';
import { MODS_KEY } from './mods-store.ts';

const stored = new Map<string, string>();
const mods = () => JSON.parse(stored.get(MODS_KEY) ?? 'null') as string[] | null;

beforeEach(() => {
  stored.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());

describe('Johto on the ROM page', () => {
  it('goes on when a new player adds HeartGold, after the mods already on', () => {
    expect(johtoOn()).toBe(false);
    expect(johtoAdded()).toBe(true);
    expect(mods()).toEqual(['johto']);
    expect(stored.get(JOHTO_KEY)).toBe('on');

    stored.clear();
    stored.set(MODS_KEY, '["fogbound-valley"]');
    expect(johtoAdded()).toBe(true);
    expect(mods()).toEqual(['fogbound-valley', 'johto']);
  });

  it('is not switched on for a player who added HeartGold before it was offered: an update asks for the ROM again', () => {
    // The start after the update finds the old import, with Johto off.
    keepJohto();
    expect(stored.get(JOHTO_KEY)).toBe('off');
    expect(johtoAdded()).toBe(false);
    expect(mods()).toBeNull();
    // The offer, taken.
    turnOnJohto();
    expect(mods()).toEqual(['johto']);
    expect(johtoAdded()).toBe(true);
    expect(mods()).toEqual(['johto']);
  });

  it('comes back on with HeartGold when it was on, though the game opened without it in between', () => {
    stored.set(MODS_KEY, '["johto"]');
    keepJohto();
    // The game opened without the add-on: Johto is dropped from the list (game-view.ts), and a later start keeps the choice.
    stored.set(MODS_KEY, '[]');
    keepJohto();
    expect(stored.get(JOHTO_KEY)).toBe('on');
    expect(johtoAdded()).toBe(true);
    expect(mods()).toEqual(['johto']);
  });

  it('stays off once it was turned off in Options', () => {
    johtoAdded();
    stored.set(MODS_KEY, '[]');
    storeJohto(false);
    expect(johtoAdded()).toBe(false);
    expect(mods()).toEqual([]);
  });

  it('a list that cannot be read counts as none on', () => {
    stored.set(MODS_KEY, 'nonsense');
    expect(johtoOn()).toBe(false);
    expect(johtoAdded()).toBe(true);
    expect(mods()).toEqual(['johto']);
  });
});
