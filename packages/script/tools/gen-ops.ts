/**
 * Generates packages/script/src/ops.ts (one typed builder method per script op) from the VM's op table,
 * packages/vm/src/data/commands.json, the ref operands (packages/vm/src/ref-operands.ts) and the engine-owned ops
 * (packages/vm/src/engine-ops.ts). Run: pnpm tsx packages/script/tools/gen-ops.ts
 * `ops.test.ts` fails when the committed file is out of date.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import table from '../../vm/src/data/commands.json' with { type: 'json' };
import { LOCAL_BANK_OPS } from '../../vm/src/commands.ts';
import { ENGINE_COMMANDS } from '../../vm/src/engine-ops.ts';
import { RECORD_REF_KIND, REF_OPERANDS } from '../../vm/src/ref-operands.ts';

export const OPS_FILE = join(import.meta.dirname, '../src/ops.ts');

interface Operand {
  name: string;
  type: string;
  kind?: string;
}

/** The builder's operand kind for one table operand (the IR form the decoder writes for it). */
function operandKind(op: string, o: Operand, i: number): string {
  if (o.type === 'rel') return op === 'apply_movement' ? 'movement' : 'label';
  if (i === 0 && (op === 'go_to_if' || op === 'call_if')) return 'condition';
  if (op === 'call_common_script') return 'label';
  if (o.kind === 'msg') return 'text';
  if (o.kind === 'flag') return 'flag';
  if (o.kind === 'var') return 'var';
  // A plain number that names a record (play_boat_cutscene's map) also takes a ref of that kind, as a var-or-value one.
  if (o.kind === undefined && REF_OPERANDS[op]?.[i]) return `value:${RECORD_REF_KIND[REF_OPERANDS[op][i]]}`;
  if (o.kind === 'vov') {
    // A var-or-value operand that names a record (vm REF_OPERANDS) also takes a ref of that kind.
    const registry = REF_OPERANDS[op]?.[i];
    return registry ? `value:${RECORD_REF_KIND[registry]}` : 'value';
  }
  return o.type;
}

const TS_TYPE: Record<string, string> = {
  u8: 'number',
  u16: 'number',
  u32: 'number',
  value: 'Value',
  'value:map': 'Value | MapRef',
  'value:species': 'Value | SpeciesRef',
  'value:item': 'Value | ItemRef',
  'value:trainer': 'Value | TrainerRef',
  var: 'Var',
  flag: 'Flag',
  text: 'Text',
  label: 'LabelRef',
  movement: 'Movement',
  condition: 'Condition',
  encounter: 'Encounter',
  poketchApp: 'PoketchApp',
  record: 'RecordRef',
};
const RESERVED = new Set(['break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'new', 'null', 'return', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with']);

export const methodName = (op: string) => op.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

export function generateOps(): string {
  const methods: string[] = [];
  const rows: string[] = [];
  const seen = new Set<string>();
  const commands = table.commands as { name: string; macro: string; operands: Operand[]; variable?: string }[];
  // Every listed ref operand is a var-or-value operand of a real op.
  for (const [op, operands] of Object.entries(REF_OPERANDS)) {
    const c = commands.find((x) => x.name === op);
    for (const i of Object.keys(operands)) {
      const o = c?.operands[Number(i)];
      if (o?.kind !== 'vov' && !(o && o.kind === undefined && /^u(8|16|32)$/.test(o.type))) fail(`REF_OPERANDS: ${op} operand ${i} is neither a var-or-value operand nor a number`);
    }
  }
  for (const c of commands) {
    const method = methodName(c.name);
    if (seen.has(method)) throw new Error(`two ops make the method ${method}`);
    seen.add(method);
    const operands = c.operands.map((o, i) => ({ name: o.name, kind: operandKind(c.name, o, i) }));
    // Operands the decoder appends to the table's (vm decode.ts): the script's text bank, the frontier scene's label.
    if (LOCAL_BANK_OPS.has(c.name)) operands.push({ name: 'textBank', kind: 'u16' });
    if (c.name === 'launch_battle_frontier_scene') operands.push({ name: 'entry', kind: 'label' });
    const used = new Set<string>();
    const params = operands.map((o, i) => {
      let name = /^[A-Za-z_]\w*$/.test(o.name) && !RESERVED.has(o.name) ? o.name : `arg${i}`;
      if (used.has(name)) name = `${name}${i}`;
      used.add(name);
      return `${name}: ${TS_TYPE[o.kind]}`;
    });
    if (c.variable) params.push('...more: Value[]');
    const kinds = [...operands.map((o) => `'${o.kind}'`), ...(c.variable ? [`'...value'`] : [])];
    methods.push(`  /** \`${c.name}\` (decomp ${c.macro}) */\n  ${method}(${params.join(', ')}): void;`);
    rows.push(`  ${method}: ['${c.name}'${kinds.map((k) => `, ${k}`).join('')}],`);
  }
  // Engine-owned ops (no opcode, no decomp macro): every operand is a ref.
  for (const c of ENGINE_COMMANDS) {
    const method = methodName(c.name);
    if (seen.has(method)) throw new Error(`two ops make the method ${method}`);
    seen.add(method);
    const params = c.operands.map((o) => `${o.name}: ${TS_TYPE[o.kind] ?? fail(`${c.name}: no builder type for a ${o.kind} operand`)}`);
    methods.push(`  /** \`${c.name}\` (engine-owned): ${c.doc} */\n  ${method}(${params.join(', ')}): void;`);
    rows.push(`  ${method}: ['${c.name}'${c.operands.map((o) => `, '${o.kind}'`).join('')}],`);
  }
  return `// Generated by packages/script/tools/gen-ops.ts from packages/vm/src/data/commands.json, ref-operands.ts and engine-ops.ts. Do not edit.
import type { Condition, Encounter, Flag, ItemRef, LabelRef, MapRef, Movement, PoketchApp, RecordRef, SpeciesRef, Text, TrainerRef, Value, Var } from './refs.ts';

/**
 * Operand kinds: an int of that width, a value (int or var; \`value:<kind>\` also a ref of that kind, vm REF_OPERANDS),
 * a ref (\`record\`: a map, species, item or trainer ref), a branch condition; \`...value\` takes the rest.
 */
export type OperandKind = 'u8' | 'u16' | 'u32' | 'value' | 'value:map' | 'value:species' | 'value:item' | 'value:trainer' | 'var' | 'flag' | 'text' | 'label' | 'movement' | 'condition' | 'encounter' | 'poketchApp' | 'record' | '...value';

/** Builder method → [IR op, operand kinds...]. */
export const OPS: Record<string, readonly [string, ...OperandKind[]]> = {
${rows.join('\n')}
};

/** One method per script op, in opcode order, then the engine-owned ops. */
export interface Ops {
${methods.join('\n')}
}
`;
}

if (process.argv[1] === import.meta.filename) {
  writeFileSync(OPS_FILE, generateOps());
  console.log('wrote', OPS_FILE);
}

function fail(message: string): never {
  throw new Error(message);
}
