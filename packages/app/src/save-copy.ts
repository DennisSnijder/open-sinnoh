/**
 * The earlier save (docs/decisions.md, Saves): the last one that something took the place of, in its own slot, where
 * Options › DATA offers it. One copy, never a second save to go back to in play. It is made when a save with other mods
 * replaces it (a game without a mod has no place for what the mod kept: nothing is dropped before the player said yes),
 * when another adventure's does or one with less play (an older file), when a save file is imported, and when the suspend
 * point goes out of the way.
 */
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { saveFromJson, saveToJson, SaveStorageFullError, type IndexedDbSaveStore, type PackChange } from '@opensinnoh/game';
import { readStored, store as storeSetting } from './device-store.ts';
import type { Question } from './question.ts';
import { S } from './strings/index.ts';
import { otherAdventure, pointWins, readSave } from './suspend.ts';

export const COPY_SLOT = 'before-mods'; // from when only a change of mods made one; players' stored data uses it
/** The last save file imported (`stamp`): replaced before it was played, it is no loss, for the player has the file. */
const FILE_KEY = 'lantern-nds:imported-save';

const idOf = (pack: string) => pack.slice(0, pack.lastIndexOf('@'));
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((p) => b.includes(p));

/**
 * Whether the stored copy stays rather than be replaced by `save`, which is to become a save with the packs `next`: it is
 * of the same adventure, and either the same mods' save from as late (a suspend point kept when CONTINUE asked), or it
 * has a mod that is coming back, which `save` was written without.
 */
export function copyStays(copy: string, save: string, next: readonly string[]): boolean {
  const c = readSave(copy);
  const s = readSave(save);
  if (!c || !s || otherAdventure(copy, save)) return false;
  if (sameSet(c.packs, s.packs)) return c.ticks >= s.ticks;
  const has = (packs: readonly string[], id: string) => packs.some((p) => idOf(p) === id);
  return next.some((p) => has(c.packs, idOf(p)) && !has(s.packs, idOf(p)));
}

/** Whether a save that `next` replaces holds what `next` does not: other mods, another adventure, or more play. */
function losesBy(was: string, next: string): boolean {
  const w = readSave(was);
  const n = readSave(next)!;
  return w !== null && (!sameSet(w.packs, n.packs) || otherAdventure(was, next) || w.ticks > n.ticks);
}

/** A save by its moment. */
const stamp = (json: string): string => {
  const s = readSave(json);
  return s ? `${s.savedAt} ${s.ticks}` : '';
};

/** What Options says of the copy: whose it is and when it was saved, the packs in it (`id@version`) and its mods' names by id. */
export interface CopyInfo {
  player: string;
  savedAt: Date;
  packs: string[];
  names: ReadonlyMap<string, string>;
}

