/**
 * The pokeheartgold mode of the names generator: writes packages/importer/data/hgss-names.json, the names-only
 * tables the HeartGold importer (packages/importer/src/hgss/base.ts) uses for readable ids.
 *
 * Reads pret/pokeheartgold (no licence: names and structure only), and pret/pokeplatinum for one table: the engine's
 * menus ask for Platinum's message names, so `uiTexts` pairs each of those names (the fixture's UI_TEXTS keys, the
 * names the UI asks a base pack for, and every name the menus check: packages/menus `menuTextNames`) with the HeartGold message whose English text is the same in both decomps
 * (compared without line breaks, spaces, case and colour codes). Only the two ids are written, never the text.
 *
 *   pnpm names:hgss [path/to/pokeheartgold] [path/to/pokeplatinum]
 *
 * The decomps are found from the arguments, $POKEHEARTGOLD_DIR / $POKEPLATINUM_DIR, or the nearest
 * `reference-projects/<name>` above this file.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { HgssNamesFile } from '../../packages/importer/src/hgss/names.ts';
import type { Runs } from '../../packages/importer/src/names.ts';
import { menuTextNames } from '../../packages/menus/src/index.ts';
import { UI_TEXTS } from '../fixtures/ui-texts.ts';

const outFile = resolve(import.meta.dirname, '../../packages/importer/data/hgss-names.json');

function findDecomp(name: string, arg: string | undefined, env: string): string {
  const given = arg ?? process.env[env];
  if (given) return resolve(given);
  for (let d = import.meta.dirname; d !== dirname(d); d = dirname(d)) {
    const p = join(d, 'reference-projects', name);
    if (existsSync(p)) return p;
  }
  throw new Error(`${name} decomp not found; pass its path or set ${env}`);
}

const hg = findDecomp('pokeheartgold', process.argv[2], 'POKEHEARTGOLD_DIR');
const pl = findDecomp('pokeplatinum', process.argv[3], 'POKEPLATINUM_DIR');
const read = (root: string, p: string) => readFileSync(join(root, p), 'utf8').replace(/\r/g, '');

/** `#define NAME expr` lines of a header, evaluated in order (numbers, earlier names, + - * << | and parentheses). */
function defines(path: string, known = new Map<string, number>()): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of read(hg, path).matchAll(/^#define[ \t]+([A-Z_][A-Z0-9_]*)[ \t]+(.+?)[ \t]*(?:\/\/.*)?$/gm)) {
    const [, name, expr] = m as unknown as [string, string, string];
    const resolved = expr.replace(/0x[0-9a-fA-F]+|[A-Za-z_][A-Za-z0-9_]*/g, (id) => {
      if (id.startsWith('0x')) return id;
      const v = out.get(id) ?? known.get(id);
      return v === undefined ? `@${id}` : String(v);
    });
    if (resolved.includes('@') || !/^[0-9a-fA-Fx+\-*<>|() ]+$/.test(resolved)) continue;
    out.set(name, Number(new Function(`return (${resolved});`)()));
  }
  return out;
}

function toRuns(entries: [number, string][]): Runs {
  const sorted = [...new Map(entries).entries()].sort((a, b) => a[0] - b[0]);
  const runs: Runs = [];
  for (const [v, name] of sorted) {
    const last = runs[runs.length - 1];
    if (last && last[0] + last[1].length === v) last[1].push(name);
    else runs.push([v, [name]]);
  }
  return runs;
}

/** Dense list by value of the names with `prefix` (the first name of a value wins: later ones are aliases). */
function dense(map: Map<string, number>, prefix: string, skip: RegExp = /^$/): (string | null)[] {
  const out: (string | null)[] = [];
  for (const [name, v] of map) {
    if (!name.startsWith(prefix) || skip.test(name)) continue;
    while (out.length <= v) out.push(null);
    out[v] ??= name;
  }
  return out;
}

const firstPerValue = (map: Map<string, number>, prefix: string, skip: RegExp = /^$/): [number, string][] => {
  const seen = new Set<number>();
  return [...map].filter(([n, v]) => n.startsWith(prefix) && !skip.test(n) && !seen.has(v) && seen.add(v)).map(([n, v]) => [v, n]);
};

const maps = defines('include/constants/maps.h');
const zones = dense(maps, 'MAP_', /^MAP_ID_MAX$/);
if (zones.length !== 540 || zones.some((z) => z === null)) throw new Error(`maps.h: ${zones.length} zones, expected 540 named (unnamed: ${zones.flatMap((z, i) => (z ? [] : [i])).join(", ")})`);

const sprites = toRuns(firstPerValue(defines('include/constants/sprites.h'), 'SPRITE_'));
const varsMap = defines('include/constants/vars.h');
const flagsMap = defines('include/constants/flags.h', defines('include/constants/trainers.h'));
const flags = toRuns(firstPerValue(flagsMap, 'FLAG_', /^FLAG_ACTION_|^FLAG_NOTHING$/).filter(([v]) => v > 0 && v < 0x4000));
const vars = toRuns(firstPerValue(varsMap, 'VAR_', /^VAR_BASE$/).filter(([v]) => v >= 0x4000));
const species = dense(defines('include/constants/species.h'), 'SPECIES_', /^SPECIES_(EGG|BAD_EGG|MANAPHY_EGG)$|_COUNT$|^SPECIES_MAX$/);
const items = dense(defines('include/constants/items.h'), 'ITEM_', /^ITEM_(MAX|COUNT)|_FIRST$|_LAST$|_COUNT$|_START$|_END$/);
const weathers = toRuns(firstPerValue(defines('include/constants/weather.h'), 'WEATHER_'));
const movementActions = toRuns(firstPerValue(defines('include/constants/movements.h'), 'MOVEMENT_'));

