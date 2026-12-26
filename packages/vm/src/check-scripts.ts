/**
 * What is wrong with a mod's `scripts.ir` that would only show when a script runs. `opensinnoh check` and `pack` say it,
 * and the app refuses to install a mod with an error of these. The TypeScript builder makes none; IR by hand can.
 */
import type { Arg, Command, Id } from '@opensinnoh/core';
import { COMMAND_BY_NAME, CONDITIONS } from './commands.ts';
import { classifyOps, implementedOps } from './coverage.ts';
import { ENGINE_COMMANDS } from './engine-ops.ts';
import { FRONTIER_COMMAND_BY_NAME } from './frontier/commands.ts';
import { operandsOf } from './operands.ts';
import { RECORD_REF_KIND } from './ref-operands.ts';

export interface ScriptProblem {
  severity: 'error' | 'warning';
  /** `label <id>`, with `#<n> <op>` for one command of it. */
  location: string;
  message: string;
}

const RECORD_KINDS: readonly string[] = Object.values(RECORD_REF_KIND);
/** The ops a label may end with: after any other it runs past its last command. */
const ENDS = new Set(['end', 'go_to', 'return']);

/** What an operand of this kind should be (`operandsOf`), when `a` is not that. */
function mismatch(a: Arg, kind: string): string | null {
  if (/^u\d/.test(kind)) return a.kind === 'int' ? null : 'a number';
  if (kind === 'condition') return a.kind === 'string' && (CONDITIONS as readonly string[]).includes(a.value) ? null : `a condition (${CONDITIONS.map((c) => `"${c}"`).join(', ')})`;
  if (kind === 'record') return RECORD_KINDS.includes(a.kind) ? null : RECORD_KINDS.map((k) => `${k}(...)`).join(' or ');
  if (!kind.startsWith('value')) return a.kind === kind ? null : `${kind}(...)`;
  const ref = kind.slice('value:'.length);
  return a.kind === 'int' || a.kind === 'var' || a.kind === ref ? null : `a number or var(...)${ref ? ` or ${ref}(...)` : ''}`;
}

const show = (a: Arg) => ('id' in a ? `${a.kind}(${a.id})` : JSON.stringify(a.value));

/**
 * Errors: a command there is none of, operands it does not take, a label that does not end. Warnings: a command the game
 * skips. Whether the ids resolve is the reference check's (packages/game packs.ts). Commands outside Platinum's table
 * that the game runs (HeartGold's) are taken as they are.
 */
export function scriptProblems(labels: Readonly<Record<Id, readonly Command[]>>): ScriptProblem[] {
  const out: ScriptProblem[] = [];
  const runs = new Set(implementedOps());
  const skipped = new Set(classifyOps().filter((c) => c.status !== 'implemented').map((c) => c.op));
  const engine = new Map<string, (typeof ENGINE_COMMANDS)[number]>(ENGINE_COMMANDS.map((c) => [c.name, c]));
  for (const [label, commands] of Object.entries(labels)) {
    commands.forEach(({ op, args }, i) => {
      const say = (severity: ScriptProblem['severity'], message: string) => out.push({ severity, location: `label ${label} #${i} ${op}`, message });
      const spec = COMMAND_BY_NAME.get(op);
      const operands = spec ? operandsOf(spec) : engine.get(op)?.operands;
      if (!operands) {
        if (!runs.has(op) && !FRONTIER_COMMAND_BY_NAME.has(op)) say('error', `there is no script command ${op}`);
        return;
      }
      if (skipped.has(op)) say('warning', 'the game does not do this command: it goes on with the next one');
      if (spec?.variable ? args.length < operands.length : args.length !== operands.length) {
        say('error', `takes ${operands.length}${spec?.variable ? ' or more' : ''} operands (${operands.map((o) => o.name).join(', ')}), not ${args.length}`);
        return;
      }
      operands.forEach((o, n) => {
        const want = mismatch(args[n]!, o.kind);
        if (want) say('error', `operand ${n + 1} (${o.name}) must be ${want}, not ${show(args[n]!)}`);
      });
    });
    const last = commands.at(-1);
    if (!last || (!ENDS.has(last.op) && !last.op.startsWith('fr_'))) out.push({ severity: 'error', location: `label ${label}`, message: 'runs past its last command: end it with end, go_to or return' });
  }
  return out;
}
