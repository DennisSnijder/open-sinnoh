/**
 * The copy of the save from before the mods changed (docs/decisions.md, Saves): a save keeps what its mods put in it, and
 * a game without one of them (turned off, broken by an update, its HeartGold ROM gone) has no place for that. So nothing
 * is dropped before the player said yes, and the save as it was stays beside the real one in its own slot, `before-mods`,
 * where Options › DATA offers it. One copy: it is made when the set of mods in the save changes, never as a second save
 * to go back to in play.
 */
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { saveToJson, SaveStorageFullError, type IndexedDbSaveStore, type PackChange } from '@opensinnoh/game';
import { S } from './strings/index.ts';
import { otherAdventure, readSave } from './suspend.ts';

export const COPY_SLOT = 'before-mods';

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

/** What Options says of the copy: when it was saved, the packs in it (`id@version`) and its mods' names by id. */
export interface CopyInfo {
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
      console.warn(`the save from before the mods changed is not kept: ${e.message}`);
      return false;
    }
    return true;
  };
  return {
    keep,
    /** Writes `save` over the one in the save slot, keeping that one first when it is of the same adventure with other mods. False when there was no room for the copy (the save is written all the same). */
    async replace(save: SaveEnvelope): Promise<boolean> {
      const json = saveToJson(save);
      const before = await store.get(saveSlot);
      const was = before === undefined ? null : readSave(before);
      const next = readSave(json)!.packs;
      const kept = was && !sameSet(was.packs, next) && !otherAdventure(before!, json) ? await keep(before!, next) : true;
      await store.change({ [saveSlot]: json });
      return kept;
    },
    async info(): Promise<CopyInfo | null> {
      const copy = await store.get(slot);
      const read = copy === undefined ? null : readSave(copy);
      return read && { savedAt: new Date(read.savedAt), packs: read.packs, names: read.names };
    },
    /** The copy and the save change places, and the suspend point (of the save that goes) is emptied, all in one write. */
    async restore(): Promise<void> {
      const [copy, save] = [await store.get(slot), await store.get(saveSlot)];
      await store.change({ [saveSlot]: copy!, ...(save === undefined ? {} : { [slot]: save }), [suspendSlot]: null });
    },
  };
}
export type SaveCopy = ReturnType<typeof createSaveCopy>;

/** The mods' names as a sentence lists them, by pack id: a mod by its name (its id when nothing here knows it), HeartGold as the player's ROM. */
export function packNames(ids: readonly string[], names: ReadonlyMap<string, string>): string {
  return S.mods.list(ids.map((id) => (id === 'hgss' ? 'HeartGold' : (names.get(id) ?? id))));
}

/** The question before a save loses what mods kept in it: its title and what it says (`copied`: the save as it was is kept). */
export function lossQuestion(change: PackChange, names: ReadonlyMap<string, string>, copied: boolean): { title: string; text: string } {
  const list = packNames(change.losing, names);
  // A mod that is on again lacks what an older version of it kept.
  const updated = [...change.updated, ...change.added].map(idOf);
  const off = change.losing.some((id) => !updated.includes(id));
  return { title: S.modSaves.leave(list, off), text: [S.modSaves.leaveText(change.dropped), ...(copied ? [S.modSaves.copied] : []), off ? S.modSaves.keepIt(change.losing.includes('hgss')) : S.modSaves.keepOld].join(' ') };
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
  ask(title: string, text: string): Promise<boolean>;
  asked?: string;
}): Promise<boolean> {
  if (!o.change.dropped) return true;
  // A mod that is gone from here has the name the save gives it.
  const q = lossQuestion(o.change, new Map([...(readSave(o.json)?.names ?? []), ...o.names]), o.copy !== null);
  if (o.change.losing.some((id) => id !== o.asked) && !(await o.ask(q.title, q.text))) return false;
  return !o.copy || (await o.copy.keep(o.json, o.packs)) || (await o.ask(S.modSaves.noRoom, S.modSaves.noRoomText));
}
