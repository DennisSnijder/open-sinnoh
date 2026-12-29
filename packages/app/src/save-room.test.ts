/** A save that finds no room takes that of the kept HeartGold ROM. */
import 'fake-indexeddb/auto';
import { IndexedDbSaveStore, SaveStorageFullError } from '@opensinnoh/game';
import { beforeEach, expect, it, vi } from 'vitest';
import { RoomySaveStore } from './save-room.ts';

let kept: boolean;
/** The device: with room, full until the ROM is gone, or full for good. */
let disk: 'room' | 'full' | 'stuffed';
vi.mock('./kept-rom.ts', () => ({ freeHeartGold: async () => [kept, (kept = false)][0] }));

beforeEach(() => {
  const change = IndexedDbSaveStore.prototype.change;
  vi.spyOn(IndexedDbSaveStore.prototype, 'change').mockImplementation(async function (this: IndexedDbSaveStore, slots) {
    if (disk === 'stuffed' || (disk === 'full' && kept)) throw new SaveStorageFullError(new Error('full'));
    return change.call(this, slots);
  });
  return () => vi.restoreAllMocks();
});

it('is written once the ROM is gone, and refused as before when there is none or it is not enough', async () => {
  const store = new RoomySaveStore('save-room');
  disk = 'room';
  kept = true;
  await store.change({ main: 'one' });
  expect(kept).toBe(true);
  disk = 'full';
  await store.change({ main: 'two' });
  expect([kept, await store.get('main')]).toEqual([false, 'two']);
  disk = 'stuffed';
  await expect(store.change({ main: 'three' })).rejects.toBeInstanceOf(SaveStorageFullError);
  expect(await store.get('main')).toBe('two');
});
