/**
 * Records by number (docs/research/johto-expansion.md decision 2). A record's `sourceIndex` is its game's number for it,
 * and the same number means another record in another game (Platinum's sprite 297 is not the HGSS add-on's), so every
 * lookup by number names the namespace whose number it means: a running script's game, the record's own (a zone's
 * sprites, a chunk's tile behaviours, a trainer's defeated flag) or the base game's (the engine's own systems).
 *
 * Species, moves, abilities, items, types, natures and growth rates are one numbering every game shares
 * (`bySharedSource`): a number names one record whatever its namespace.
 *
 * A second record with one number in one namespace (in one numbering, for the shared ones) throws: the pack loader builds
 * every index once (contracts `checkNumbers`), so a duplicate fails at load.
 */
import type { Id } from './ids.ts';

/** A record with an optional number. `archive`: the archive it is numbered in, when a registry numbers several. */
export interface Numbered {
  id: Id;
  sourceIndex?: number;
  archive?: string;
}

/** The namespace of an id (`platinum:MAP_X` → `platinum`). */
export const nsOf = (id: Id): string => id.slice(0, id.indexOf(':'));

const unnumbered = new WeakMap<ReadonlyMap<Id, Numbered>, ReadonlyMap<number, Numbered>>();
const running = new WeakMap<ReadonlyMap<Id, Numbered>, RunningNumbers<Numbered>>();

type Index = Map<string, Map<number, Numbered>>;
const own = new WeakMap<ReadonlyMap<Id, Numbered>, Index>();
const shared = new WeakMap<ReadonlyMap<Id, Numbered>, Map<number, Numbered>>();

function add(byNumber: Map<number, Numbered>, r: Numbered, where: string): void {
  const n = r.sourceIndex!;
  const other = byNumber.get(n);
  if (other) throw new Error(`${other.id} and ${r.id} both have number ${n}${where}: a number names one record`);
  byNumber.set(n, r);
}

const key = (ns: string, archive: string | undefined) => (archive === undefined ? ns : `${ns}/${archive}`);

/** The registry's numbers by namespace (and archive); built once per registry map, a duplicate throws. */
export function numberIndex(records: ReadonlyMap<Id, Numbered>): Index {
  let index = own.get(records);
  if (index) return index;
  index = new Map();
  for (const r of records.values()) {
    if (r.sourceIndex === undefined) continue;
    const k = key(nsOf(r.id), r.archive);
    let byNumber = index.get(k);
    if (!byNumber) index.set(k, (byNumber = new Map()));
    add(byNumber, r, ` in namespace ${k}`);
  }
  own.set(records, index);
  return index;
}

/** The shared numbering (species, moves, abilities, items, types, natures, growth rates); built once, a duplicate throws. */
export function sharedNumberIndex<T extends Numbered>(records: ReadonlyMap<Id, T>): ReadonlyMap<number, T> {
  let index = shared.get(records);
  if (!index) {
    index = new Map();
    for (const r of records.values()) if (r.sourceIndex !== undefined) add(index, r, ' (one numbering all games share)');
    shared.set(records, index);
  }
  return index as ReadonlyMap<number, Numbered> as ReadonlyMap<number, T>;
}

export interface RunningNumbers<T> {
  of(id: Id): number | undefined;
  readonly records: ReadonlyMap<number, T>;
}

/** The records without a number (a mod's), numbered for this run above every number in the registry, in load order. */
function unnumberedRecords<T extends Numbered>(records: ReadonlyMap<Id, T>): ReadonlyMap<number, T> {
  let index = unnumbered.get(records);
  if (!index) {
    let next = 0;
    for (const r of records.values()) next = Math.max(next, r.sourceIndex ?? 0);
    index = new Map([...records.values()].filter((r) => r.sourceIndex === undefined).map((r) => [++next, r]));
    unnumbered.set(records, index);
  }
  return index as ReadonlyMap<number, Numbered> as ReadonlyMap<number, T>;
}

/**
 * A number for every record of a shared numbering while the game runs: its own, or for one without (a mod's) the next
 * above every number in the registry, in load order. The battle needs them (the trainer AI works in numbers), and the
 * games' own scripts, which pass a species, move or item on in a var (`scriptNumber`). They change with the mods that are
 * on, so they are no part of the record and nothing keeps one.
 */
export function runningNumbers<T extends Numbered>(records: ReadonlyMap<Id, T>): RunningNumbers<T> {
  let r = running.get(records);
  if (!r) {
    const byNumber = new Map([...sharedNumberIndex<Numbered>(records), ...unnumberedRecords(records)]);
    const numbers = new Map([...byNumber].map(([n, record]) => [record.id, n]));
    running.set(records, (r = { of: (id) => numbers.get(id), records: byNumber }));
  }
  return r as unknown as RunningNumbers<T>;
}

/** The number a script's var holds for a record: its own, or a mod's record's for this run (`runningNumbers`). */
export function scriptNumber<T extends Numbered>(records: ReadonlyMap<Id, T>, id: Id): number {
  const r = records.get(id);
  if (!r) throw new Error(`${id} has no number: not in the packs`);
  return r.sourceIndex ?? [...unnumberedRecords(records)].find(([, own]) => own === r)![0];
}

/** The record without a number of its own that `scriptNumber` calls `n`, or undefined. */
export function unnumberedRecord<T extends Numbered>(records: ReadonlyMap<Id, T>, n: number): T | undefined {
  return unnumberedRecords(records).get(n);
}

/** The record numbered `n` in namespace `ns` (and `archive`, for a registry numbered per archive), or undefined. */
export function bySource<T extends Numbered>(records: ReadonlyMap<Id, T>, n: number, ns: string, archive?: string): T | undefined {
  return numberIndex(records).get(key(ns, archive))?.get(n) as T | undefined;
}

/** The record numbered `n` in a shared numbering (species, moves, abilities, items, types, natures, growth rates). */
export function bySharedSource<T extends Numbered>(records: ReadonlyMap<Id, T>, n: number): T | undefined {
  return sharedNumberIndex(records).get(n);
}

/** Whether a record is the one numbered `n` in namespace `ns` (a check of a record's own number against a game's constant). */
export const hasNumber = (r: Numbered | undefined, n: number, ns: string): boolean => r !== undefined && r.sourceIndex === n && nsOf(r.id) === ns;

/** A record's own number when it is of namespace `ns`, else undefined (a game's constants name only its own records). */
export const ownNumber = (r: Numbered | undefined, ns: string): number | undefined => (r !== undefined && nsOf(r.id) === ns ? r.sourceIndex : undefined);

/** The records of namespace `ns` with a number, by number (a range scan: the daily flags, the trainer flags). */
export function numbered<T extends Numbered>(records: ReadonlyMap<Id, T>, ns: string): ReadonlyMap<number, T> {
  return (numberIndex(records).get(ns) ?? new Map()) as ReadonlyMap<number, T>;
}
