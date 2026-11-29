import { checkReferences, loadGamePacks, type Diagnostic, type GamePacks } from '@opensinnoh/game';
import type { LabelOverride, PackData } from '@opensinnoh/core';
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

/**
 * Loads the pack with its dependencies, validates every record, and checks references. `diagnostics` holds the pack's
 * own findings (`ownFinding`); `all` keeps every finding. `ok` counts every error, the hidden ones too.
 */
export function checkPack(packDir: string, dependencies: Record<string, string> = {}, all = false): CheckResult {
  let pack = packDir;
  try {
    const ws = loadWorkspace(packDir, dependencies);
    pack = ws.pack;
    const game = loadGamePacks(ws.packs);
    const found = checkReferences(game, (ref) => assetExists(ws, ref));
    const own = all ? found : found.filter(ownFinding(ws.packs[0]!, game));
    const hidden = found.filter((d) => !own.includes(d));
    const count = (s: Diagnostic['severity']) => hidden.filter((d) => d.severity === s).length;
    return { pack, ok: !found.some((d) => d.severity === 'error'), loadOrder: game.loaded.order, overrides: game.loaded.overrides, diagnostics: own, hidden: { errors: count('error'), warnings: count('warning') } };
  } catch (e) {
    return { pack, ok: false, loadOrder: [], overrides: [], diagnostics: [{ severity: 'error', location: packDir, message: (e as Error).message }], hidden: { errors: 0, warnings: 0 } };
  }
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

export function checkSummary(r: CheckResult): string {
  const count = (s: Diagnostic['severity']) => r.diagnostics.filter((d) => d.severity === s).length;
  const { errors, warnings } = r.hidden;
  const hidden = errors || warnings ? `; not shown: ${errors ? `${errors} errors and ` : ''}${warnings} warnings of the packs below it (--all shows them)` : '';
  return `${r.pack}: ${r.ok ? 'ok' : 'FAILED'} (${count('error')} errors, ${count('warning')} warnings, ${r.loadOrder.length} packs, ${r.overrides.length} label overrides${hidden})`;
}
