/**
 * What each script op takes, from the command table: the kinds the TypeScript builder is generated with
 * (packages/script/tools/gen-ops.ts) and a mod's `scripts.ir` is checked against (check-scripts.ts).
 */
import { LOCAL_BANK_OPS, type CommandSpec } from './commands.ts';
import { RECORD_REF_KIND, REF_OPERANDS } from './ref-operands.ts';

export interface OperandInfo {
  name: string;
  /** An int's width, `value` (an int or a var; `value:<kind>`: a ref of that kind too), `condition`, a ref kind, or `record`. */
  kind: string;
}

/** The operands of one table op, in the form the decoder writes them. */
export function operandsOf(c: CommandSpec): OperandInfo[] {
  const kindOf = (o: CommandSpec['operands'][number], i: number): string => {
    if (o.type === 'rel') return c.name === 'apply_movement' ? 'movement' : 'label';
    if (i === 0 && (c.name === 'go_to_if' || c.name === 'call_if')) return 'condition';
    if (c.name === 'call_common_script') return 'label';
    if (o.kind === 'msg') return 'text';
    if (o.kind === 'flag' || o.kind === 'var') return o.kind;
    // An operand that names a record also takes a ref of that kind, be it a var-or-value one or a plain number (play_boat_cutscene's map).
    const registry = REF_OPERANDS[c.name]?.[i];
    if (registry) return `value:${RECORD_REF_KIND[registry]}`;
    return o.kind === 'vov' ? 'value' : o.type;
  };
  const out = c.operands.map((o, i) => ({ name: o.name, kind: kindOf(o, i) }));
  // Operands the decoder appends to the table's (decode.ts): the script's text bank, the frontier scene's label.
  if (LOCAL_BANK_OPS.has(c.name)) out.push({ name: 'textBank', kind: 'u16' });
  if (c.name === 'launch_battle_frontier_scene') out.push({ name: 'entry', kind: 'label' });
  return out;
}
