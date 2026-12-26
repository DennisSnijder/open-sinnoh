/**
 * Engine-owned ops (OpenSinnoh, not the DS; docs/decisions.md, Mods): the few the engine adds for mods, under the
 * reserved `opensinnoh_` prefix so they never clash with a decomp command name. They have no opcode (no ROM script
 * uses them), count as implemented in coverage, and the TypeScript builder gets a method for each
 * (packages/script/tools/gen-ops.ts reads this table). `opensinnoh_static_battle` is in static-ops.ts.
 */
import type { Arg, Id, RefKind } from '@opensinnoh/core';
import { registerPoketchApp, takePoketchApp } from '@opensinnoh/contracts';
import { RECORD_REF_KIND } from './ref-operands.ts';
import type { Handler, Runner } from './runner.ts';

export interface EngineCommandSpec {
  name: `opensinnoh_${string}`;
  /** Each operand is a ref of that kind (`encounter(x:ID)`), or `record`: a `map`, `species`, `item` or `trainer` ref. */
  operands: { name: string; kind: RefKind | 'record' }[];
  /** One line for the docs and the builder. */
  doc: string;
}

export const ENGINE_COMMANDS: readonly EngineCommandSpec[] = [
  {
    name: 'opensinnoh_static_battle',
    operands: [{ name: 'encounter', kind: 'encounter' }],
    doc: 'Starts a `staticEncounters` record\'s battle (as start_wild_battle, or start_legendary_battle when it is legendary); get_battle_result and check_won_battle read its result.',
  },
  {
    name: 'opensinnoh_set_var_from_record',
    operands: [{ name: 'dest', kind: 'var' }, { name: 'record', kind: 'record' }],
    doc: 'Sets a var to a record\'s number (its `sourceIndex`), for the ROM\'s common scripts that read a zone, species, item or trainer number from a var (CommonScript_AddItemQuantityNoLineFeed); fails for a record without one (a mod\'s own).',
  },
  {
    name: 'opensinnoh_party_follower_movement',
    operands: [{ name: 'movement', kind: 'movement' }],
    doc: 'The following Pokémon, when one is out, plays a movement that keeps it on its tile (a turn, an emote); wait_movement does not wait for it, so the script plays the same with and without one.',
  },
  {
    name: 'opensinnoh_give_poketch_app',
    operands: [{ name: 'app', kind: 'poketchApp' }],
    doc: 'Gives the player a mod\'s Pokétch app (a `poketchApps` record), as register_poketch_app gives a base app by its number; giving one twice does nothing.',
  },
  {
    name: 'opensinnoh_take_poketch_app',
    operands: [{ name: 'app', kind: 'poketchApp' }],
    doc: 'Takes a mod\'s Pokétch app back, with its saved state; when it is shown, the Pokétch moves on to the next app. Taking one the player does not have does nothing.',
  },
  {
    name: 'opensinnoh_set_weather',
    operands: [{ name: 'weather', kind: 'weather' }],
    doc: 'Changes the weather of the map at once, with its light, fog and sky (a `weathers` record), until the player goes to another map; in a map\'s transition script it is the weather the map opens with.',
  },
  {
    name: 'opensinnoh_run_label',
    operands: [{ name: 'label', kind: 'label' }],
    doc: 'Runs a label to its end at once, as a map\'s load script runs (it must not wait), then goes on: an expansion runs a game\'s own new-game script on the first arrival, whose `end` would otherwise end the caller.',
  },
];

export const ENGINE_OPS: ReadonlySet<string> = new Set(ENGINE_COMMANDS.map((c) => c.name));

const RECORD_KINDS = new Set<string>(Object.values(RECORD_REF_KIND));
const REGISTRY = Object.fromEntries(Object.entries(RECORD_REF_KIND).map(([registry, kind]) => [kind, registry])) as Record<string, keyof typeof RECORD_REF_KIND>;

export function engineHandlers(r: Runner): Record<string, Handler> {
  const modApp = (a: Arg | undefined): Id => {
    const id = r.ref(a, 'poketchApp');
    if (!r.registries.poketchApps.has(id)) throw new Error(`unknown poketchApps record ${id}`);
    return id;
  };
  return {
    opensinnoh_set_var_from_record: (t, _c, a) => {
      const ref = a[1];
      if (!ref || !('id' in ref) || !RECORD_KINDS.has(ref.kind)) throw new Error(`expected a map, species, item or trainer ref, got ${JSON.stringify(ref)}`);
      const registry = REGISTRY[ref.kind]!;
      const rec = r.registries[registry].get(ref.id);
      if (!rec) throw new Error(`unknown ${registry} record ${ref.id}`);
      if (rec.sourceIndex === undefined) throw new Error(`${ref.id} has no number (sourceIndex): name it by ref where the op takes one`);
      r.setVar(t, r.ref(a[0], 'var'), rec.sourceIndex);
      return 'continue';
    },
    opensinnoh_party_follower_movement: (_t, _c, a) => (r.field.partyFollowerMovement(r.ref(a[0], 'movement')), 'continue'),
    opensinnoh_give_poketch_app: (_t, _c, a) => (registerPoketchApp(r.state.poketch, modApp(a[0]), r.registries.poketchApps), 'continue'),
    opensinnoh_take_poketch_app: (_t, _c, a) => (takePoketchApp(r.state.poketch, modApp(a[0]), r.registries.poketchApps), 'continue'),
    opensinnoh_set_weather: (_t, _c, a) => {
      const id = r.ref(a[0], 'weather');
      if (!r.registries.weathers.has(id)) throw new Error(`unknown weathers record ${id}`);
      r.field.setWeather(id);
      return 'continue';
    },
    opensinnoh_run_label: (t, _c, a) => (r.runImmediate({ label: r.ref(a[0], 'label'), zone: t.zone, source: 'new-game' }), 'continue'),
  };
}
