/**
 * `opensinnoh eject <label> --pack <dir>`: writes a label of the packs a mod builds on (its base, its dependencies)
 * and its inner blocks as a TypeScript module into the mod's `scripts/`, to start a script from. A label from the
 * player's imported game is ROM material: it is written only where git ignores it, and never committed or shared.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { isId, resolvePackOrder, type Command, type Id } from '@opensinnoh/core';
import { ENGINE_VERSION } from '@opensinnoh/game';
import { ejectLabel, ejectedLabels } from '@opensinnoh/script';
import { fromRom, loadWorkspace } from './workspace.ts';

/** The first words of every file eject writes: `opensinnoh pack` refuses a mod whose scripts/ still holds one. */
export const EJECTED_MARK = '// Ejected by `opensinnoh eject`';

export interface Ejected {
  file: string;
  /** The label and its inner blocks. */
  labels: Id[];
  /** The pack the label came from. */
  from: string;
}

export function ejectToPack(label: string, packDir: string, dependencies: Record<string, string> = {}): Ejected {
  if (!isId(label)) throw new Error(`${label} is not a label id (pack:Name)`);
  const ws = loadWorkspace(packDir, dependencies);
  const [mod, ...others] = ws.packs;
  const labels: Record<Id, readonly Command[]> = {};
  const from = new Map<Id, string>();
  for (const p of resolvePackOrder(others, ENGINE_VERSION)) {
    for (const [id, cmds] of Object.entries(p.scripts.labels) as [Id, Command[]][]) {
      labels[id] = cmds;
      from.set(id, p.manifest.id);
    }
  }
  if (!labels[label]) {
    if (mod!.scripts.labels[label]) throw new Error(`${label} is ${mod!.manifest.id}'s own label: eject takes labels of the packs it builds on`);
    throw new Error(`no label ${label} in ${others.map((p) => p.manifest.id).join(', ') || 'the packs it builds on (it has none)'}`);
  }
  const source = from.get(label)!;
  const rom = fromRom(ws.dirs.get(source)!);
  const file = join(resolve(packDir), 'scripts', `${label.slice(label.indexOf(':') + 1).replace(/[^A-Za-z0-9_-]/g, '_')}.ts`);
  if (existsSync(file)) throw new Error(`${relative(process.cwd(), file)} exists: move it away first`);
  if (rom) {
    try {
      execFileSync('git', ['check-ignore', '-q', file], { stdio: 'ignore', cwd: resolve(packDir) });
    } catch (e) {
      // 128: the mod's folder is in no git repository, so nothing commits the file.
      if ((e as { status?: number }).status !== 128) throw new Error(`${file} is not git-ignored: a label of your game is ROM material and must never be committed; keep your mod in mods/, or add the file to its .gitignore first`, { cause: e });
    }
  }
  const header = [
    `${EJECTED_MARK} from ${label} (${source}). Built as it is, it overrides that label with the same`,
    `// script: change it, or give the labels ids in ${mod!.manifest.id}'s namespace to make a script of your own.`,
    ...(rom ? ['// From your own copy of the game: keep it on your machine, never commit or share it.'] : []),
    '',
  ].join('\n');
  const text = ejectLabel(labels, label, header);
  mkdirSync(join(resolve(packDir), 'scripts'), { recursive: true });
  writeFileSync(file, text);
  return { file, labels: ejectedLabels(labels, label), from: source };
}
