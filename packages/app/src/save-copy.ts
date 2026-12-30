/**
 * The earlier saves (docs/decisions.md, Saves): what something took the place of, each in its own slot, where Options ›
 * DATA offers them. One for each adventure, and a second of one adventure only when neither goes on from the other. They
 * are never saves to go back to in play. One is made when a save with other mods replaces it (a game without a mod has no
 * place for what the mod kept: nothing is dropped before the player said yes), when another adventure's does or one with
 * less play (an older file), when a save file is imported, and when the suspend point goes out of the way. With every slot
 * taken the one with the least play goes, never the one with the most.
 */
import type { SaveEnvelope } from '@opensinnoh/contracts';
import { saveToJson, SaveStorageFullError, type IndexedDbSaveStore, type PackChange } from '@opensinnoh/game';
import { readStored, store as storeSetting } from './device-store.ts';
import type { Question } from './question.ts';
import { S } from './strings/index.ts';
import { forgetLeft, otherAdventure, pointWins, readPoint, readSave } from './saved-game.ts';

const FIRST = 'before-mods'; // from when only a change of mods made one; players' stored data uses it
/** The slots, in the order they fill (game-scope.ts scopes them to a game). */
export const COPY_SLOTS = [FIRST, ...[2, 3, 4, 5].map((n) => `${FIRST}-${n}`)];
/** The last save file imported (`stamp`): replaced before it was played, it is no loss, for the player has the file. */
const FILE_KEY = 'lantern-nds:imported-save';

const idOf = (pack: string) => pack.slice(0, pack.lastIndexOf('@'));
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((p) => b.includes(p));
const has = (packs: readonly string[], id: string) => packs.some((p) => idOf(p) === id);

/**
 * Whether the stored copy is enough, so `save`, which is to become a save with the packs `next`, needs none: it is of the
 * same adventure, and either the same mods' save from as late (a suspend point kept when CONTINUE asked), or it has a mod
 * that is coming back, which `save` was written without.
 */
export function copyStays(copy: string, save: string, next: readonly string[]): boolean {
  if (copy === save) return true;
  const c = readSave(copy);
  const s = readSave(save);
  if (!c || !s || otherAdventure(copy, save)) return false;
  if (sameSet(c.packs, s.packs)) return c.ticks >= s.ticks && !(s.savedAt > c.savedAt);
  return next.some((p) => has(c.packs, idOf(p)) && !has(s.packs, idOf(p)));
}

/** Whether `save` goes on from `copy`: later, further, and with every mod it has. */
function goesOnFrom(save: string, copy: string): boolean {
  const s = readSave(save);
  const c = readSave(copy);
  return s !== null && c !== null && !otherAdventure(save, copy) && s.ticks >= c.ticks && !(c.savedAt > s.savedAt) && c.packs.every((p) => has(s.packs, idOf(p)));
}

/** The copy to give up when every slot is taken: of an adventure that has another with more play, else the one with the least; never one of `fresh`. */
function leastPlayed(copies: readonly string[], fresh: ReadonlySet<number>): number {
  const ticks = copies.map((c) => readSave(c)?.ticks ?? -1);
  const spare = (i: number) => ticks[i]! >= 0 && copies.some((c, j) => ticks[j]! > ticks[i]! && !otherAdventure(c, copies[i]!));
  return copies.map((_, i) => i).filter((i) => !fresh.has(i)).sort((a, b) => Number(spare(b)) - Number(spare(a)) || ticks[a]! - ticks[b]!)[0]!;
}

/** Whether a save that `next` replaces holds what `next` does not: other mods, another adventure, or more play. One that cannot be read may. */
function losesBy(was: string, next: string): boolean {
  const w = readSave(was);
  const n = readSave(next)!;
  return w === null || !sameSet(w.packs, n.packs) || otherAdventure(was, next) || w.ticks > n.ticks;
}

/** A save by its moment. */
const stamp = (json: string): string => {
  const s = readSave(json);
  return s ? `${s.savedAt} ${s.ticks}` : '';
};

/** What Options says of a copy: whose it is and when it was saved, the packs in it (`id@version`) and its mods' names by id; null for one that cannot be read. */
export interface CopyInfo {
  slot: string;
  save: { player: string; savedAt: Date; packs: string[]; names: ReadonlyMap<string, string> } | null;
}

