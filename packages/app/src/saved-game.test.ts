import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IndexedDbSaveStore } from '@opensinnoh/game';
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { hasSavedGame, LEFT_KEY, savedGame, SAVES_DB, SUSPEND_SLOT } from './saved-game.ts';

const save = {} as SaveEnvelope;
beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()));
afterEach(() => vi.unstubAllGlobals());

describe('the save the ROM page exports', () => {
  it('is what CONTINUE would go on from: the save, a later place, else an earlier save', async () => {
    expect(await savedGame()).toBeNull();
    vi.stubGlobal('indexedDB', new IDBFactory());
    const store = new IndexedDbSaveStore(SAVES_DB);
    const at = (tick: number) => JSON.stringify({ state: { tick, seed: 1 } });
    await store.change({ 'main:demo': at(1), 'before-mods': at(5) });
    expect(await savedGame()).toBe(at(5));
    await store.change({ main: at(10), [SUSPEND_SLOT]: at(8) });
    expect(await savedGame()).toBe(at(10));
    await store.change({ [SUSPEND_SLOT]: at(20) });
    expect(await savedGame()).toBe(at(20));
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === LEFT_KEY + SUSPEND_SLOT ? at(30) : null) });
    expect(await savedGame()).toBe(at(30));
  });
});

describe('whether this browser keeps a save', () => {
  it('no, on a first visit', async () => {
    expect(await hasSavedGame()).toBe(false);
  });

  it('a save, or only the place the game was left at', async () => {
    for (const slot of ['main', SUSPEND_SLOT]) {
      vi.stubGlobal('indexedDB', new IDBFactory());
      const store = new IndexedDbSaveStore(SAVES_DB);
      await store.put(slot, save);
      expect(await hasSavedGame(), slot).toBe(true);
      await store.remove(slot);
      expect(await hasSavedGame(), slot).toBe(false);
    }
  });

  it('a place a page left on its way out, and never the demo\'s save', async () => {
    await new IndexedDbSaveStore(SAVES_DB).put('main:demo', save);
    expect(await hasSavedGame()).toBe(false);
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === LEFT_KEY + SUSPEND_SLOT ? '{}' : null) });
    expect(await hasSavedGame()).toBe(true);
  });
});
