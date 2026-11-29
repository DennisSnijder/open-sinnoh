/**
 * Engine-owned ops (OpenSinnoh, not the DS; docs/decisions.md, Mods): the few the engine adds for mods, under the
 * reserved `opensinnoh_` prefix so they never clash with a decomp command name. They have no opcode (no ROM script
 * uses them), count as implemented in coverage, and the TypeScript builder gets a method for each
 * (packages/script/tools/gen-ops.ts reads this table).
 */
import type { RefKind } from '@opensinnoh/core';

export interface EngineCommandSpec {
  name: `opensinnoh_${string}`;
  /** Each operand is a ref of that kind (`encounter(x:ID)`). */
  operands: { name: string; kind: RefKind }[];
  /** One line for the docs and the builder. */
  doc: string;
}

export const ENGINE_COMMANDS: readonly EngineCommandSpec[] = [
  {
    name: 'opensinnoh_static_battle',
    operands: [{ name: 'encounter', kind: 'encounter' }],
    doc: 'Starts a `staticEncounters` record\'s battle (as start_wild_battle, or start_legendary_battle when it is legendary); get_battle_result and check_won_battle read its result.',
  },
];

export const ENGINE_OPS: ReadonlySet<string> = new Set(ENGINE_COMMANDS.map((c) => c.name));
