/**
 * The sim's gen 4 tables in a build, where tools/battle-sim.ts writes them out in two parts: what gen 4's games have, and
 * later games' Pokémon, moves, abilities and items, which only a mod can name (docs/modding.md) and only a game with mods
 * loads. Outside a build (tests, the CLI) the sim is the package as published: whole, and none of this is used.
 */
import { lazyTable, type Table } from './lazy.ts';

/** A table's entries by id: as JSON, or, for one with functions in it, a function that makes it. */
type Entries = Table<string | (() => object)>;
/** The tables, and the sim's id behind each other name for one: made when first used. */
export interface Part {
  tables: Table<() => Entries>;
  aliases: () => Table<string>;
}
/** The rest of both, and the order of all entries: Metronome picks a move by it. */
export interface Rest extends Part {
  order: Table<string>;
}

let tables: Table<() => Entries> = {};
let aliases: () => Table<string> = () => ({});
let rest: (() => Promise<{ rest: Rest }>) | null = null;

const once = <T>(make: () => T): (() => T) => {
  let made: T | undefined;
  return () => (made ??= make());
};

export function gen4Tables(first: Part, later: () => Promise<{ rest: Rest }>): Table<Table> {
  tables = Object.fromEntries(Object.entries(first.tables).map(([table, entries]) => [table, once(entries)]));
  aliases = once(first.aliases);
  rest = later;
  return Object.fromEntries(Object.keys(tables).map((table) => [
    table,
    lazyTable((id) => Object.hasOwn(tables[table]!(), id), () => Object.keys(tables[table]!()), (id) => {
      const entry = tables[table]!()[id]!;
      return typeof entry === 'string' ? (JSON.parse(entry) as object) : entry();
    }),
  ]));
}

export function gen4Alias(id: string): string | undefined {
  return Object.hasOwn(aliases(), id) ? aliases()[id] : undefined;
}

/** The later games' part is not in. */
export const lacksLaterGames = (): boolean => rest !== null;

export async function loadLaterGames(): Promise<void> {
  if (!rest) return;
  const { rest: later } = await rest();
  for (const [table, order] of Object.entries(later.order)) {
    const all = { ...tables[table]!(), ...later.tables[table]!() };
    const entries = Object.fromEntries(order.split(' ').map((id) => [id, all[id]!]));
    tables[table] = () => entries;
  }
  const names = { ...aliases(), ...later.aliases() };
  aliases = () => names;
  rest = null;
}
