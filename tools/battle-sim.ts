/**
 * The build's @pkmn/sim: the simulator with its data worked out ahead of time.
 *
 * As published, @pkmn/sim builds nine generations' tables each time it loads, each joined over the one after it, though our
 * battles read one: gen 4's (docs/research/battles.md §1.2). This plugin loads the package at build time, takes gen 4's
 * finished tables and writes them out so that an entry is made once a battle asks for it: from JSON, or by a function if
 * it has functions in it (packages/battle/src/sim/tables.ts). What only later games have goes in a chunk of its own, for games with mods.
 * The other generations' data modules become empty.
 *
 * Left out, as nothing in a battle reads it: learnsets, legality and Pokémon GO data (team validation), the format list and
 * its rulesets (our battles build their own formats, dex.ts) and descriptions.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type * as Sim from '../packages/battle/node_modules/@pkmn/sim';
import type { Plugin } from 'vite';

const RUNTIME = JSON.stringify(join(import.meta.dirname, '../packages/battle/src/sim/tables.ts'));
/** The modules with the entries. They import nothing, and vite.config.ts gives each a chunk of its own. */
export const GEN4 = '\0opensinnoh-battle-gen4';
const LATER = '\0opensinnoh-battle-later-games';
/** The tables a battle reads, each entry a function of its own. */
const TABLES = ['Moves', 'Items', 'Abilities', 'Conditions', 'Pokedex', 'FormatsData', 'TypeChart', 'Natures'] as const;

