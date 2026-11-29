/** The eject round trip for tests: eject each label, run the printed module in memory, compile it back. */
import type { Command, Id, ScriptIR } from '@opensinnoh/core';
import * as script from '../src/index.ts';
import { compile, ejectLabel, ejectedLabels, type Label } from '../src/index.ts';

/**
 * Runs an ejected module in memory (plain JavaScript apart from its import and export), so the round trip
 * compiles exactly the text eject printed and nothing is written.
 */
export function evaluateEjected(source: string): Label[] {
  const body = source.replace(/^import \{[^}]*\} from '@opensinnoh\/script';$/m, '').replace(/^export default /m, 'return ');
  return new Function(...Object.keys(script), body)(...Object.values(script)) as Label[];
}

export interface RoundTrip {
  /** Every label some eject printed and compiled back. */
  compiled: Set<Id>;
  /** Labels whose compiled commands differ from the IR's, or whose eject printed other labels than it reaches. */
  different: Id[];
  /** Labels eject refused, with the reason. */
  refused: Map<Id, string>;
}

/** Ejects every label of the IR on its own and compiles each module back. */
export function roundTrip(ir: ScriptIR): RoundTrip {
  const out: RoundTrip = { compiled: new Set(), different: [], refused: new Map() };
  for (const id of Object.keys(ir.labels) as Id[]) {
    let source: string;
    try {
      source = ejectLabel(ir.labels, id);
    } catch (e) {
      out.refused.set(id, (e as Error).message);
      continue;
    }
    const back = compile(evaluateEjected(source));
    if (JSON.stringify(Object.keys(back.labels)) !== JSON.stringify(ejectedLabels(ir.labels, id))) out.different.push(id);
    for (const [lid, cmds] of Object.entries(back.labels) as [Id, Command[]][]) {
      out.compiled.add(lid);
      if (JSON.stringify(cmds) !== JSON.stringify(ir.labels[lid])) out.different.push(lid);
    }
  }
  return out;
}
