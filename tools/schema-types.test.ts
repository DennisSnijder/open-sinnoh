/**
 * The records' and the save's types (contracts, core) and the runtime schemas that check them (packages/game
 * record-schemas.ts, save-schema.ts) are written twice. A field in one and not in the other compiles, and then stops an
 * import or a save: this walks both and lists where they differ.
 */
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { GAME_STATE_SCHEMA, RECORD_SCHEMAS, SPRITE_SCHEMAS, type Schema } from '@opensinnoh/game';

const ROOT = join(import.meta.dirname, '..');

/** Differences that are meant, each with its reason. */
const LIST = 'its length is fixed; the type says a list';
const ALLOWED: Record<string, string> = {
  'GameState.contest': 'the running contest, never in a save',
  'GameState.party[].language': "the DS's language ids; the game copies the base pack's",
  'GameState.apricorns.box': LIST,
  'GameState.roamers.johto.slots': LIST,
  'GameState.roamers.johto.routes': LIST,
  'newGame.creditsRide.models': LIST,
  'newGame.creditsRide.rows': LIST,
  'newGame.townMap.blocks': LIST,
  'newGame.gyms.eterna.clock[][]': 'bits',
  'newGame.gyms.hearthome.rooms[].clueMask[]': 'bits',
  'newGame.contests.accessories[].width': 'the three sizes of the ROM',
  'newGame.contests.accessories[].height': 'the three sizes of the ROM',
  'lights.indoor': 'a mod may write false',
  'newGame.boat.scenes[].srt[].name': "the animation's own name, which nothing reads",
  'newGame.boat.scenes[].colors[].name': "the animation's own name, which nothing reads",
};

const { Undefined, Null, BooleanLike, StringLiteral, NumberLiteral, BooleanLiteral, TemplateLiteral, Unknown } = ts.TypeFlags;

/** The same values, in any order. */
const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && b.every((v) => a.includes(v));

class Walk {
  readonly found: string[] = [];
  nodes = 0;
  private readonly seen = new Map<Schema, Set<ts.Type>>();
  constructor(private readonly checker: ts.TypeChecker) {}

  /** The members of a type without undefined, and whether it had it. */
  private parts(t: ts.Type): { of: ts.Type[]; optional: boolean; nullable: boolean } {
    const all = t.isUnion() ? t.types : [t];
    return { of: all.filter((m) => !(m.flags & (Undefined | Null))), optional: all.some((m) => m.flags & Undefined), nullable: all.some((m) => m.flags & Null) };
  }

  private literal(t: ts.Type): string | number | boolean | null {
    if (t.flags & BooleanLiteral) return this.checker.typeToString(t) === 'true';
    return t.flags & (StringLiteral | NumberLiteral) ? ((t as ts.LiteralType).value as string | number) : null;
  }

  compare(s: Schema, type: ts.Type, path: string, optional = false): void {
    this.nodes++;
    const t = this.parts(type);
    const say = (what: string) => void this.found.push(`${path}: ${what} (type ${this.checker.typeToString(type)})`);
    if (s.t === 'opt') {
      if (!optional && !t.optional) say('optional in the schema only');
      return this.compareOf(s.of, t.of, type, path, t.nullable, say);
    }
    if (optional || t.optional) say('optional in the type only');
    this.compareOf(s, t.of, type, path, t.nullable, say);
  }

  /** `tag`: the field that says which case it is, compared already. */
  private object(s: Schema & { t: 'obj' }, type: ts.Type, path: string, tag?: string): void {
    const props = this.checker.getPropertiesOfType(type);
    for (const k of Object.keys(s.fields)) if (!props.some((p) => p.name === k)) this.found.push(`${path}.${k}: in the schema only`);
    for (const p of props) {
      const field = s.fields[p.name];
      if (!field) this.found.push(`${path}.${p.name}: in the type only`);
      else if (p.name !== tag) this.compare(field, this.checker.getTypeOfSymbol(p), `${path}.${p.name}`, !!(p.flags & ts.SymbolFlags.Optional));
    }
  }