/** A data value as source: the package's own text for its functions. Anything but plain data and functions is an error. */
function source(value: unknown, path: string): string {
  if (typeof value === 'function') {
    const text = value.toString();
    const name = path.slice(path.lastIndexOf('.') + 1);
    // A method keeps its shorthand; the caller writes `name: ` before anything else.
    if (/^[\w$]+\s*\(/.test(text) && !/^function\s*\(/.test(text)) {
      if (!new RegExp(`^${name}\\s*\\(`).test(text)) throw new Error(`battle sim: the method at ${path} has another name`);
      return text;
    }
    return `${name}: ${text}`;
  }
  if (value === undefined || value === null || typeof value === 'boolean') return String(value);
  if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0))) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v, i) => (typeof v === 'function' ? fail(`${path}[${i}]`) : source(v, `${path}[${i}]`))).join(', ')}]`;
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return `{ ${Object.entries(value).map(([key, v]) => (typeof v === 'function' ? source(v, `${path}.${key}`) : `${JSON.stringify(key)}: ${source(v, `${path}.${key}`)}`)).join(', ')} }`;
  }
  return fail(path);
}
const fail = (path: string): never => {
  throw new Error(`battle sim: ${path} is not plain data`);
};

/** Whether JSON holds all of it: no function, and nothing undefined. */
const isJson = (value: unknown): boolean => (value !== null && typeof value === 'object' ? Object.values(value).every(isJson) : value !== undefined && typeof value !== 'function');

/** The installed package: packages/battle's own dependency. */
export function installedSim(): typeof Sim {
  return createRequire(join(import.meta.dirname, '../packages/battle/package.json'))('@pkmn/sim') as typeof Sim;
}

/** Whether a game of gen 4 has the entry: the rest are later games' and the sim's community's own (CAP). */
function ofGen4(dex: typeof Sim.Dex, table: string, id: string): boolean {
  const known = { Moves: dex.moves, Items: dex.items, Abilities: dex.abilities, Pokedex: dex.species, FormatsData: dex.species }[table];
  if (!known) return true;
  const entry = known.get(id);
  return entry.id === id && entry.gen <= 4 && entry.isNonstandard !== 'CAP' && entry.isNonstandard !== 'Custom' && !(known === dex.species && entry.num < 1);
}

/** The package's gen 4 data: what stands for `data/mods/gen4/index.mjs`, its games' entries and the later games'. */
export function gen4Modules(sim: typeof Sim = installedSim()): { index: string; gen4: string; later: string } {
  const dex = sim.Dex.forGen(4);
  const data = dex.data as unknown as Record<string, Record<string, unknown>>;
  const aliases = [...dex.loadAliases()];
  const part = (mine: (table: string, id: string) => boolean) => {
    const tables = TABLES.map((table) => {
      const entries = Object.entries(data[table]!).filter(([id]) => mine(table, id));
      const made = entries.map(([id, entry]) => `${JSON.stringify(id)}: ${isJson(entry) ? JSON.stringify(JSON.stringify(entry)) : `() => (${source(entry, `${table}.${id}`)})`}`);
      return `${table}: (() => ({\n${made.join(',\n')}\n}))`;
    });
    const named = Object.fromEntries(aliases.filter(([, id]) => mine('Aliases', id)));
    return `tables: {\n${tables.join(',\n')}\n},\naliases: (() => (${JSON.stringify(named)}))`;
  };
  const gen4 = (table: string, id: string) => (table === 'Aliases' ? ['Moves', 'Items', 'Abilities', 'Pokedex'].some((t) => id in data[t]! && ofGen4(dex, t, id)) : ofGen4(dex, table, id));
  const order = Object.fromEntries(TABLES.map((table) => [table, Object.keys(data[table]!).join(' ')]));
  return {
    gen4: `export const first = { ${part(gen4)} };`,
    index: [
      `import { gen4Tables } from ${RUNTIME};`,
      `import { first } from ${JSON.stringify(GEN4)};`,
      `const tables = gen4Tables(first, () => import(${JSON.stringify(LATER)}));`,
      ...TABLES.map((table) => `export const ${table} = tables.${table};`),
      `export const Scripts = ${source({ ...data.Scripts, inherit: 'base' }, 'Scripts')};`,
    ].join('\n'),
    later: `export const rest = { ${part((table, id) => !gen4(table, id))},\norder: ${JSON.stringify(order)} };`,
  };
}

/** What the package's other data modules become. A generation keeps its number, so the dex still loads it. */
function stub(path: string): string | null {
  const gens: Record<string, number> = { gen1: 1, gen2: 2, gen3: 3, gen5: 5, gen6: 6, gen7: 7, gen8: 8, gen8bdsp: 8, gen8legends: 8 };
  const gen = /^mods\/([^/]+)\/index$/.exec(path)?.[1];
  if (gen) return gens[gen] ? `export const Scripts = { gen: ${gens[gen]} };` : null;
  const empty: [RegExp, string][] = [
    [/^index$/, `export const Scripts = { gen: 9 }; ${['Rulesets', 'Abilities', 'Conditions', 'Items', 'Moves', 'Natures', 'Pokedex', 'TypeChart'].map((table) => `export const ${table} = {};`).join(' ')}`],
    [/^(mods\/[^/]+\/)?learnsets$/, 'export const Learnsets = {};'],
    [/^(mods\/[^/]+\/)?legality$/, 'export const Legality = {};'],
    [/^aliases$/, 'export const Aliases = {};'],
    [/^formats-data$/, 'export const FormatsData = {};'],
    [/^pokemongo$/, 'export const PokemonGoData = {};'],
    [/^text\/abilities$/, 'export const AbilitiesText = {};'],
    [/^text\/items$/, 'export const ItemsText = {};'],
    [/^text\/moves$/, 'export const MovesText = {};'],
    [/^text\/default$/, 'export const DefaultText = {};'],
  ];
  return empty.find(([re]) => re.test(path))?.[1] ?? null;
}

/** The sim makes a map of all 2,900 aliases to look one up. */
const GET_ALIAS = 'return this.loadAliases().get(id);';

/** The dexes of the other generations: gen 4's then stands on the base one, both of them empty of data. */
const OTHER_GENS = /^dexes\['gen(?!4')\w+'\] = new ModdedDex\('\w+'\);$/gm;

export function battleSim(): Plugin {
  let made: ReturnType<typeof gen4Modules> | undefined;
  const modules = () => (made ??= gen4Modules());
  return {
    name: 'opensinnoh-battle-sim',
    enforce: 'pre',
    resolveId: (id) => (id === GEN4 || id === LATER ? id : null),
    load(id) {
      if (id === GEN4) return modules().gen4;
      if (id === LATER) return modules().later;
      const path = id.replace(/\\/g, '/');
      if (/@pkmn\/sim\/build\/esm\/config\/formats\.mjs$/.test(path)) return 'export const Formats = [];';
      if (/@pkmn\/sim\/build\/esm\/sim\/dex\.mjs$/.test(path)) {
        const code = readFileSync(id, 'utf8');
        if (code.split(GET_ALIAS).length !== 2 || code.match(OTHER_GENS)?.length !== 9) throw new Error('battle sim: dex.mjs is not as expected');
        return `import { gen4Alias } from ${RUNTIME};\n${code.replace(GET_ALIAS, 'return gen4Alias(id);').replace(OTHER_GENS, '')}`;
      }
      const data = /@pkmn\/sim\/build\/esm\/data\/(.+)\.mjs$/.exec(path)?.[1];
      if (!data) return null;
      return data === 'mods/gen4/index' ? modules().index : stub(data);
    },
  };
}

/**
 * Output options for the battle engine's chunks. The entries' chunk is apart, since each of its functions is compiled when
 * its entry is asked for. The engine's own starts with V8's compile hint (https://v8.dev/blog/explicit-compile-hints):
 * Chromium then compiles its functions on the thread that downloads it, not on the main thread in the first battle. Other
 * browsers read a comment.
 */
export const battleChunks = {
  codeSplitting: { groups: [{ name: 'battle-gen4', test: (id: string) => id === GEN4 }] },
  postBanner: (chunk: { moduleIds: string[] }) => (chunk.moduleIds.some((id) => /[\\/]@pkmn[\\/]sim[\\/]/.test(id)) ? '//# allFunctionsCalledOnLoad\n' : ''),
};
