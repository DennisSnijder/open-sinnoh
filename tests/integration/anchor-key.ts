/**
 * The chain anchors' cache files (checkpoints-anchors.ts): which chunks have one and where each seed's save
 * is kept. Engine-free (node and the replay parser only), so the dev server's checkpoint loader
 * (tools/dev-checkpoints.ts) finds the same files the ROM tests write.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseReplay, type Replay } from '@opensinnoh/core';
import { sourceKey } from '../source-key.ts';

const REPO = join(import.meta.dirname, '../..');
export const REPLAYS = join(REPO, 'tests/rom-replays');
export const readReplay = (file: string): string => readFileSync(join(REPLAYS, file), 'utf8');

/**
 * A story chunk: the prefix its first anchor holds and its replays in chain order. Each replay starts from the
 * one before (`from`), so each plays from its parent's anchor; the parents' anchors are built one replay at a
 * time from the prefix's (checkpoints-anchors.ts playPrefix).
 */
export interface Chunk {
  name: string;
  prefix: string;
  replays: readonly string[];
}
export const M5A: Chunk = { name: 'M5a', prefix: 'cp4.replay', replays: ['cp5.replay', 'cp6.replay', 'cp7.replay', 'cp8.replay'] };
export const M5B: Chunk = { name: 'M5b', prefix: 'cp8.replay', replays: ['cp9.replay', 'cp10.replay', 'cp11.replay', 'cp12.replay', 'cp13.replay'] };
/** Checkpoints cp14 to cp19: cp14 (the Galactic HQ), cp15 (shared prefixes before Cyrus and Giratina; the first sets the team, docs/decisions.md), cp16 (Sunyshore), cp17 (Victory Road), cp18 (the Elite Four), cp19 (Cynthia, the Hall of Fame, the credits). */
export const M5C: Chunk = { name: 'M5c', prefix: 'cp13.replay', replays: ['cp14.replay', 'cp15-dw-cyrus.replay', 'cp15-giratina-room.replay', 'cp15.replay', 'cp16.replay', 'cp17.replay', 'cp18.replay', 'cp19.replay'] };
/** M6's checkpoints: cp20 (the Snowpoint ship and the Fight Area tag battle). */
export const M6: Chunk = { name: 'M6', prefix: 'cp19.replay', replays: ['cp20.replay', 'cp21a.replay', 'cp21b.replay', 'cp21c.replay', 'cp21d.replay', 'cp21e.replay', 'cp21f.replay', 'cp22.replay', 'cp23a.replay', 'cp23b.replay', 'cp24.replay'] };
/** Every chunk with an anchor, and the seeds the checkpoint tests anchor it on. */
export const CHUNKS: readonly Chunk[] = [M5A, M5B, M5C, M6];
export const ANCHOR_SEEDS = [1, 2, 3] as const;

/** Parsed replays by their text: a chain's key asks for each of its replays again and again. */
const parsed = new Map<string, Replay>();
export function parsedReplay(file: string): Replay {
  const text = readReplay(file);
  let replay = parsed.get(text);
  if (!replay) parsed.set(text, (replay = parseReplay(text)));
  return replay;
}

/** The replay files a replay chains through with `from`, itself first. */
export function chainOf(file: string): string[] {
  const out = [file];
  for (let from = parsedReplay(file).from; from; from = parsedReplay(from.file).from) out.push(from.file);
  return out;
}

let engineHash: string | undefined;
/** The headless game's packages, their runtime dependencies, the harness and external dependency versions. */
export function headlessSourceKey(repo = REPO): string {
  return sourceKey(repo, ['game', 'battle', 'menus', 'vm', 'world'], [
    'tests/integration/checkpoints-anchors.ts', 'tests/integration/anchor-key.ts', 'tests/source-key.ts',
  ]);
}
/** The engine and harness of this checkout, as the anchors record it. */
export const engineKey = (): string => (engineHash ??= headlessSourceKey());

/**
 * The directory the anchors of a ROM test cache directory live in: beside it, by ROM and importer version only. The
 * cache directory's own name also has a hash of the importer's sources (`core` and `contracts` among them), which
 * most features change without changing what an import writes (that bumps IMPORTER_VERSION).
 */
export function anchorDir(cacheDir: string): string {
  return join(dirname(dirname(cacheDir)), 'story', basename(cacheDir).replace(/-[^-]*$/, ''));
}

/**
 * The anchor's file for `prefix` on `seed` (`cacheDir`: the ROM test cache directory). Its key is what it is the end
 * of: every replay text of its chain. The engine that made it is in the file (`Anchor.engine`), not in the key: a save
 * of an older engine is still a start to play from (checkpoints-anchors.ts).
 */
export function anchorFile(cacheDir: string, prefix: string, seed: number): string {
  const hash = createHash('sha1');
  for (const file of chainOf(prefix)) hash.update(file).update('\0').update(readReplay(file)).update('\0');
  // With Johto loaded (tests/rom.ts romPacks) the anchors are their own.
  const packs = process.env.OPENSINNOH_WITH_JOHTO ? '-johto' : '';
  return join(anchorDir(cacheDir), `${prefix.replace(/\.replay$/, '')}${packs}-s${seed}-${hash.digest('hex').slice(0, 16)}.json`);
}

/** An anchor file's content. */
export interface Anchor {
  /** `engineKey()` of the engine that played it. */
  engine: string;
  /** SHA-1 of the save it was played from; null from a new game. */
  start: string | null;
  /** The save at the replay's end (a save file's JSON). */
  save: string;
}

export const readAnchor = (path: string): Anchor => JSON.parse(readFileSync(path, 'utf8')) as Anchor;
