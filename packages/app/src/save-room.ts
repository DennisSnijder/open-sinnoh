/**
 * The player's save store. A save comes before the kept HeartGold ROM (kept-rom.ts): when the browser has no room for it,
 * that ROM goes and the save is written once more.
 */
import { IndexedDbSaveStore, SaveStorageFullError } from '@opensinnoh/game';
import { freeHeartGold } from './kept-rom.ts';

export class RoomySaveStore extends IndexedDbSaveStore {
  override async change(slots: Readonly<Record<string, string | null>>): Promise<void> {
    try {
      await super.change(slots);
    } catch (e) {
      if (!(e instanceof SaveStorageFullError) || !(await freeHeartGold())) throw e;
      await super.change(slots);
    }
  }
}
