/** Finds a pack folder and its dependencies on disk (sibling folders by manifest id, or --dependency). */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import type { ReplayResolver } from '@opensinnoh/game';
import { PackError, readPackFolder, type Id, type PackData } from '@opensinnoh/core';

export interface Workspace {
  /** Requested pack id. */
  pack: string;
  /** All packs (requested + dependencies), in discovery order; loadPacks orders them. */
  packs: PackData[];
  /** Pack id → folder. */
  dirs: Map<string, string>;
}

export function readPackDir(dir: string): PackData {
  const read = (p: string) => {
    const file = join(dir, p);
    return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
  };
  return readPackFolder(read, dir);
}

/**
 * A mod's `dev.json` (`{ "at": "<zone>,<x>,<z>[,<facing>]" }`, not part of the mod): where `opensinnoh dev`'s link starts
 * a new game (the app's `?at=`). `opensinnoh new` writes one beside the mod's person. Null when there is none.
 */
export function readDevStart(dir: string): string | null {
  const file = join(dir, 'dev.json');
  if (!existsSync(file)) return null;
  const v = JSON.parse(readFileSync(file, 'utf8')) as unknown;
  if (typeof v !== 'object' || v === null || Object.keys(v).join() !== 'at' || typeof (v as { at: unknown }).at !== 'string') throw new Error(`${file}: expected { "at": "<zone>,<x>,<z>[,<facing>]" }`);
  return (v as { at: string }).at;
}

function siblingPacks(parent: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const name of readdirSync(parent)) {
    const dir = join(parent, name);
    const manifest = join(dir, 'pack.json');
    if (!statSync(dir).isDirectory() || !existsSync(manifest)) continue;
    const id = (JSON.parse(readFileSync(manifest, 'utf8')) as { id?: unknown }).id;
    if (typeof id === 'string') out.set(id, dir);
  }
  return out;
}

/** The OpenSinnoh checkout this CLI runs from. */
export const CHECKOUT = resolve(import.meta.dirname, '../../..');
/** Whether a pack's folder holds ROM material: the checkout's own packs are original, anything else is a player's import. */
export const fromRom = (dir: string): boolean => !resolve(dir).startsWith(join(CHECKOUT, 'packs') + sep);
/** Where `opensinnoh import` puts the player's base game by default (git-ignored: ROM-derived). */
export const LOCAL_IMPORTS = join(CHECKOUT, '.opensinnoh-cache');

/**
 * `overrides`: pack id → folder (from `--dependency id=path`). Other dependencies are found next to the pack, then
 * among the checkout's own packs (`packs/`), then among local imports (`.opensinnoh-cache/<folder>`).
 */
export function loadWorkspace(packDir: string, overrides: Record<string, string> = {}): Workspace {
  const root = resolve(packDir);
  if (!existsSync(join(root, 'pack.json'))) throw new PackError(`${packDir}: no pack.json`);
  const siblings = new Map([...(existsSync(LOCAL_IMPORTS) ? siblingPacks(LOCAL_IMPORTS) : []), ...siblingPacks(join(CHECKOUT, 'packs')), ...siblingPacks(dirname(root))]);
  const dirs = new Map<string, string>();
  const packs: PackData[] = [];
  const visit = (dir: string) => {
    const pack = readPackDir(dir);
    const id = pack.manifest.id;
    if (dirs.has(id)) return;
    dirs.set(id, dir);
    packs.push(pack);
    const deps = [...Object.keys(pack.manifest.dependencies), ...(pack.manifest.base ? [pack.manifest.base] : [])];
    for (const dep of deps) {
      if (dirs.has(dep)) continue;
      const depDir = overrides[dep] ? resolve(overrides[dep]) : siblings.get(dep);
      if (!depDir) {
        const how =
          dep === 'platinum'
            ? 'import your ROM once (pnpm opensinnoh import <rom.nds> --output .opensinnoh-cache/platinum) or pass'
            : dep === 'hgss'
              ? 'it is the HGSS asset pack: import your HeartGold or SoulSilver ROM once (pnpm opensinnoh import <heartgold.nds> --output .opensinnoh-cache/hgss) or pass'
              : 'pass';
        throw new PackError(`${id} requires pack ${dep}: not found next to ${packDir}, in packs/ or in .opensinnoh-cache/; ${how} --dependency ${dep}=<folder>`);
      }
      visit(depDir);
    }
  };
  visit(root);
  return { pack: packs[0]!.manifest.id, packs, dirs };
}

/** Does `<pack>:<path>` name a file or folder inside that pack? */
export function assetExists(ws: Workspace, ref: Id): boolean {
  const [pack, path] = [ref.slice(0, ref.indexOf(':')), ref.slice(ref.indexOf(':') + 1)];
  const dir = ws.dirs.get(pack);
  if (!dir) return false;
  const file = resolve(dir, path);
  return file.startsWith(dir + '/') && existsSync(file);
}

/** The text of a pack's file `<pack>:<path>` (a mod Pokétch app's code: the game's `modFiles`); throws when it is missing. */
export function readAsset(ws: Workspace, ref: Id): string {
  if (!assetExists(ws, ref)) throw new Error(`no file ${ref} in the packs (${[...ws.dirs.keys()].join(', ')})`);
  return readFileSync(resolve(ws.dirs.get(ref.slice(0, ref.indexOf(':')))!, ref.slice(ref.indexOf(':') + 1)), 'utf8');
}

/** A path as the commands print it: from the working directory, or whole when it lies outside. */
export function shown(path: string): string {
  const from = relative(process.cwd(), path);
  return from.startsWith('..') ? resolve(path) : from || '.';
}

/** `from <file>` in a replay: a path relative to the replay that names it (or to the working directory). */
export const fileReplayResolver: ReplayResolver = (file, base) => {
  const path = resolve(base ? dirname(resolve(base)) : process.cwd(), file);
  if (!existsSync(path)) throw new Error(`${base ?? 'replay'}: from ${file}: no such file ${path}`);
  return { name: shown(path), text: readFileSync(path, 'utf8') };
};

export function replayFiles(packDir: string): string[] {
  const dir = join(resolve(packDir), 'replays');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.replay'))
    .sort()
    .map((f) => join(dir, f));
}
