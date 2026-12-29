/** The battle engine's simulator as the build writes it (battle-sim.ts) against the package it is made from. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import type { Part, Rest } from '../packages/battle/src/sim/tables.ts';
import { gen4Modules, installedSim } from './battle-sim.ts';

const sim = installedSim();
const dex = sim.Dex.forGen(4);
const data = dex.data as unknown as Record<string, Record<string, object>>;
const modules = gen4Modules(sim);
const value = <T>(code: string) => new Function(code.replace(/^export const \w+ =/, 'return'))() as T;
const [first, rest] = [value<Part>(modules.gen4), value<Rest>(modules.later)];
const has = (table: string, id: string) => Object.hasOwn(first.tables[table]!(), id);
/** Functions as their text. */
const shown = (entry: object) => JSON.stringify(entry, (_, v: unknown) => (typeof v === 'function' ? v.toString() : v === undefined ? 'undefined' : v));

describe('the built simulator', () => {
  it.each(Object.keys(first.tables))('has gen 4’s %s, all of them in their order', (table) => {
    const all = { ...first.tables[table]!(), ...rest.tables[table]!() };
    expect(Object.keys(all).length).toBe(Object.keys(first.tables[table]!()).length + Object.keys(rest.tables[table]!()).length);
    expect(rest.order[table]!.split(' ')).toEqual(Object.keys(data[table]!));
    const wrong = Object.entries(data[table]!).filter(([id, entry]) => {
      const written = all[id]!;
      return (typeof written === 'string' ? written : shown(written())) !== shown(entry);
    });
    expect(wrong.map(([id]) => id)).toEqual([]);
  });

  it('has every alias', () => {
    expect({ ...first.aliases(), ...rest.aliases() }).toEqual(Object.fromEntries(dex.loadAliases()));
  });

  it('names nothing its modules lack', () => {
    for (const code of Object.values(modules)) {
      const found = new Linter().verify(code, [{ languageOptions: { ecmaVersion: 'latest', sourceType: 'module' }, rules: { 'no-undef': 'error' } }], { allowInlineConfig: false });
      expect(found.map((m) => m.message)).toEqual([]);
    }
  });

  it.each([
    ['names', []],
    // HeartGold's orbs share later games' names; as key items, no Pokémon holds them.
    ['hgss-names', ['ITEM_RED_ORB', 'ITEM_BLUE_ORB']],
  ])('has the ROM’s own without the later games’ part (%s.json)', (file, keyItems) => {
    const names = JSON.parse(readFileSync(join(import.meta.dirname, `../packages/importer/data/${file}.json`), 'utf8')) as Record<string, string[]>;
    const lost = ([['species', 'Pokedex', 'species'], ['moves', 'Moves', 'moves'], ['abilities', 'Abilities', 'abilities'], ['items', 'Items', 'items']] as const).flatMap(([list, table, kind]) =>
      names[list]!.filter((name) => {
        const known = dex[kind].get(name.slice(name.indexOf('_') + 1));
        return known.exists && known.num > 0 && !has(table, known.id);
      }));
    expect(lost).toEqual(keyItems);
  });
});
