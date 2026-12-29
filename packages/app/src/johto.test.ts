import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goWithoutHeartGold, heartGoldGone, JOHTO_KEY, johtoAdded, johtoOn, keepJohto, settleJohto, storeJohto, turnOnJohto } from './johto.ts';
import { MODS_KEY, storeMods, turnedOff, waitingMods } from './mods-store.ts';

const stored = new Map<string, string>();
const mods = () => JSON.parse(stored.get(MODS_KEY) ?? 'null') as string[] | null;

beforeEach(() => {
  stored.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) });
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

describe('Johto chosen, and off when Platinum opens', () => {
  it('waits when the game left it off: v0.36.0 beside Aurora Isle, or with its HeartGold import', () => {
    for (const heartGold of [true, false]) {
      stored.clear();
      stored.set(MODS_KEY, '["aurora-isle","fogbound-valley"]');
      stored.set(JOHTO_KEY, 'on');
      settleJohto(heartGold);
      expect(waitingMods(null).waiting).toEqual(['johto']);
      expect(stored.get(JOHTO_KEY)).toBe('on');
    }
  });

  it('stays off when the player turned it off: in Options, or with "Start without mods" in this version or an older one', () => {
    stored.set(JOHTO_KEY, 'off');
    settleJohto(true);
    expect(waitingMods(null).waiting).toEqual([]);
    expect(turnedOff(null)).toEqual(['johto']);
    // v0.36.x: nothing on, the switch still on.
    stored.set(MODS_KEY, '[]');
    stored.set(JOHTO_KEY, 'on');
    settleJohto(true);
    expect(stored.get(JOHTO_KEY)).toBe('off');
    // Now, also with HeartGold gone the next time.
    for (const heartGold of [true, false]) {
      turnOnJohto();
      storeMods([], null);
      settleJohto(heartGold);
      expect(stored.get(JOHTO_KEY)).toBe('off');
      expect(waitingMods(null).waiting).toEqual([]);
    }
  });

  it('goes back to its place when HeartGold is added on the ROM page', () => {
    stored.set(MODS_KEY, '["aurora-isle"]');
    stored.set('lantern-nds:mods-aside', '["johto","aurora-isle","fogbound-valley"]');
    stored.set(JOHTO_KEY, 'on');
    johtoAdded();
    expect(mods()).toEqual(['johto', 'aurora-isle']);
    expect(waitingMods(null).waiting).toEqual(['fogbound-valley']);
  });
});

it('HeartGold is missing when an update took it, not when the player removed it or never had it', () => {
  expect(heartGoldGone(false)).toBe(false);
  keepJohto();
  expect(heartGoldGone(true)).toBe(false);
  expect(heartGoldGone(false)).toBe(true);
  goWithoutHeartGold();
  expect(heartGoldGone(false)).toBe(false);
  // Added again, then taken by the next update.
  expect(heartGoldGone(true)).toBe(false);
  expect(heartGoldGone(false)).toBe(true);
});
