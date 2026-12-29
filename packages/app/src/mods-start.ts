/**
 * Which mods the game opens with. The player's list (mods-store.ts) and the mods that wait: an update can ask for the
 * HeartGold ROM again, and a mod can stop loading (an update of OpenSinnoh, two mods that clash). Neither is the player's
 * choice, so such a mod waits, keeps its place in the list, and is tried again when something it depends on changed:
 * a new build, its add-on, a version of a mod. Never at every start, and never one the player turned off.
 */
import { PackError } from '@opensinnoh/core';
import { checkSave, loadGamePacks, SaveError, saveFromJson } from '@opensinnoh/game';
import { packProblem } from './mod-words.ts';
import { inOrder, storeOpened, turnedOff, waitingMods } from './mods-store.ts';
import type { ModInfo, PackSource } from './pack-source.ts';
import { otherAdventure, readSave } from './saved-game.ts';
import { S } from './strings/index.ts';

type Mods = Pick<PackSource, 'load' | 'mods' | 'scope'>;

export interface StartMods {
  /** The mods to open the game with, in load order. */
  mods: string[];
  /** Those of the list, and of the waiting, that lack their add-on. */
  lacking: ModInfo[];
  /** Keeps what the game opens with: the others of the list wait. Returns those that waited until now. */
  opened(on: readonly string[]): string[];
}

/** `on`: the player's list; `build`: this build of OpenSinnoh. */
export async function modsToOpen(source: Mods, on: readonly string[], build: string): Promise<StartMods> {
  const { scope } = source;
  const offered = new Map((await source.mods()).map((m) => [m.id, m]));
  const { waiting, order, tried } = waitingMods(scope);
  const all = inOrder(on, waiting.filter((id) => offered.has(id)), order);
  const stamp = [build, ...[...offered.values()].map((m) => `${m.id}@${m.version}${m.needs.length ? '-' : ''}`)].join(' ');
  const ready = (id: string) => !offered.get(id)!.needs.length;
  return {
    mods: all.filter((id) => ready(id) && (on.includes(id) || tried !== stamp)),
    lacking: all.filter((id) => !ready(id)).map((id) => offered.get(id)!),
    opened(now) {
      if (waiting.length || now.length !== on.length) storeOpened(now, all, stamp, scope);
      return now.filter((id) => !on.includes(id));
    },
  };
}

/**
 * Of mods that do not load together, those that do, in their order: ours first, so that a mod the player installed never
 * turns one of them off, then each unless it does not load with the ones kept. `problem` is what the notice says of the others.
 */
export async function modsThatLoad(source: Pick<Mods, 'load' | 'mods'>, mods: readonly string[]): Promise<{ kept: string[]; problem: string }> {
  const offered = await source.mods();
  const names = new Map(offered.map((m) => [m.id, m.name]));
  const ours = (id: string) => offered.find((m) => m.id === id)!.source === 'bundled';
  let kept: string[] = [];
  const left: { name: string; why: string }[] = [];
  for (const id of [...mods.filter(ours), ...mods.filter((m) => !ours(m))]) {
    const next = inOrder(kept, [id], mods);
    try {
      loadGamePacks(await source.load(next));
      kept = next;
    } catch (e) {
      if (!(e instanceof PackError)) throw e;
      left.push({ name: names.get(id)!, why: packProblem(e, names) });
    }
  }
  const list = (of: string[]) => S.mods.list(of);
  return { kept, problem: S.mods.leftOff(list(left.map((m) => m.name)), left.length > 1, left.map((m) => m.why).join('; '), list(kept.map((id) => names.get(id)!))) };
}

/**
 * The mods to ask about before CONTINUE goes on with the save `json`: it was made with them, they are on this device and
 * off, the player did not turn them off, and with them on the save opens. `saved`: the player's last SAVE, which can hold
 * more than the place CONTINUE takes (that was played on without the mod). `next`: the list with them on.
 */
export async function modsToAsk(source: Mods, on: readonly string[], json: string, saved: string | undefined): Promise<{ ask: ModInfo[]; next: string[] }> {
  const { waiting } = waitingMods(source.scope);
  const settled = new Set([...on, ...waiting, ...turnedOff(source.scope)]);
  const order = [...(saved !== undefined && !otherAdventure(json, saved) ? [saved] : []), json].flatMap(madeWith);
  let next = [...on];
  const ask: ModInfo[] = [];
  for (const mod of (await source.mods()).filter((m) => order.includes(m.id) && !settled.has(m.id) && !m.needs.length && !m.hidden)) {
    const more = inOrder(next, [mod.id], order);
    try {
      const { registries, loaded, labels } = loadGamePacks(await source.load(more));
      checkSave(saveFromJson(json), registries, loaded.order, labels);
    } catch (e) {
      if (e instanceof PackError || e instanceof SaveError) continue;
      throw e;
    }
    next = more;
    ask.push(mod);
  }
  return { ask, next };
}

/** The packs a save was made with, and the mods it keeps something of; none for one that cannot be read. */
function madeWith(json: string): string[] {
  const packs = readSave(json)?.packs;
  if (!packs) return [];
  const off = (JSON.parse(json) as { state: { modsOff?: { id: string }[] } }).state.modsOff ?? [];
  return [...packs.map((p) => p.slice(0, p.lastIndexOf('@'))), ...off.map((m) => m.id)];
}
