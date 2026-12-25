/**
 * `opensinnoh pack <dir> [--output file]`: builds the mod's scripts and Pokétch apps, checks it as `opensinnoh check` does and as the
 * app does when a player installs it (it is a mod, its id is free, every file its records and glTF models name is in
 * it, the limits and checks of packages/game mod-files.ts), and writes `<id>-<version>.zip` (next to the mod folder by default) for Options › DATA › Install a
 * mod. The zip holds the pack's own files and the files its records name: no TypeScript, nothing else in the folder.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { zipSync } from 'fflate';
import { loadGamePacks } from '@opensinnoh/game';
import { EJECTED_MARK } from './eject-command.ts';
import { checkMod } from './check.ts';
import { copiedFromGame } from './copies.ts';
import { modFolder, sizeProblem } from './mod-files.ts';
import { CHECKOUT, loadWorkspace } from './workspace.ts';

const PACK_FILES = ['pack.json', 'data.json', 'patches.json', 'remove.json', 'scripts.ir'];

export interface Packed {
  file: string;
  /** The zip's files, by path in the mod. */
  files: string[];
  bytes: number;
  /** The labels of the packs below that the mod overrides (an override is often an edited ROM script: `packWarning`). */
  overrides: string[];
  /** The check's warnings, and what the mod seems to have copied of the game (copies.ts). */
  warnings: string[];
}

/** The mod's own `.ts` files under scripts/, as paths relative to the mod. */
function scriptFiles(dir: string, path = 'scripts'): string[] {
  const full = join(dir, path);
  if (!existsSync(full)) return [];
  if (!statSync(full).isDirectory()) return path.endsWith('.ts') ? [path] : [];
  return readdirSync(full).flatMap((f) => scriptFiles(dir, posix.join(path, f)));
}

export async function packMod(packDir: string, dependencies: Record<string, string> = {}, output?: string): Promise<Packed> {
  const dir = resolve(packDir);
  // A script eject wrote is the game's (your ROM's, for platinum): never in a mod. Rewritten as your own, it loses the mark.
  const ejected = scriptFiles(dir).filter((f) => readFileSync(join(dir, f), 'utf8').includes(EJECTED_MARK));
  if (ejected.length) throw new Error(`${ejected.join(', ')} ${ejected.length === 1 ? 'was' : 'were'} written by opensinnoh eject: a mod may hold only scripts you wrote. Write your own from it (and drop the line that says so), or take it out of scripts/: docs/modding.md#rom-content-what-you-may-never-share`);
  const check = await checkMod(dir, dependencies);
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
  const assets = modFolder(dir, ws.packs[0]!, loadGamePacks(ws.packs)).files;
  const copies = copiedFromGame(ws, assets);
  if (copies.refused.length) {
    throw new Error(`${packDir} holds copies of the game, which you may not share: docs/modding.md#rom-content-what-you-may-never-share\n${copies.refused.map((c) => `  ${c}`).join('\n')}\nName a file of the game by its id, and write the scripts yourself.`);
  }
  const sorted = [...PACK_FILES.filter((f) => existsSync(join(dir, f))), ...assets].sort();
  const tooBig = sizeProblem(id, sorted.map((f) => statSync(join(dir, f)).size));
  if (tooBig) throw new Error(tooBig);
  const zip = zipSync(Object.fromEntries(sorted.map((f) => [f, new Uint8Array(readFileSync(join(dir, f)))])));
  const file = resolve(output ?? join(dirname(dir), `${id}-${version}.zip`));
  writeFileSync(file, zip);
  return { file, files: sorted, bytes: zip.byteLength, overrides: check.overrides.filter((o) => o.pack === id).map((o) => o.label), warnings: [...check.diagnostics.map((d) => `${d.location}: ${d.message}`), ...copies.warnings] };
}

/**
 * The warnings `pack` prints. One is for a mod that overrides labels: an override often starts as an ejected ROM script, and a
 * mod may hold only scripts its author wrote. Not a refusal: a modder can rewrite a label from scratch.
 */
export function packWarning(p: Packed): string | null {
  const warnings = p.warnings.map((w) => `warning: ${w}`);
  if (!p.overrides.length) return warnings.join('\n') || null;
  return [
    ...warnings,
    `warning: the mod replaces ${p.overrides.length} label${p.overrides.length === 1 ? '' : 's'} of the game below it: ${p.overrides.join(', ')}.`,
    `  A replaced label is often an ejected script of your ROM, edited. Share only scripts you wrote yourself:`,
    `  docs/modding.md#rom-content-what-you-may-never-share`,
  ].join('\n');
}