export function createSaveCopy(deps: { store: Pick<IndexedDbSaveStore, 'get' | 'change'>; slot: string; saveSlot: string; suspendSlot: string }) {
  const { store, slot, saveSlot, suspendSlot } = deps;
  /** Keeps `save` as the copy unless the one there is worth more; false when the browser has no room for it. */
  const keep = async (save: string, next: readonly string[]): Promise<boolean> => {
    const copy = await store.get(slot);
    if (copy !== undefined && copyStays(copy, save, next)) return true;
    try {
      await store.change({ [slot]: save });
    } catch (e) {
      if (!(e instanceof SaveStorageFullError)) throw e;
      console.warn(`the save that was here before is not kept: ${e.message}`);
      return false;
    }
    return true;
  };
  /** Writes `save` over the one in the save slot, keeping that one first when it holds what `save` does not. False when there was no room for the copy (the save is written all the same). */
  const replace = async (save: SaveEnvelope): Promise<boolean> => {
    const json = saveToJson(save);
    const before = await store.get(saveSlot);
    const kept = before !== undefined && losesBy(before, json) ? await keep(before, readSave(json)!.packs) : true;
    await store.change({ [saveSlot]: json });
    return kept;
  };
  /** Where the player is: the suspend point when it is newer than the save, else the save. */
  const latest = async (): Promise<string | undefined> => {
    const [point, save] = [await store.get(suspendSlot), await store.get(saveSlot)];
    return point !== undefined && (save === undefined || pointWins(point, save)) ? point : save;
  };
  return {
    keep,
    replace,
    latest,
    /**
     * A save file the player chose takes the place of their game: what that was is the copy, and with `intoSlot` (at the
     * title) the file is the save now, all in one write. Without room for it nothing changes (SaveStorageFullError).
     */
    async importing(file: string, intoSlot: boolean): Promise<void> {
      const was = await latest();
      const unplayed = was !== undefined && stamp(was) === readStored(FILE_KEY);
      const kept = was === undefined || unplayed ? {} : { [slot]: was };
      if (was !== undefined || intoSlot) await store.change({ ...kept, ...(intoSlot ? { [saveSlot]: file, [suspendSlot]: null } : {}) });
      const err = storeSetting(FILE_KEY, stamp(file));
      if (err) console.warn(`the imported save is not remembered: ${err}`);
    },
    /** The suspend point goes out of the way (suspend.ts): it is the copy now. */
    aside: (point: string): Promise<void> => store.change({ [slot]: point, [suspendSlot]: null }),
    /**
     * A new game starts, whose suspend point will take the place of `last`, a point newer than the save: that becomes its
     * adventure's save, or the copy when the save is another adventure's.
     */
    async settle(last: string): Promise<void> {
      const save = await store.get(saveSlot);
      if (save !== undefined && otherAdventure(last, save)) await store.change({ [slot]: last });
      else await replace(saveFromJson(last) as SaveEnvelope);
    },
    async info(): Promise<CopyInfo | null> {
      const copy = await store.get(slot);
      const read = copy === undefined ? null : readSave(copy);
      return read && { player: read.player, savedAt: new Date(read.savedAt), packs: read.packs, names: read.names };
    },
    /** Whose copy is newer and further on than what CONTINUE goes on from (`now`), or null: the title says where it is. */
    async ahead(now: string | undefined): Promise<string | null> {
      const text = await store.get(slot);
      const [copy, n] = [text === undefined ? null : readSave(text), now === undefined ? null : readSave(now)];
      if (!copy) return null;
      return now === undefined || (n && !otherAdventure(text!, now) && copy.ticks > n.ticks && copy.savedAt > n.savedAt) ? copy.player : null;
    },
    /** The copy and where the player is change places (the save goes when the suspend point was newer), all in one write. */
    async restore(): Promise<void> {
      const [copy, now] = [await store.get(slot), await latest()];
      await store.change({ [saveSlot]: copy!, [slot]: now ?? null, [suspendSlot]: null });
    },
  };
}
export type SaveCopy = ReturnType<typeof createSaveCopy>;

/** The mods' names as a sentence lists them, by pack id: a mod by its name (its id when nothing here knows it), HeartGold as the player's ROM. */
export function packNames(ids: readonly string[], names: ReadonlyMap<string, string>): string {
  return S.mods.list(ids.map((id) => (id === 'hgss' ? 'HeartGold' : (names.get(id) ?? id))));
}

/** The question before a save loses what mods kept in it (`copied`: the save as it was is kept). */
export function lossQuestion(change: PackChange, names: ReadonlyMap<string, string>, copied: boolean): Question {
  const list = packNames(change.losing, names);
  // A mod that is on again lacks what an older version of it kept.
  const updated = [...change.updated, ...change.added].map(idOf);
  const off = change.losing.some((id) => !updated.includes(id));
  return {
    title: S.modSaves.leave(list, off),
    text: [S.modSaves.leaveText(change.dropped), ...(copied ? [S.modSaves.copied] : []), off ? S.modSaves.keepIt(change.losing.includes('hgss')) : S.modSaves.keepOld].join(' '),
    loss: S.modSaves.leaveLoss(change.dropped),
    yes: S.modSaves.goOn,
    no: S.modSaves.goBack,
  };
}

/**
 * Whether the player goes on with a save that would lose what mods kept in it (`change`, game `savePackChange`): asked
 * unless the one mod that loses it is `asked` (a new version of it, after its own question), then `json`, the save as it was,
 * is kept as the copy (`copy` null: the save is a file of the player's). With no room for that copy the player is asked
 * again, told so. True at once when nothing is lost.
 */
export async function agreeToLoss(o: {
  change: PackChange;
  json: string;
  packs: readonly string[];
  copy: Pick<SaveCopy, 'keep'> | null;
  names: ReadonlyMap<string, string>;
  ask(q: Question): Promise<boolean>;
  asked?: string;
}): Promise<boolean> {
  if (!o.change.dropped) return true;
  // A mod that is gone from here has the name the save gives it.
  const q = lossQuestion(o.change, new Map([...(readSave(o.json)?.names ?? []), ...o.names]), o.copy !== null);
  if (o.change.losing.some((id) => id !== o.asked) && !(await o.ask(q))) return false;
  return !o.copy || (await o.copy.keep(o.json, o.packs)) || (await o.ask(S.modSaves.noRoom));
}
