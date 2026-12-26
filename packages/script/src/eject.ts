/**
 * Eject: script IR back to TypeScript for the builder. A label and its inner blocks (the labels it branches to
 * whose id has a `/`: the importer's `File/off_xx`, the builder's `Label/1`) become one module, one
 * `label(id, (s) => …)` per IR label and one builder call per command, so `compile` gives the same IR back.
 * Branches stay `s.goToIf(…)` into the inner labels (no `s.if` is rebuilt); other labels stay references.
 */
import type { Arg, Command, Id } from '@opensinnoh/core';
import { OPS } from './ops.ts';
import { label as defineLabel } from './script.ts';
import * as refs from './refs.ts';

/** The ops whose label operand is a branch inside the script (followed into inner blocks). */
const BRANCHES = new Set(['go_to', 'go_to_if', 'call', 'call_if']);
/** IR op → builder method. */
const METHODS = new Map(Object.entries(OPS).map(([method, [op]]) => [op, method]));
/** A ref kind's helper in `@opensinnoh/script` (`var` is `variable`: a reserved word). */
const HELPER = { var: 'variable', flag: 'flag', label: 'label', text: 'text', movement: 'movement', species: 'species', item: 'item', map: 'map', trainer: 'trainer', encounter: 'encounter', poketchApp: 'poketchApp', weather: 'weather', sequence: 'sequence', mart: 'mart' } as const;

/** The label and the inner blocks it reaches through branches, in the order they are first reached. */
export function ejectedLabels(labels: Readonly<Record<Id, readonly Command[]>>, id: Id): Id[] {
  if (!labels[id]) throw new Error(`no label ${id}`);
  const out = [id];
  for (let i = 0; i < out.length; i++) {
    for (const c of labels[out[i]!]!) {
      if (!BRANCHES.has(c.op)) continue;
      for (const a of c.args) if (a.kind === 'label' && a.id.includes('/') && labels[a.id] && !out.includes(a.id)) out.push(a.id);
    }
  }
  return out;
}

const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

function value(a: Arg, helpers: Set<string>): unknown {
  if (a.kind === 'int' || a.kind === 'string') return a.value;
  helpers.add(HELPER[a.kind]);
  return refs.ref(a.kind, a.id);
}

function source(a: Arg): string {
  if (a.kind === 'int') return String(a.value);
  if (a.kind === 'string') return quote(a.value);
  return `${HELPER[a.kind]}(${quote(a.id)})`;
}

function method(c: Command, where: Id): string {
  const m = METHODS.get(c.op);
  if (m) return m;
  if (c.op.startsWith('fr_')) throw new Error(`${where} is a frontier scene (${c.op}): the frontier's own script, which TypeScript scripts do not cover`);
  throw new Error(`${where}: ${c.op} is not an op the builder knows`);
}

/**
 * The TypeScript module for a label (and its inner blocks), from the IR of the packs that define it. Refuses what
 * the builder cannot write, with the reason (an op it has no method for, an operand of the wrong kind), so what it
 * prints always compiles back to the same IR.
 */
export function ejectLabel(labels: Readonly<Record<Id, readonly Command[]>>, id: Id, header = ''): string {
  const ids = ejectedLabels(labels, id);
  const helpers = new Set(['label']);
  const blocks = ids.map((lid) => {
    const cmds = labels[lid]!;
    const calls = cmds.map((c) => [method(c, lid), c] as const);
    // The builder checks every operand and that the label ends: what it refuses here, it would refuse on build.
    defineLabel(lid, (s) => {
      for (const [m, c] of calls) (s as unknown as Record<string, (...a: unknown[]) => void>)[m]!(...c.args.map((a) => value(a, helpers)));
    });
    const body = calls.map(([m, c]) => `    s.${m}(${c.args.map(source).join(', ')});`).join('\n');
    return `  label(${quote(lid)}, (s) => {\n${body}\n  }),`;
  });
  const names = [...helpers].sort();
  return `${header}import { ${names.join(', ')} } from '@opensinnoh/script';\n\nexport default [\n${blocks.join('\n')}\n];\n`;
}