/** `enum TILE_BEHAVIOR` (C enum: implicit values count up from the last explicit one). */
const tileBehaviors: (string | null)[] = [];
{
  const body = /enum TILE_BEHAVIOR \{([^}]*)\}/.exec(read(hg, 'include/constants/metatile_behavior.h'))?.[1];
  if (!body) throw new Error('enum TILE_BEHAVIOR not found');
  let next = 0;
  for (const raw of body.split(',')) {
    const entry = raw.replace(/\/\/.*$/gm, '').trim();
    if (!entry) continue;
    const m = /^(TILE_BEHAVIOR_\w+)(?:\s*=\s*(0x[0-9a-fA-F]+|\d+))?$/.exec(entry);
    if (!m) throw new Error(`TILE_BEHAVIOR: cannot parse "${entry}"`);
    const v = m[2] !== undefined ? Number(m[2]) : next;
    while (tileBehaviors.length < v) tileBehaviors.push(null);
    tileBehaviors[v] = m[1]!;
    next = v + 1;
  }
}

// --- text banks: per msg member its file stem, and the message ids that are not `<stem>_<nnnnn>` ---
const msgDir = join(hg, 'files/msgdata/msg');
const flat = (t: unknown) => (Array.isArray(t) ? t.join('') : String(t ?? ''));
const bankFiles = new Map(readdirSync(msgDir).flatMap((f) => (/^msg_(\d{4})(_\w+)?\.json$/.test(f) ? [[Number(f.slice(4, 8)), f] as const] : [])));
const count = Math.max(...bankFiles.keys()) + 1;
const hgTexts: { id: string; text: string }[] = [];
const textBanks: HgssNamesFile['textBanks'] = Array.from({ length: count }, (_, b) => {
  const file = bankFiles.get(b);
  if (!file) return { stem: `msg_${String(b).padStart(4, '0')}` };
  const stem = file.replace(/\.json$/, '');
  const messages = (JSON.parse(readFileSync(join(msgDir, file), 'utf8')) as { messages: { id: string; en_US?: unknown }[] }).messages;
  const named: [number, string][] = [];
  messages.forEach((m, i) => {
    if (m.id !== `${stem}_${String(i).padStart(5, '0')}`) named.push([i, m.id]);
    hgTexts.push({ id: m.id, text: flat(m.en_US) });
  });
  return named.length ? { stem, named } : { stem };
});

// --- script files: scr_seq member names in order ---
const scripts = readdirSync(join(hg, 'files/fielddata/script/scr_seq'))
  .filter((f) => /^scr_seq_\d{4}(_\w+)?\.s$/.test(f))
  .sort()
  .map((f) => f.replace(/\.s$/, ''));
if (scripts.length !== 965) throw new Error(`scr_seq: ${scripts.length} files, expected 965`);

// --- the engine's Platinum-named UI messages → the HeartGold message with the same English text ---
const key = (t: string) => t.replace(/\{COLOR [^}]*\}/g, '').replace(/\s+/g, '').toLowerCase();
const hgByKey = new Map<string, string>();
for (const { id, text } of hgTexts) if (text && !hgByKey.has(key(text))) hgByKey.set(key(text), id);
const plText = new Map<string, string>();
for (const f of readdirSync(join(pl, 'res/text'))) {
  if (!f.endsWith('.json')) continue;
  for (const m of (JSON.parse(readFileSync(join(pl, 'res/text', f), 'utf8')) as { messages: { id?: string; en_US?: unknown }[] }).messages) if (m.id) plText.set(m.id, flat(m.en_US));
}
const uiTexts: Record<string, string | null> = {};
const uiNames = [...new Set([...Object.keys(UI_TEXTS), ...menuTextNames()])].sort();
for (const name of uiNames) {
  const t = plText.get(name);
  uiTexts[name] = (t === undefined ? undefined : hgByKey.get(key(t))) ?? null;
}

const names: HgssNamesFile = {
  source: 'pret/pokeheartgold (names only); uiTexts pairs pret/pokeplatinum message ids with pokeheartgold ones by equal text',
  zones: zones as string[],
  sprites,
  flags,
  vars,
  species,
  items,
  weathers,
  tileBehaviors,
  movementActions,
  textBanks,
  scripts,
  uiTexts,
};

/** One top-level key per line group, one list entry per line: small diffs, still compact. */
const parts = Object.entries(names).map(([k, v]) => {
  if (Array.isArray(v) && v.length > 0 && typeof v[0] === 'object') return `${JSON.stringify(k)}: [\n${v.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
  return `${JSON.stringify(k)}: ${JSON.stringify(v)}`;
});
writeFileSync(outFile, `{\n${parts.join(',\n')}\n}\n`);
console.log(`hgss-names.json: ${zones.length} zones, ${textBanks.length} text banks, ${scripts.length} script files, ${Object.values(uiTexts).filter(Boolean).length} of ${uiNames.length} UI names paired`);
