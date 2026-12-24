/** Browser replays that only need a predecessor's state start from its saved anchor. */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { parseReplay } from '@opensinnoh/core';
import type { GameSnapshot, WildBattleMode, EvolutionMode } from '@opensinnoh/contracts';
import { gameDriver, runReplay, type ReplayDriver } from '@opensinnoh/game';
import { anchoredDriver, anchorPath, engineKey, readReplay, saveHash, storeAnchor, storedAnchor, storyGame } from '../integration/checkpoints-anchors.ts';

interface Start {
  battles: GameSnapshot['battles'];
  wild: WildBattleMode;
  evolutions: EvolutionMode;
}

/**
 * Saves omit battle history and replay policies. Carry the prefix's real history and policies too, so
 * cumulative battle assertions remain unchanged. They are played with the save, by this engine, and kept beside the
 * anchor by its save's hash; an anchor an older engine left in another state is replaced by the save played here.
 */
async function prefixStart(prefix: string, seed: number): Promise<{ save: string; start: Start }> {
  const path = (save: string) => `${anchorPath(prefix, seed)}.browser-start-${engineKey()}-${saveHash(save).slice(0, 8)}`;
  const stored = storedAnchor(prefix, seed)?.save;
  if (stored && existsSync(path(stored))) return { save: stored, start: JSON.parse(readFileSync(path(stored), 'utf8')) as Start };
  const game = storyGame(seed);
  const base = gameDriver(game);
  let start: Start | undefined;
  let save: string | undefined;
  const result = await runReplay({ ...base, async save() {
    save = await base.save();
    start = { battles: structuredClone([...game.battles]), wild: game.wildBattles, evolutions: game.evolutions };
    return save;
  } }, readReplay(prefix), {
    registries: game.registries, seed, name: prefix, repeat: false,
    resolve: (file) => ({ name: file, text: readReplay(file) }),
  });
  if (!result.ok || result.roundTrip !== 'identical' || !start || !save) throw new Error(`${prefix}: browser anchor history: ${result.error ?? 'no savable end'}`);
  if (save !== stored) storeAnchor(prefix, seed, null, save);
  const tmp = `${path(save)}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(start));
  renameSync(tmp, path(save));
  return { save, start };
}

/** Keeps every main-replay line/assertion; only its already-tested `from` prefix is replaced by a save. */
export async function fromChainAnchor(base: ReplayDriver, file: string, seed = 1): Promise<{ driver: ReplayDriver; text: string }> {
  const text = readReplay(file);
  const replay = parseReplay(text);
  if (!replay.from) throw new Error(`${file}: expected a from prefix`);
  const prefix = replay.from.file;
  const { save, start } = await prefixStart(prefix, seed);
  const anchored = anchoredDriver(base, save);
  const lines = text.split('\n');
  lines[replay.from.line - 1] = `# from ${prefix}: saved chain anchor`;
  const first = replay.lines[0];
  if (first?.action.type === 'reload' && 'after' in first.at && first.at.after === 0) lines[first.line - 1] = '# reload: the anchor is loaded';
  return {
    text: lines.join('\n'),
    driver: {
      ...anchored,
      async reset(seed) {
        await anchored.reset(seed);
        await base.setWildBattles(start.wild);
        await base.setEvolutions(start.evolutions);
      },
      async snapshot() {
        const snapshot = await base.snapshot();
        return { ...snapshot, battles: [...start.battles, ...snapshot.battles] };
      },
    },
  };
}