export function createSaveCopy(deps: { store: Pick<IndexedDbSaveStore, 'get' | 'change'>; slots: readonly string[]; saveSlot: string; suspendSlot: string }) {
  const { store, slots, saveSlot, suspendSlot } = deps;
  const read = (): Promise<(string | undefined)[]> => Promise.all(slots.map((slot) => store.get(slot)));
  /** What to write so that each of `saves` (the older first) is kept, given the copies there are. */
  const keeping = (copies: (string | undefined)[], saves: readonly string[], next: readonly string[] = []): Record<string, string> => {
    const now = [...copies];
    const fresh = new Set<number>();
    for (const save of saves) {
      if (now.some((c) => c !== undefined && copyStays(c, save, next))) continue;
      let at = now.findIndex((c) => c !== undefined && goesOnFrom(save, c));
      if (at < 0) at = now.indexOf(undefined);
      if (at < 0) at = leastPlayed(now as string[], fresh);
      now[at] = save;
      fresh.add(at);
    }
    return Object.fromEntries([...fresh].map((i) => [slots[i]!, now[i]!]));
  };
  /** One write that empties the suspend slot too, wherever the place in it is. */
  const changeAndClear = async (changes: Record<string, string | null>): Promise<void> => {
    await store.change({ ...changes, [suspendSlot]: null });
    forgetLeft(suspendSlot);
  };
  /** Keeps `save` as a copy unless one there is worth more; false when the browser has no room for it. */
  const keep = async (save: string, next: readonly string[]): Promise<boolean> => {
    try {
      await store.change(keeping(await read(), [save], next));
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
  /** Where the player is: the suspend point when CONTINUE goes on from it, else the save. */
  const latest = async (): Promise<string | undefined> => {
    const [point, save] = [await readPoint(store, suspendSlot), await store.get(saveSlot)];
    return point !== undefined && (save === undefined || pointWins(point, save)) ? point : save;
  };
  /** The save and the suspend point, those there are. */
  const both = async (): Promise<string[]> => [await store.get(saveSlot), await readPoint(store, suspendSlot)].filter((json) => json !== undefined);
  return {
    keep,
    replace,
    latest,
    /**
     * A save file the player chose takes the place of their game: what that was is kept, and with `intoSlot` (at the
     * title) the file is the save now, all in one write. Without room for it nothing changes (SaveStorageFullError).
     * `updated`: a file taken into the save that was here, which holds more than the player's file does.
     */
    async importing(file: string, intoSlot: boolean, updated = false): Promise<void> {
      const now = await latest();
      const was = intoSlot ? await both() : now === undefined ? [] : [now];
      const kept = keeping(await read(), was.filter((json) => stamp(json) === '' || stamp(json) !== readStored(FILE_KEY)));
      await (intoSlot ? changeAndClear({ ...kept, [saveSlot]: file }) : store.change(kept));
      if (updated) return;
      const err = storeSetting(FILE_KEY, stamp(file));
      if (err) console.warn(`the imported save is not remembered: ${err}`);
    },
    /** The suspend point goes out of the way (suspend.ts) and is kept; with no room to move it, it stays where it is. */
    async aside(point: string): Promise<void> {
      try {
        await changeAndClear(keeping(await read(), [point]));
      } catch (e) {
        if (!(e instanceof SaveStorageFullError)) throw e;
        console.warn(`the suspend point stays in its slot: ${e.message}`);
      }
    },
    /**
     * A new game starts, whose suspend point will take the place of `last`, a point newer than the save: that becomes its
     * adventure's save (the save it does not go on from is kept), or a copy when the save is another adventure's or `last`
     * cannot be read.
     */
    async settle(last: string): Promise<void> {
      const save = await store.get(saveSlot);
      const copies = await read();
      if (readSave(last) === null || (save !== undefined && otherAdventure(last, save))) await store.change(keeping(copies, [last]));
      else await store.change({ ...(save !== undefined && losesBy(save, last) ? keeping(copies, [save]) : {}), [saveSlot]: last });
    },
    /** The copies, the one saved last first. */
    async info(): Promise<CopyInfo[]> {
      const copies = (await read()).flatMap((json, i): CopyInfo[] => {
        if (json === undefined) return [];
        const s = readSave(json);
        return [{ slot: slots[i]!, save: s && { player: s.player, savedAt: new Date(s.savedAt), packs: s.packs, names: s.names } }];
      });
      const at = (c: CopyInfo) => c.save?.savedAt.getTime() ?? 0;
      return copies.sort((a, b) => at(b) - at(a));
    },
    /** Whose copy is newer and further on than what CONTINUE goes on from (`now`), or null: the title says where it is. */
    async ahead(now: string | undefined): Promise<string | null> {
      const n = now === undefined ? null : readSave(now);
      const waits = (await read()).flatMap((json) => {
        const copy = json === undefined ? null : readSave(json);
        return copy && (now === undefined || (n && !otherAdventure(json!, now) && copy.ticks > n.ticks && copy.savedAt > n.savedAt)) ? [copy] : [];
      });
      return waits.sort((a, b) => b.savedAt - a.savedAt)[0]?.player ?? null;
    },
    /** The copy in `slot` and where the player is change places (what the save had besides is kept too), all in one write. */
    async restore(slot: string): Promise<void> {
      const copies = await read();
      const at = slots.indexOf(slot);
      const copy = copies[at]!;
      copies[at] = undefined;
      await changeAndClear({ [slot]: null, ...keeping(copies, await both()), [saveSlot]: copy });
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
    loss: S.modSaves.leaveLoss,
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
