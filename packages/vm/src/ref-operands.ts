/**
 * The var-or-value operands that name a zone, species, item, trainer, sequence or mart and so take a ref (`map(x:ZONE)`,
 * `species(…)`, `item(…)`, `trainer(…)`, `sequence(…)`, `mart(…)`: how a mod names its own records, which have no `sourceIndex`) as well
 * as a number looked up by `sourceIndex` (`Runner.record`). One list: the runner refuses a record ref in any other
 * operand, and the TypeScript builder (packages/script/tools/gen-ops.ts) lets only these operands take a ref, of
 * this kind.
 */
import type { Arg } from '@opensinnoh/core';

/** The IR ref kind that names a record of each registry. */
export const RECORD_REF_KIND = { zones: 'map', species: 'species', items: 'item', trainers: 'trainer', sequences: 'sequence', marts: 'mart' } as const;
/** The kinds `opensinnoh_set_var_from_record` takes: the numbers the ROM's common scripts read from a var. */
export const NUMBERED_KINDS: readonly string[] = ['map', 'species', 'item', 'trainer'];
export type RecordRegistry = keyof typeof RECORD_REF_KIND;

/** Op → operand index → the registry its ref names. */
export const REF_OPERANDS: Readonly<Record<string, Readonly<Record<number, RecordRegistry>>>> = {
  warp: { 0: 'zones' },
  // A map of another game (the Johto expansion's boat to New Bark): a ref, as the decoder writes a number.
  play_boat_cutscene: { 2: 'zones' },
  add_item: { 0: 'items' },
  remove_item: { 0: 'items' },
  can_fit_item: { 0: 'items' },
  check_item: { 0: 'items' },
  get_item_quantity: { 0: 'items' },
  buffer_item_name: { 1: 'items' },
  give_pokemon: { 0: 'species', 2: 'items' },
  check_party_has_species2: { 0: 'species' },
  play_cry: { 0: 'species' },
  draw_pokemon_preview: { 0: 'species' },
  start_wild_battle: { 0: 'species' },
  start_legendary_battle: { 0: 'species' },
  start_giratina_origin_battle: { 0: 'species' },
  start_trainer_battle: { 0: 'trainers', 1: 'trainers' },
  start_tag_battle: { 0: 'trainers', 1: 'trainers', 2: 'trainers' },
  start_first_battle: { 0: 'trainers' },
  play_trainer_encounter_bgm: { 0: 'trainers' },
  play_music: { 0: 'sequences' },
  play_fanfare: { 0: 'sequences' },
  play_se: { 0: 'sequences' },
  stop_se: { 0: 'sequences' },
  wait_se: { 0: 'sequences' },
  poke_mart_specialties: { 0: 'marts' },
};

const REGISTRY_OF = new Map<string, RecordRegistry>(Object.entries(RECORD_REF_KIND).map(([registry, kind]) => [kind, registry as RecordRegistry]));

/**
 * Throws on a record ref in an operand `REF_OPERANDS` does not list (or of another kind). The engine-owned ops
 * (`opensinnoh_`, engine-ops.ts) take refs by their own operand kinds, which their handlers check.
 */
export function checkRefOperands(op: string, args: readonly Arg[]): void {
  if (op.startsWith('opensinnoh_')) return;
  args.forEach((a, i) => {
    const registry = REGISTRY_OF.get(a.kind);
    if (registry && REF_OPERANDS[op]?.[i] !== registry) throw new Error(`operand ${i + 1} takes no ${a.kind}(...) ref`);
  });
}
