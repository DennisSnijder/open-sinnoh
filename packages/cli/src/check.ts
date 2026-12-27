import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { checkReferences, loadGamePacks, modPackProblems, type Diagnostic, type GamePacks, type ModProblem } from '@opensinnoh/game';
import type { LabelOverride, PackData } from '@opensinnoh/core';
import { scriptProblems } from '@opensinnoh/vm';
import { buildPack, hasScripts } from './build-command.ts';
import { engineHint, modHints } from './hints.ts';
import { modFolder } from './mod-files.ts';
import { repeatedKeysOf } from './repeated-keys.ts';
import { assetExists, loadWorkspace } from './workspace.ts';

export interface CheckResult {
  pack: string;
  ok: boolean;
  loadOrder: { id: string; version: string }[];
  overrides: LabelOverride[];
  /** The pack's own findings (all of them with `all`). */
  diagnostics: Diagnostic[];
  /** The findings left out: those of the packs below it (the base game's own unreachable labels). */
  hidden: { errors: number; warnings: number };
}

const NOT_LOADED = { ok: false, loadOrder: [], overrides: [], hidden: { errors: 0, warnings: 0 } };

/**
 * Loads the pack with its dependencies, validates every record, and checks references. `diagnostics` holds the pack's
 * own findings (`ownFinding`); `all` keeps every finding. `ok` counts every error, the hidden ones too. A mod is held to
 * the installer's limits and file checks as well (mod-files.ts), its scripts to what the commands take, and warned of
 * what the game would not do as written (hints.ts). `scripts.ir` is read as it is (`checkMod` builds it): nothing of the
 * pack runs here, so this is the check for a mod by a stranger (`check --no-build`).
 */
export function checkPack(packDir: string, dependencies: Record<string, string> = {}, all = false): CheckResult {
  let pack = packDir;
  const repeated = repeatedKeysOf(packDir).map(({ file, path, lines }): Diagnostic => ({ severity: 'warning', location: `${file} ${path}`, message: `it is there ${lines.length === 2 ? 'twice' : `${lines.length} times`} (lines ${lines.slice(0, -1).join(', ')} and ${lines.at(-1)}), and only the last one counts: make them one` }));
  try {
    const ws = loadWorkspace(packDir, dependencies);
    pack = ws.pack;
    const mod = ws.packs[0]!;
    const isMod = mod.manifest.base !== undefined;
    const asErrors = (problems: readonly ModProblem[]) => problems.map((p): Diagnostic => ({ severity: 'error', location: p.path, message: p.message.replace(`${p.path}: `, '') }));
    const limits = isMod ? asErrors(modPackProblems(mod)) : [];
    if (limits.length) return { ...NOT_LOADED, pack, diagnostics: [...limits, ...repeated] };
    const game = loadGamePacks(ws.packs);
    const references = checkReferences(game, (ref) => assetExists(ws, ref));
    // A file that is missing is a reference error already: the files are looked into once they are all there.
    if (isMod) references.push(...scriptProblems(mod.scripts.labels), ...modHints(ws, game), ...engineHint(mod));
    const files = isMod && !references.some((d) => d.message.startsWith(`missing asset ${pack}:`)) ? asErrors(modFolder(ws.dirs.get(pack)!, mod, game).problems) : [];
    const folder = [...files, ...repeated, ...baseHint(mod)];
    const found = [...references, ...folder];
    const own = all ? found : [...references.filter(ownFinding(mod, game)), ...folder];
    const hidden = found.filter((d) => !own.includes(d));
    const count = (s: Diagnostic['severity']) => hidden.filter((d) => d.severity === s).length;
    return { pack, ok: !found.some((d) => d.severity === 'error'), loadOrder: game.loaded.order, overrides: game.loaded.overrides, diagnostics: own, hidden: { errors: count('error'), warnings: count('warning') } };
  } catch (e) {
    return { ...NOT_LOADED, pack, diagnostics: [{ severity: 'error', location: packDir, message: (e as Error).message }, ...repeated] };
  }
}

/** A pack with no `base` that is no game of its own either (a game says how a new one starts) and no add-on: a mod that forgot it. */
function baseHint({ manifest, registries }: PackData): Diagnostic[] {
  if (manifest.base !== undefined || manifest.addon || manifest.cosmetic || registries.newGame?.length) return [];
  const game = Object.keys(manifest.dependencies)[0] ?? 'platinum';
  return [{ severity: 'warning', location: 'pack.json base', message: `it is missing: write the game the mod is for ("base": "${game}"). Without it nobody can install the mod, and what only a mod is checked for was left out` }];
}

/** `checkPack` on what the sources say now: the scripts and Pokétch apps are built first, and one that does not build is the finding. */
export async function checkMod(packDir: string, dependencies: Record<string, string> = {}, all = false): Promise<CheckResult> {
  try {
    await buildPack(packDir);
  } catch (e) {
    return { ...NOT_LOADED, pack: packDir, diagnostics: [{ severity: 'error', location: packDir, message: (e as Error).message }] };
  }
  return checkPack(packDir, dependencies, all);
}

/** `check --no-build`: `checkPack`, saying so when the pack has scripts that were never built. */
export function checkBuilt(packDir: string, dependencies: Record<string, string> = {}, all = false): CheckResult {
  const r = checkPack(packDir, dependencies, all);
  if (!hasScripts(packDir) || existsSync(join(packDir, 'scripts.ir'))) return r;
  return { ...r, diagnostics: [...r.diagnostics, { severity: 'warning', location: 'scripts.ir', message: 'it is missing, and --no-build does not make it from scripts/*.ts: the scripts are not checked' }] };
}

/**
 * Whether a finding is the pack's own: it names the pack's namespace (`my-mod:`), or it is located in what the pack's
 * files hold: a record its data.json adds or replaces, one its patches.json edits, or a label its scripts.ir binds.
 */
export function ownFinding(mod: PackData, game: GamePacks): (d: Diagnostic) => boolean {
  const id = mod.manifest.id;
  const places = new Set<string>([
    ...Object.entries(mod.registries).flatMap(([registry, records]) => records.map((r) => `${registry} ${r.id}`)),
    ...mod.patches.map((p) => `${p.registry} ${p.id}`),
    ...[...game.loaded.labels].filter(([, l]) => l.pack === id).map(([label]) => `label ${label}`),
  ]);
  return (d) => `${d.location} ${d.message}`.includes(`${id}:`) || places.has(d.location.split(' ').slice(0, 2).join(' '));
}

/** One line, then the findings, errors first. */
export function checkSummary(r: CheckResult): string {
  const count = (s: Diagnostic['severity']) => r.diagnostics.filter((d) => d.severity === s).length;
  const { errors, warnings } = r.hidden;
  const findings = [...r.diagnostics].sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error'));
  const hidden = errors || warnings ? `; not shown: ${errors ? `${errors} errors and ` : ''}${warnings} warnings of the packs below it (--all shows them)` : '';
  return `${r.pack}: ${r.ok ? 'ok' : 'FAILED'} (${count('error')} errors, ${count('warning')} warnings, ${r.loadOrder.length} packs, ${r.overrides.length} label overrides${hidden})${findings.map((d) => `\n  ${d.severity}: ${d.location}: ${d.message}`).join('')}`;
}