  private compareOf(s: Schema, of: ts.Type[], type: ts.Type, path: string, nullable: boolean, say: (what: string) => void): void {
    if (s.t === 'nullable') {
      if (!nullable) say('null in the schema only');
      s = s.of;
    } else if (nullable && s.t !== 'json') say('null in the type only');
    for (const m of of) {
      const seen = this.seen.get(s) ?? new Set();
      if (of.length === 1 && seen.has(m)) return;
      if (of.length === 1) this.seen.set(s, seen.add(m));
    }
    const every = (flags: ts.TypeFlags) => of.length > 0 && of.every((m) => m.flags & flags);
    const literals = of.map((m) => this.literal(m));
    const only = of[0]!;
    switch (s.t) {
      case 'json':
        return every(Unknown) ? undefined : say('any JSON in the schema');
      case 'str': {
        // A pattern may stand for an id and for listed words.
        const { re } = s;
        if (re && of.every((m) => m.flags & TemplateLiteral || (m.flags & StringLiteral && re.test((m as ts.StringLiteralType).value)))) return;
        return of.length === 1 && only.flags & ts.TypeFlags.String ? undefined : say('any string in the schema');
      }
      case 'int': {
        const { min = 0, max = -1 } = s;
        if (max - min < of.length && same(literals, Array.from({ length: max - min + 1 }, (_, i) => min + i))) return;
        return of.length === 1 && only.flags & ts.TypeFlags.Number ? undefined : say('any number in the schema');
      }
      case 'num':
        return of.length === 1 && only.flags & ts.TypeFlags.Number ? undefined : say('any number in the schema');
      case 'bool':
        return of.length === 2 && every(BooleanLike) ? undefined : say('true or false in the schema');
      case 'id':
      case 'ref':
        return of.length === 1 && only.flags & TemplateLiteral ? undefined : say('an id in the schema');
      case 'lit':
        return same(literals, s.values) ? undefined : say(`${s.values.join(' | ')} in the schema`);
      case 'arr':
        if (of.length !== 1 || !this.checker.isArrayType(only)) return say('a list in the schema');
        return this.compare(s.of, this.checker.getTypeArguments(only as ts.TypeReference)[0]!, `${path}[]`);
      case 'tuple': {
        const args = of.length === 1 && this.checker.isTupleType(only) ? this.checker.getTypeArguments(only as ts.TypeReference) : [];
        if (args.length !== s.of.length) return say(`a list of ${s.of.length} in the schema`);
        return s.of.forEach((e, i) => this.compare(e, args[i]!, `${path}[${i}]`));
      }
      case 'dict': {
        const index = of.length === 1 ? this.checker.getIndexInfosOfType(only)[0] : undefined;
        // A partial record of listed names.
        if (s.key.t === 'lit' && of.length === 1 && !index) return this.compareOf({ t: 'obj', fields: Object.fromEntries(s.key.values.map((k) => [k, { t: 'opt', of: s.of }])) }, of, type, path, false, say);
        if (!index) return say('a dictionary in the schema');
        return this.compare(s.of, index.type, `${path}{}`);
      }
      case 'obj': {
        if (of.length !== 1 || !(only.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) || this.checker.isArrayType(only)) return say('one object in the schema');
        return this.object(s, only, path);
      }
      case 'tagged': {
        const cases = new Map(of.flatMap((m) => this.parts(this.checker.getTypeOfSymbol(this.checker.getPropertyOfType(m, s.tag)!)).of.map((tag) => [(tag as ts.StringLiteralType).value, m] as const)));
        for (const k of Object.keys(s.cases)) if (!cases.has(k)) say(`${s.tag} ${k} in the schema only`);
        for (const [k, m] of cases) {
          const c = s.cases[k];
          if (!c) say(`${s.tag} ${k} in the type only`);
          else this.object(c, m, `${path}<${k}>`, s.tag);
        }
        return;
      }
      case 'union': {
        // Each alternative of one side is the same as one of the other's (a union of literals is one alternative).
        const members = [...of.filter((_, i) => literals[i] === null).map((m) => [m]), ...(literals.some((l) => l !== null) ? [of.filter((_, i) => literals[i] !== null)] : [])];
        const fits = (a: Schema, m: ts.Type[]) => {
          const probe = new Walk(this.checker);
          probe.compareOf(a, m, type, path, false, (what) => void probe.found.push(what));
          return !probe.found.length;
        };
        const words = s.of.flatMap((a) => (a.t === 'lit' ? a.values : []));
        const flat: Schema[] = [...s.of.filter((a) => a.t !== 'lit'), ...(words.length ? [{ t: 'lit' as const, values: words }] : [])];
        const lost = members.filter((m) => !flat.some((a) => fits(a, m)));
        const extra = flat.filter((a) => !members.some((m) => fits(a, m)));
        if (lost.length) say(`the schema has no ${lost.map((m) => m.map((x) => this.checker.typeToString(x)).join(' | ')).join(', nor ')}`);
        if (extra.length) say(`${extra.length} of the schema's alternatives are not in the type`);
      }
    }
  }
}

it("the records' and the save's types say what their runtime schemas check", () => {
  const { config } = ts.readConfigFile(join(ROOT, 'tsconfig.json'), ts.sys.readFile) as { config: unknown };
  const { options } = ts.parseJsonConfigFileContent({ ...(config as object), include: [], files: [] }, ts.sys, ROOT);
  const file = join(ROOT, 'packages/contracts/src/index.ts');
  const program = ts.createProgram([file], { ...options, types: [] });
  const checker = program.getTypeChecker();
  const exported = new Map(checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(file)!)!).map((s) => [s.name, s]));
  const type = (name: string) => checker.getDeclaredTypeOfSymbol(exported.get(name)!);
  const walk = new Walk(checker);
  walk.compare(GAME_STATE_SCHEMA, type('GameState'), 'GameState');
  for (const p of checker.getPropertiesOfType(type('RegistryTypes'))) {
    if (p.name !== 'sprites') walk.compare(RECORD_SCHEMAS[p.name as keyof typeof RECORD_SCHEMAS], checker.getTypeOfSymbol(p), p.name);
  }
  walk.compare(SPRITE_SCHEMAS.billboard, type('BillboardSprite'), 'sprites<billboard>');
  walk.compare(SPRITE_SCHEMAS.model, type('ModelSprite'), 'sprites<model>');
  walk.compare(SPRITE_SCHEMAS.species, type('SpeciesSprite'), 'sprites<species>');
  expect(walk.nodes).toBeGreaterThan(3000);
  expect(walk.found.filter((d) => !(d.slice(0, d.indexOf(': ')) in ALLOWED))).toEqual([]);
  expect(Object.keys(ALLOWED).filter((k) => !walk.found.some((d) => d.startsWith(`${k}: `)))).toEqual([]);
}, 60_000);
