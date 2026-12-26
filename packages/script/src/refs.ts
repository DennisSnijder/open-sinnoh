import { isId, type Id, type RefKind } from '@opensinnoh/core';
import type { Script } from './script.ts';

/** A reference to a record or label by id, printed as `kind(id)` in the IR. */
export interface Ref<K extends RefKind> {
  readonly kind: K;
  readonly id: Id;
}
export type Text = Ref<'text'>;
export type Flag = Ref<'flag'>;
export type Var = Ref<'var'>;
export type Movement = Ref<'movement'>;
export type LabelRef = Ref<'label'>;
/** A `staticEncounters` record (the engine-owned `opensinnoh_static_battle`). */
export type Encounter = Ref<'encounter'>;
/** A `poketchApps` record (a mod's Pokétch app: `opensinnoh_give_poketch_app`, `opensinnoh_take_poketch_app`). */
export type PoketchApp = Ref<'poketchApp'>;
/** A `weathers` record (`opensinnoh_set_weather`). */
export type WeatherRef = Ref<'weather'>;
/** A var-or-value operand: a number or a var. */
export type Value = number | Var;
/** Records an op may name by ref (vm REF_OPERANDS: only those operands take one, of their kind). */
export type MapRef = Ref<'map'>;
export type SpeciesRef = Ref<'species'>;
export type ItemRef = Ref<'item'>;
export type TrainerRef = Ref<'trainer'>;
export type SequenceRef = Ref<'sequence'>;
export type MartRef = Ref<'mart'>;
/** The records whose number `opensinnohSetVarFromRecord` reads. */
export type RecordRef = MapRef | SpeciesRef | ItemRef | TrainerRef;

export function ref<K extends RefKind>(kind: K, id: Id): Ref<K> {
  if (!isId(id)) throw new Error(`${kind}(${JSON.stringify(id)}): expected an id like "my-mod:NAME"`);
  return { kind, id };
}

export const text = (id: Id): Text => ref('text', id);
export const flag = (id: Id): Flag => ref('flag', id);
/** A var (`var` is a reserved word in TypeScript). */
export const variable = (id: Id): Var => ref('var', id);
export const movement = (id: Id): Movement => ref('movement', id);
export const map = (id: Id): MapRef => ref('map', id);
export const species = (id: Id): SpeciesRef => ref('species', id);
export const item = (id: Id): ItemRef => ref('item', id);
export const trainer = (id: Id): TrainerRef => ref('trainer', id);
/** Music, a fanfare or a sound (`playMusic`, `playFanfare`, `playSe`, `stopSe`, `waitSe`). */
export const sequence = (id: Id): SequenceRef => ref('sequence', id);
/** A shop's stock (`pokeMartSpecialties`). */
export const mart = (id: Id): MartRef => ref('mart', id);
export const encounter = (id: Id): Encounter => ref('encounter', id);
export const poketchApp = (id: Id): PoketchApp => ref('poketchApp', id);
export const weather = (id: Id): WeatherRef => ref('weather', id);

/** `go_to_if` / `call_if` conditions, on the last compare (`check_flag`: a set flag compares `eq`). */
export const CONDITIONS = ['lt', 'eq', 'gt', 'le', 'ge', 'ne'] as const;
export type Condition = (typeof CONDITIONS)[number];
const INVERSE: Record<Condition, Condition> = { lt: 'ge', ge: 'lt', gt: 'le', le: 'gt', eq: 'ne', ne: 'eq' };

/** A branch test: ops that set the compare result, then the condition that takes the branch. */
export interface Test {
  readonly kind: 'test';
  readonly check: (s: Script) => void;
  readonly cond: Condition;
}
/** What `s.if` takes: a flag (true when set) or a test. */
export type Cond = Flag | Test;

/** Any check op and condition, for branches the helpers below do not cover (`check_trainer_flag`). */
export const test = (check: (s: Script) => void, cond: Condition): Test => ({ kind: 'test', check, cond });

export const asTest = (c: Cond): Test => (c.kind === 'flag' ? test((s) => s.checkFlag(c), 'eq') : c);
export const not = (c: Cond): Test => {
  const t = asTest(c);
  return test(t.check, INVERSE[t.cond]);
};

const compare = (cond: Condition) => (v: Var, x: number | Var) =>
  test((s) => (typeof x === 'number' ? s.compareVarToValue(v, x) : s.compareVarToVar(v, x)), cond);
/** `compare_var_to_value` (or `compare_var_to_var`) and the condition. */
export const eq = compare('eq');
export const ne = compare('ne');
export const lt = compare('lt');
export const le = compare('le');
export const gt = compare('gt');
export const ge = compare('ge');
