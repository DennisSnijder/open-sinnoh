/**
 * What a mod copied from the player's imported game (the packs it builds on that are not the checkout's own): `opensinnoh pack` refuses its files and
 * scripts, and warns about its texts and records. It finds exact copies only: an edited one is the author's to know
 * (docs/modding.md, "ROM content").
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Command } from '@opensinnoh/core';
import { withOwnRecords } from '@opensinnoh/game';
import { fromRom, type Workspace } from './workspace.ts';

/** Shorter scripts, texts and records are the same by chance ("Yes, please!", a flag). */
const MIN_COMMANDS = 5;
const MIN_TEXT = 30;
const MIN_RECORD = 200;

/** A script without the labels it goes to: a copy under another name has its own. */
const scriptKey = (commands: readonly Command[]) => JSON.stringify(commands.map((c) => [c.op, c.args.map((a) => (a.kind === 'label' ? 'label' : a))]));
/** A record without its name and number. */
const recordKey = ({ id: _id, sourceIndex: _n, ...rest }: Record<string, unknown>) => JSON.stringify(rest);

/** Up to three of `items`, and how many more. */
const some = (items: readonly string[]) => `${items.slice(0, 3).join(', ')}${items.length > 3 ? ` and ${items.length - 3} more` : ''}`;

/** `files`: the mod's asset files, by path in `ws`'s first pack. */
export function copiedFromGame(ws: Workspace, files: readonly string[]): { refused: string[]; warnings: string[] } {
  const mod = ws.packs[0];
  const games = ws.packs.slice(1).filter((p) => fromRom(ws.dirs.get(p.manifest.id)!)).map(withOwnRecords);
  const dir = ws.dirs.get(mod!.manifest.id)!;
  const refused: string[] = [];
  const sizes = new Map<number, string[]>();
  for (const f of files) {
    const { size } = statSync(join(dir, f));
    sizes.set(size, [...(sizes.get(size) ?? []), f]);
  }
  const scripts = new Map<string, string>();
  const texts = new Map<string, string>();
  const records = new Map<string, string>();
  const ids = new Set<string>();
  for (const pack of games) {
    const { id } = pack.manifest;
    const from = ws.dirs.get(id)!;
    if (sizes.size) {
      for (const entry of readdirSync(from, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = join(entry.parentPath, entry.name);
        const same = sizes.get(statSync(file).size);
        if (!same) continue;
        const bytes = readFileSync(file);
        for (const f of same) if (bytes.equals(readFileSync(join(dir, f)))) refused.push(`${f} is the file ${id}:${relative(from, file).split(sep).join('/')}`);
      }
    }
    for (const [label, commands] of Object.entries(pack.scripts.labels)) if (commands.length >= MIN_COMMANDS) scripts.set(scriptKey(commands), label);
    for (const [registry, list] of Object.entries(pack.registries)) {
      for (const r of list) {
        ids.add(`${registry} ${r.id}`);
        if (registry === 'texts') texts.set(r.text as string, r.id);
        else if (recordKey(r).length >= MIN_RECORD) records.set(`${registry} ${recordKey(r)}`, r.id);
      }
    }
  }
  for (const [label, commands] of Object.entries(mod!.scripts.labels)) {
    const same = commands.length >= MIN_COMMANDS && scripts.get(scriptKey(commands));
    if (same) refused.push(`the script ${label} is ${same}`);
  }
  const replaced: string[] = [];
  const copied: string[] = [];
  for (const [registry, list] of Object.entries(mod!.registries)) {
    for (const r of list) {
      const text = registry === 'texts' ? (r.text as string) : '';
      const same = text.length >= MIN_TEXT ? texts.get(text) : records.get(`${registry} ${recordKey(r)}`);
      if (same) copied.push(`${registry} ${r.id} (${same})`);
      else if (ids.has(`${registry} ${r.id}`)) replaced.push(`${registry} ${r.id}`);
    }
  }
  const warnings: string[] = [];
  if (copied.length) warnings.push(`${copied.length} of the mod's records say the same as the game's: ${some(copied)}. Name the game's own by its id instead.`);
  if (replaced.length) warnings.push(`data.json replaces ${replaced.length} of the game's records whole: ${some(replaced)}. Patch the fields you change instead (patches.json): the rest is the game's, and other mods may have changed it.`);
  return { refused, warnings };
}
