import { isId, type Arg, type Command, type Id, type RefKind, type ScriptIR } from '@opensinnoh/core';
import { OPS, type OperandKind, type Ops } from './ops.ts';
import { asTest, CONDITIONS, eq, ref, type Cond, type LabelRef, type Var } from './refs.ts';

/** A label's body, or a branch of one: emits commands through `s`. */
export type Body = (s: Script) => void;

/** The builder a label's body gets: one method per op (`s.lockAll()`), plus branches. */
export interface Script extends Ops {
  /**
   * Runs `then` when `cond` holds, else `otherwise`. `then` goes into a generated label (`<label>/1`),
   * `otherwise` stays inline; branches that do not end meet again after the `if`.
   */
  if(cond: Cond, then: Body, otherwise?: Body): void;
  /** Runs the body for the var's value (`compare_var_to_value` per case), else `otherwise`. */
  switch(v: Var, cases: Record<number, Body>, otherwise?: Body): void;
}

/** A defined label: its id and its commands, then the internal labels its branches generated. */
export interface Label extends LabelRef {
  readonly labels: readonly (readonly [Id, readonly Command[]])[];
}

const TERMINATORS = new Set(['end', 'go_to', 'return']);
const MAX = { u8: 0xff, u16: 0xffff, u32: 0xffffffff } as const;
const RECORD_KINDS: readonly RefKind[] = ['map', 'species', 'item', 'trainer'];

const show = (a: unknown) => (typeof a === 'object' && a !== null && 'kind' in a && 'id' in a ? `${String(a.kind)}(${String(a.id)})` : JSON.stringify(a));

function int(a: unknown, max: number, where: string): Arg {
  if (typeof a === 'number' && Number.isInteger(a) && a >= 0 && a <= max) return { kind: 'int', value: a };
  throw new Error(`${where}: expected an integer 0–${max}, got ${show(a)}`);
}

function refArg(a: unknown, kinds: readonly RefKind[], where: string): Arg {
  if (typeof a === 'object' && a !== null && 'kind' in a && 'id' in a && kinds.includes(a.kind as RefKind) && typeof a.id === 'string' && isId(a.id)) {
    return { kind: a.kind as RefKind, id: a.id };
  }
  throw new Error(`${where}: expected ${kinds.map((k) => `${k}(...)`).join(' or ')}, got ${show(a)}`);
}

function operand(a: unknown, kind: OperandKind, where: string): Arg {
  switch (kind) {
    case 'u8':
    case 'u16':
    case 'u32':
      return int(a, MAX[kind], where);
    case 'condition':
      if (typeof a === 'string' && (CONDITIONS as readonly string[]).includes(a)) return { kind: 'string', value: a };
      throw new Error(`${where}: expected a condition (${CONDITIONS.join(', ')}), got ${show(a)}`);
    case 'value':
    case '...value':
      return typeof a === 'number' ? int(a, MAX.u16, where) : refArg(a, ['var'], where);
    case 'value:map':
    case 'value:species':
    case 'value:item':
    case 'value:trainer':
    case 'value:sequence':
    case 'value:mart':
      return typeof a === 'number' ? int(a, MAX.u16, where) : refArg(a, ['var', kind.slice('value:'.length) as RefKind], where);
    case 'record':
      return refArg(a, RECORD_KINDS, where);
    default:
      return refArg(a, [kind], where);
  }
}

class Builder {
  readonly labels: [Id, Command[]][] = [];
  /** Where the next command goes: the open ends of the branches above (none after end, go_to or return). */
  #open: Command[][];
  #next = 1;

  constructor(readonly root: Id) {
    this.#open = [this.#block(root)];
  }

  static {
    for (const [method, [op, ...kinds]] of Object.entries(OPS)) {
      Object.defineProperty(Builder.prototype, method, {
        value(this: Builder, ...args: unknown[]) {
          this.#emit(op, kinds, args);
        },
      });
    }
  }

  #block(id: Id): Command[] {
    const cmds: Command[] = [];
    this.labels.push([id, cmds]);
    return cmds;
  }

  #label(): LabelRef {
    return ref('label', `${this.root}/${this.#next++}`);
  }

  #emit(op: string, kinds: readonly OperandKind[], args: readonly unknown[]): void {
    const where = `${this.root}: ${op}`;
    const variadic = kinds.at(-1) === '...value';
    const fixed = variadic ? kinds.length - 1 : kinds.length;
    if (variadic ? args.length < fixed : args.length !== fixed) throw new Error(`${where} takes ${fixed}${variadic ? ' or more' : ''} operands, got ${args.length}`);
    const out = args.map((a, i) => operand(a, kinds[Math.min(i, kinds.length - 1)]!, `${where} operand ${i + 1}`));
    if (!this.#open.length) throw new Error(`${where} is unreachable: the commands before it already ended (end, go_to or return)`);
    // Branches that did not end meet here, in a new label.
    if (this.#open.length > 1) {
      const join = this.#label();
      for (const cmds of this.#open) cmds.push({ op: 'go_to', args: [{ kind: 'label', id: join.id }] });
      this.#open = [this.#block(join.id)];
    }
    this.#open[0]!.push({ op, args: out });
    if (TERMINATORS.has(op)) this.#open = [];
  }

  if(cond: Cond, then: Body, otherwise?: Body): void {
    this.#branch([[cond, then]], otherwise);
  }

  switch(v: Var, cases: Record<number, Body>, otherwise?: Body): void {
    this.#branch(
      Object.entries(cases).map(([k, body]) => [eq(v, Number(k)), body]),
      otherwise,
    );
  }

  /** Each arm: its check and a `go_to_if` into its own label; `otherwise` inline; the ends left open meet at the next command. */
  #branch(arms: [Cond, Body][], otherwise: Body | undefined): void {
    const s = this as unknown as Script;
    const blocks = arms.map(([cond]) => {
      const t = asTest(cond);
      const target = this.#label();
      const block = this.#block(target.id);
      t.check(s);
      s.goToIf(t.cond, target);
      return block;
    });
    otherwise?.(s);
    const open = this.#open;
    arms.forEach(([, body], i) => {
      this.#open = [blocks[i]!];
      body(s);
      open.push(...this.#open);
    });
    this.#open = open;
  }

  finish(): void {
    if (this.#open.length) throw new Error(`${this.root} runs past its last command: end it with s.end(), s.goTo(...) or s.return()`);
  }
}

/**
 * `label(id, (s) => …)` defines a label; `label(id)` refers to one defined elsewhere (another file or pack),
 * for `s.goTo` / `s.call`. A defined label is also a reference.
 */
export function label(id: Id): LabelRef;
export function label(id: Id, body: Body): Label;
export function label(id: Id, body?: Body): LabelRef | Label {
  const r = ref('label', id);
  if (!body) return r;
  const b = new Builder(id);
  body(b as unknown as Script);
  b.finish();
  return { ...r, labels: b.labels };
}

/** The labels of one or more `label(id, body)` definitions, in order, as script IR (printed with core's `printIR`). */
export function compile(defs: readonly Label[]): ScriptIR {
  const labels: Record<Id, Command[]> = {};
  for (const d of defs) {
    if (d?.kind !== 'label' || !Array.isArray(d.labels)) throw new Error(`expected label(id, body) definitions, got ${show(d)}`);
    for (const [id, cmds] of d.labels) {
      if (labels[id]) throw new Error(`label ${id} is defined twice`);
      labels[id] = [...cmds];
    }
  }
  return { labels };
}
