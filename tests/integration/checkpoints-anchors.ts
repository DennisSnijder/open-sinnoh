/**
 * Chain anchors: the save at each story replay's end, per seed, kept in `.opensinnoh-cache/story/` (anchor-key.ts). A
 * chunk's replays start from the save before them instead of replaying the whole story.
 *
 * - An anchor is keyed by the ROM, the importer's version and every replay text of its chain, not by the engine: after
 *   an engine change the story tests (story.ts) still play every replay at once, each from the save it has, and compare
 *   each end with the next anchor. When every end is its anchor, the chain from a new game is proved for this engine
 *   (each replay starts exactly where the one before it ends) without playing it in order. An end that moved replaces
 *   its anchor and fails the run: the replay after it may have started from the old one, so a second run proves it.
 * - An anchor this game cannot take as its own (another save schema or pack version) is played again.
 * - A chunk replay's first line is `from <prefix>`, then `+0 reload` (save → load) before any input:
 *   played from scratch it is the prefix, a save and a load; played from the anchor it is a load of the
 *   same save (both lines left out). Both runs are the same ticks from there (the soak's chain, story.ts, compares them).
 * - What a save does not hold is not in the anchor: the battle log (a chunk asserts its own battles, never
 *   counts since the new game) and the replay modes (`wild`, `evolve`: a chunk sets its own).
 * - Concurrent test files build a missing anchor once: a lock file, the others wait for it.
 */
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseReplay, type PackData } from '@opensinnoh/core';
import type { GameState } from '@opensinnoh/contracts';
import { CountingStubLog, createGame, gameDriver, runReplay, SAVE_SCHEMA_VERSION, type Game, type ReplayDriver, type ReplayResolver } from '@opensinnoh/game';
import { createBattle } from '@opensinnoh/battle';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { romCacheDir, romPacks, romSlice } from '../rom.ts';
import { anchorFile, chainOf, engineKey, M5A, M5B, M5C, M6, parsedReplay, readAnchor, readReplay, REPLAYS, type Anchor, type Chunk } from './anchor-key.ts';

export { chainOf, engineKey, M5A, M5B, M5C, M6, readReplay, REPLAYS, type Chunk };

// Checkpoint games only read the pack. Freeze it once per worker so a mutation fails at its source;
// each createGame still validates the pack and builds fresh registries and mutable game state.
let pack: PackData | undefined;
function freeze(value: unknown): void {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const child of Object.values(value)) freeze(child);
}
function storyPack(): PackData {
  if (!pack) {
    pack = romSlice().pack;
    freeze(pack);
  }
  return pack;
}

/** A headless game as the checkpoint tests play it (the menu apps run, as in the browser). */
export function storyGame(seed: number, log = new CountingStubLog(() => {})): Game {
  return createGame({ packs: romPacks(storyPack()), createWorld, createScriptRunner, createBattle, createApp, seed, log, now: () => '2026-01-01T00:00:00.000Z' });
}

/** The anchor's cache file for `prefix` on `seed`. */
export const anchorPath = (prefix: string, seed: number): string => anchorFile(romCacheDir(), prefix, seed);

/** The replay a chunk replay starts from (`from <file>` then `+0 reload`), or undefined for any other replay. */
export function chunkParent(file: string): string | undefined {
  const replay = parsedReplay(file);
  const reload = replay.lines[0];
  const isReload = !replay.setup.length && reload?.action.type === 'reload' && 'after' in reload.at && reload.at.after === 0;
  return replay.from && isReload ? replay.from.file : undefined;
}

/**
 * The replay a branch replay starts from: a chunk-style branch (`from <parent>`, `+0 reload`), or one that stages
 * its scene with setup lines after `from <parent>` (applied to the parent's anchor as to its end). Undefined for
 * any other replay.
 */
export function branchParent(file: string): string | undefined {
  const replay = parsedReplay(file);
  return chunkParent(file) ?? (replay.from && replay.setup.length ? replay.from.file : undefined);
}

/**
 * Plays `prefix` on `seed` (once, no determinism run) from `start` (null: a new game) and returns the save at its end. A chunk replay (one
 * that starts `from <parent>` and `+0 reload`) plays from its parent's anchor, so a chunk's anchors are
 * built one checkpoint at a time; so does a replay that stages its start with setup lines after `from <parent>`
 * (a constructed start); any other prefix plays from a new game.
 */
async function playPrefix(prefix: string, seed: number, start: string | null): Promise<string> {
  const game = storyGame(seed);
  const resolve: ReplayResolver = (file) => ({ name: file, text: readReplay(file) });
  // The runner's round trip saves the end (and loads it back, which starts the map's fade-in): keep that save.
  const parent = branchParent(prefix);
  const base = gameDriver(game);
  const driver = start === null ? base : anchoredDriver(base, start);
  const text = parent ? anchoredText(prefix, parent) : readReplay(prefix);
  let saved: string | undefined;
  const result = await runReplay({ ...driver, save: () => (saved = base.save() as string) }, text, { registries: game.registries, seed, name: prefix, repeat: false, resolve });
  if (!result.ok) throw new Error(`anchor ${prefix} seed ${seed}: ${result.error}`);
  if (typeof result.roundTrip !== 'string' || !saved) throw new Error(`anchor ${prefix} seed ${seed}: the prefix does not end where the game can save`);
  return saved;
}

const pidAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

export const saveHash = (save: string): string => createHash('sha1').update(save).digest('hex');

/** Whether this game takes the anchor's save as its own: its save schema and pack versions. */
function current(anchor: Anchor): boolean {
  const { state } = JSON.parse(anchor.save) as { state: GameState };
  const packs = romPacks(storyPack()).filter((p) => !p.manifest.cosmetic).map((p) => `${p.manifest.id}@${p.manifest.version}`).sort();
  return state.schemaVersion === SAVE_SCHEMA_VERSION && JSON.stringify(state.packs.map((p) => `${p.id}@${p.version}`).sort()) === JSON.stringify(packs);
}

/** The stored anchor of `prefix` on `seed`, or null when there is none this game can start from. */
export function storedAnchor(prefix: string, seed: number): Anchor | null {
  const path = anchorPath(prefix, seed);
  if (!existsSync(path)) return null;
  const anchor = readAnchor(path);
  return current(anchor) ? anchor : null;
}

/** Stores `save` as the end of `prefix` on `seed`, in place of any older one (also of an older text of its chain). */
export function storeAnchor(prefix: string, seed: number, start: string | null, save: string): void {
  writeAnchor(anchorPath(prefix, seed), { engine: engineKey(), start: start === null ? null : saveHash(start), save });
}

/** Writes an anchor file (`<name>-<hash of its chain's texts>.json`) and removes the ones of older texts. */
export function writeAnchor(path: string, anchor: Anchor): void {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(anchor));
  renameSync(tmp, path);
  const name = basename(path);
  const own = name.slice(0, name.lastIndexOf('-') + 1);
  for (const f of readdirSync(dir)) if (f !== name && f.startsWith(own) && /^[0-9a-f]{16}\.json$/.test(f.slice(own.length))) rmSync(join(dir, f), { force: true });
}

/** The save at the end of `prefix` on `seed`: the stored one, or played now (and stored). */
export async function chainAnchor(prefix: string, seed: number): Promise<string> {
  const path = anchorPath(prefix, seed);
  mkdirSync(dirname(path), { recursive: true });
  const lock = `${path}.lock`;
  for (;;) {
    const stored = storedAnchor(prefix, seed);
    if (stored) return stored.save;
    let fd: number;
    try {
      fd = openSync(lock, 'wx');
    } catch {
      // Another worker builds it; take over only when that process is gone.
      let holder: number;
      try {
        holder = Number(readFileSync(lock, 'utf8') || 0);
      } catch {
        continue; // Released between the two calls.
      }
      if (holder && !pidAlive(holder)) rmSync(lock, { force: true });
      await new Promise((r) => setTimeout(r, 100));
      continue;
    }
    writeFileSync(fd, String(process.pid));
    closeSync(fd);
    try {
      const t0 = Date.now();
      const parent = branchParent(prefix);
      const start = parent ? await chainAnchor(parent, seed) : null;
      const save = await playPrefix(prefix, seed, start);
      storeAnchor(prefix, seed, start, save);
      console.log(`anchor ${prefix} seed ${seed}: played in ${Date.now() - t0} ms → ${path}`);
      return save;
    } finally {
      rmSync(lock, { force: true });
    }
  }
}

/**
 * The chunk or branch replay's text without its `from <prefix>` line and the `+0 reload` after it: the anchor's
 * load stands in for both (the same save loaded at the same point). A branch with setup lines keeps them: they
 * edit the anchor as they edit the prefix's end. Fails when the replay starts neither way.
 */
export function anchoredText(file: string, prefix: string): string {
  const text = readReplay(file);
  const replay = parseReplay(text);
  if (replay.from?.file !== prefix) throw new Error(`${file}: a chunk replay starts with "from ${prefix}"`);
  const lines = text.split('\n');
  lines[replay.from.line - 1] = `# from ${prefix}: the chain anchor`;
  if (replay.setup.length) return lines.join('\n');
  const reload = replay.lines[0];
  if (reload?.action.type !== 'reload' || !('after' in reload.at) || reload.at.after !== 0) throw new Error(`${file}: the line after "from ${prefix}" must be "+0 reload" (the anchor is a save) or setup lines`);
  lines[reload.line - 1] = '# reload: the anchor is loaded';
  return lines.join('\n');
}

/**
 * A driver whose reset is the anchor: a new game, the anchor's clock frozen (as the replay runner's round
 * trip does), the save loaded (where the chain from scratch has its `+0 reload`).
 */
export function anchoredDriver(driver: ReplayDriver, save: string): ReplayDriver {
  const now = (JSON.parse(save) as { state: GameState }).state.gameTime.now;
  return {
    ...driver,
    async reset(seed) {
      await driver.reset(seed);
      await driver.setClock(now.date, `${String(now.hour).padStart(2, '0')}:${String(now.minute).padStart(2, '0')}`);
      await driver.load(save);
    },
  };
}
