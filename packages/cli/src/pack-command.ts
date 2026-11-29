/**
 * `opensinnoh pack <dir> [--output file]`: builds the mod's scripts and Pokétch apps, checks it as `opensinnoh check` does and as the
 * app does when a player installs it (it is a mod, its id is free, every file its records and glTF models name is in
 * it, its size), and writes `<id>-<version>.zip` (next to the mod folder by default) for Options › DATA › Install a
 * mod. The zip holds the pack's own files and the files its records name: no TypeScript, nothing else in the folder.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { zipSync } from 'fflate';
import { REGISTRIES } from '@opensinnoh/contracts';
import { loadGamePacks, recordRefs } from '@opensinnoh/game';
import { writeScripts } from './build-command.ts';
import { EJECTED_MARK } from './eject-command.ts';
import { checkPack } from './check.ts';
import { writePoketchApps } from './poketch-build.ts';
import { CHECKOUT, loadWorkspace } from './workspace.ts';

/** The largest mod a player can install (the app's MAX_MOD_MB). */
const MAX_MOD_MB = 256;
const PACK_FILES = ['pack.json', 'data.json', 'patches.json', 'remove.json', 'scripts.ir'];

export interface Packed {
  file: string;
  /** The zip's files, by path in the mod. */
  files: string[];
  bytes: number;
  /** The labels of the packs below that the mod overrides (an override is often an edited ROM script: `packWarning`). */
  overrides: string[];
}

/** The mod's own `.ts` files under scripts/, as paths relative to the mod. */
function scriptFiles(dir: string, path = 'scripts'): string[] {
  const full = join(dir, path);
  if (!existsSync(full)) return [];
  if (!statSync(full).isDirectory()) return path.endsWith('.ts') ? [path] : [];
  return readdirSync(full).flatMap((f) => scriptFiles(dir, posix.join(path, f)));
}

/** A path a record names in the mod (`<id>:<path>`): one file inside it, never `.`, `..` or a folder. */
function namedFile(dir: string, ref: string, path: string): string {
  if (path.split('/').some((part) => part === '' || part === '.' || part === '..')) throw new Error(`${ref} is not a path of a file in the mod (no ".", ".." or empty parts)`);
  if (existsSync(join(dir, path)) && !statSync(join(dir, path)).isFile()) throw new Error(`${ref} names a folder: a record names one file`);
  return path;
}

export async function packMod(packDir: string, dependencies: Record<string, string> = {}, output?: string): Promise<Packed> {
  const dir = resolve(packDir);
  // A script eject wrote is the game's (your ROM's, for platinum): never in a mod. Rewritten as your own, it loses the mark.
  const ejected = scriptFiles(dir).filter((f) => readFileSync(join(dir, f), 'utf8').startsWith(EJECTED_MARK));
  if (ejected.length) throw new Error(`${ejected.join(', ')} ${ejected.length === 1 ? 'was' : 'were'} written by opensinnoh eject: a mod may hold only scripts you wrote. Write your own from it (and drop its first line), or take it out of scripts/: docs/modding.md#rom-content-what-you-may-never-share`);
  if (existsSync(join(dir, 'scripts'))) await writeScripts(dir);
  writePoketchApps(dir);
  const check = checkPack(dir, dependencies);
  const errors = check.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length) throw new Error(`${packDir} does not check clean:\n${errors.map((d) => `  ${d.location}: ${d.message}`).join('\n')}`);

  const ws = loadWorkspace(dir, dependencies);
  const { id, version, base } = ws.packs[0]!.manifest;
  if (base === undefined) throw new Error(`${id} has no base in pack.json: only a mod (a pack on a base game) can be installed`);
  const taken = readdirSync(join(CHECKOUT, 'packs')).some((f) => {
    const manifest = join(CHECKOUT, 'packs', f, 'pack.json');
    return resolve(CHECKOUT, 'packs', f) !== dir && existsSync(manifest) && (JSON.parse(readFileSync(manifest, 'utf8')) as { id?: unknown }).id === id;
  });
  if (taken) throw new Error(`${id} is the id of a pack that comes with OpenSinnoh: give the mod an id of its own`);

  // What the game reads: the pack's own files, every file its records name (`<id>:<path>`), and what its glTFs name.
  const files = new Set(PACK_FILES.filter((f) => existsSync(join(dir, f))));
  const { registries } = loadGamePacks(ws.packs);
  for (const registry of REGISTRIES) {
    for (const record of registries[registry].values()) {
      for (const use of recordRefs(registry, record as never)) {
        if (use.to === 'assets' && use.id.startsWith(`${id}:`)) files.add(namedFile(dir, use.id, use.id.slice(id.length + 1)));
      }
    }
  }
  for (const path of [...files].filter((f) => f.endsWith('.gltf'))) {
    const gltf = JSON.parse(readFileSync(join(dir, path), 'utf8')) as { buffers?: { uri?: string }[]; images?: { uri?: string }[] };
    for (const { uri } of [...(gltf.buffers ?? []), ...(gltf.images ?? [])]) {
      if (!uri || uri.startsWith('data:')) continue;
      const file = posix.normalize(posix.join(posix.dirname(path), decodeURIComponent(uri)));
      if (file.startsWith('../') || posix.isAbsolute(file)) throw new Error(`${path} names ${uri}, outside the mod`);
      if (!existsSync(join(dir, file))) throw new Error(`${path} names ${uri}, which is not in the mod`);
      files.add(file);
    }
  }

  const sorted = [...files].sort();
  const zip = zipSync(Object.fromEntries(sorted.map((f) => [f, new Uint8Array(readFileSync(join(dir, f)))])));
  const unpacked = sorted.reduce((n, f) => n + statSync(join(dir, f)).size, 0);
  if (unpacked > MAX_MOD_MB * 1024 * 1024) throw new Error(`${id} is ${(unpacked / 1024 / 1024).toFixed(0)} MB: a mod can be at most ${MAX_MOD_MB} MB`);
  const file = resolve(output ?? join(dirname(dir), `${id}-${version}.zip`));
  writeFileSync(file, zip);
  return { file, files: sorted, bytes: zip.byteLength, overrides: check.overrides.filter((o) => o.pack === id).map((o) => o.label) };
}

/**
 * The warning `pack` prints for a mod that overrides labels: an override often starts as an ejected ROM script, and a
 * mod may hold only scripts its author wrote. Not a refusal: a modder can rewrite a label from scratch.
 */
export function packWarning(p: Packed): string | null {
  if (!p.overrides.length) return null;
  return [
    `warning: the mod replaces ${p.overrides.length} label${p.overrides.length === 1 ? '' : 's'} of the game below it: ${p.overrides.join(', ')}.`,
    `  A replaced label is often an ejected script of your ROM, edited. Share only scripts you wrote yourself:`,
    `  docs/modding.md#rom-content-what-you-may-never-share`,
  ].join('\n');
}
