/**
 * Generates packages/vm/src/data/hgss-commands.json, HeartGold's script command table (docs/research/heartgold-1.md,
 * decision 5), from the pokeheartgold decomp: names and operand layouts only (no code). Its movement action names go in
 * hgss-movements.json: the game needs those, and the rest only the importer.
 * Run: pnpm tsx packages/vm/tools/gen-hgss-commands.ts [path-to-pokeheartgold]
 *
 * Sources:
 *  - src/data/fieldmap/script_cmd_table.h     opcode order → handler (ScrCmd_X)
 *  - asm/macros/script.inc                    operand sizes (the macro whose body starts with `.short <opcode>`)
 *  - src/**\/*.c                                how each operand is read (literal, var id, var-or-value, flag, message)
 *  - asm/macros/movement.inc                  movement action names
 *  - files/fielddata/script/scr_seq/*.s       scr_seq member names (the NARC is built from them in name order)
 *  - src/script_manager.c, include/constants/std_script.h   global script id ranges and their text banks
 *
 * Op names: an opcode in `HGSS_ALIASES` (hgss-aliases.ts) takes the Platinum op it does the same thing as, and decodes
 * with that op's operands (the layouts must agree). Every other op is the handler's name snake-cased, or `hg_cmd_NNN`
 * for a numbered handler (`ScrCmd_596`). The generator fails on a name that would mean two things: an HeartGold-only
 * name that is also a Platinum op, or one name for two opcodes.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import platinum from '../src/data/commands.json' with { type: 'json' };
import { HGSS_ALIASES, HGSS_MOVEMENT_ALIASES, HGSS_RENAMES } from './hgss-aliases.ts';

function findDecomp(): string {
  const given = process.argv[2] ?? process.env.POKEHEARTGOLD_DIR;
  if (given) return resolve(given);
  for (let d = import.meta.dirname; d !== dirname(d); d = dirname(d)) {
    const p = join(d, 'reference-projects', 'pokeheartgold');
    if (existsSync(p)) return p;
  }
  throw new Error('pokeheartgold decomp not found; pass its path or set POKEHEARTGOLD_DIR');
}
const root = findDecomp();
const read = (p: string) => readFileSync(join(root, p), 'utf8').replace(/\r/g, '');

/** CamelCase → snake_case (`NPCMsg` → `npc_msg`, `BufferPartyMonNick` → `buffer_party_mon_nick`). */
export function snake(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/__+/g, '_')
    .toLowerCase();
}

/** Handler → HeartGold op name: `ScrCmd_596` → `hg_cmd_596`, `ScrCmd_NPCMsg` → `npc_msg`. */
function hgName(handler: string): string {
  const base = handler.replace(/^ScrCmd_/, '');
  if (/^\d+$/.test(base)) return `hg_cmd_${base.padStart(3, '0')}`;
  return snake(base);
}

// ---- opcode table
const tableSrc = read('src/data/fieldmap/script_cmd_table.h');
const tableBody = /gScriptCmdTable\[\]\s*=\s*\{([^}]*)\}/.exec(tableSrc)?.[1];
if (!tableBody) throw new Error('gScriptCmdTable not found');
const handlers = [...tableBody.matchAll(/^\s*(\w+),\s*$/gm)].map((m) => m[1]!);
if (handlers.length !== 853) throw new Error(`gScriptCmdTable has ${handlers.length} entries, expected 853`);

// ---- macros: the first macro of each opcode gives the operand sizes (later macros of the opcode must agree)
interface Directive {
  size: 1 | 2 | 4;
  expr: string;
  cond: boolean;
}
const macros = new Map<number, { name: string; dirs: Directive[] }>();
{
  const src = read('asm/macros/script.inc').replace(/\/\/[^\n]*/g, '');
  for (const m of src.matchAll(/\.macro\s+(\w+)[^\n]*\n([\s\S]*?)\.endm/g)) {
    const lines = m[2]!.split('\n').map((l) => l.trim()).filter(Boolean);
    const op = /^\.short\s+(\d+)$/.exec(lines[0] ?? '');
    if (!op) continue;
    const rest = lines.slice(1);
    if (!rest.every((l) => /^\.(byte|short|word|long|if|else|endif)\b/.test(l))) throw new Error(`macro ${m[1]}: unexpected body ${rest.join('; ')}`);
    let depth = 0;
    const dirs: Directive[] = [];
    for (const l of rest) {
      if (l.startsWith('.if')) depth++;
      else if (l.startsWith('.endif')) depth--;
      else if (!l.startsWith('.else')) {
        const [kw, ...e] = l.split(/\s+/);
        dirs.push({ size: kw === '.byte' ? 1 : kw === '.short' ? 2 : 4, expr: e.join(' '), cond: depth > 0 });
      }
    }
    const opcode = Number(op[1]);
    const prev = macros.get(opcode);
    if (!prev) macros.set(opcode, { name: m[1]!, dirs });
    else if (prev.dirs.map((d) => d.size).join() !== dirs.map((d) => d.size).join()) throw new Error(`opcode ${opcode}: macros ${prev.name} and ${m[1]} disagree`);
  }
}

// ---- C handlers: the sequence of operand reads
type How = 'literal' | 'var' | 'vov' | 'flag' | 'msg';
type Read = { size: 1 | 2 | 4; how: How };
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(join(root, dir))) {
    const p = join(dir, f);
    if (statSync(join(root, p)).isDirectory()) walk(p, out);
    else if (p.endsWith('.c')) out.push(p);
  }
  return out;
}
/** Every function whose first parameter is the script context: the handlers and the helpers they read operands in. */
const bodies = new Map<string, { body: string; deferred: Set<string> }>();
for (const file of walk('src')) {
  const src = read(file);
  for (const m of src.matchAll(/\b(\w+)\s*\(\s*ScriptContext\s*\*\s*ctx\b[^)]*\)\s*\{/g)) {
    let i = m.index! + m[0].length;
    let depth = 1;
    const start = i;
    while (depth > 0 && i < src.length) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') depth--;
      i++;
    }
    bodies.set(m[1]!, { body: src.slice(start, i - 1), deferred: deferredVarSlots(src) });
  }
}

const FLAG_FN = /FieldSystem_Flag(Set|Clear|Check)|Save_VarsFlags_(Set|Clear|Check)Flag/;
/** `ctx->data[n]` slots that a native wait function of the file turns into a var pointer (`GetVarPointer(…, ctx->data[0])`). */
function deferredVarSlots(src: string): Set<string> {
  return new Set([...src.matchAll(/GetVarPointer\s*\([^;]*ctx->data\[(\d+)\]/g)].map((m) => m[1]!));
}
/** A handler's body with the helpers it passes `ctx` to inlined where they are called (`sub_02041770(ctx, …)`). */
function inlined(body: string, depth = 0): string {
  if (depth > 2) return body;
  return body.replace(/\b(\w+)\s*\(\s*ctx\s*[,)]/g, (call, fn: string) => {
    const helper = bodies.get(fn);
    return helper && !/^Script(Read|Get)/.test(fn) ? `{ ${inlined(helper.body, depth + 1)} } ${call}` : call;
  });
}
function cReads(handlerBody: string, deferred: Set<string>): Read[] {
  const body = inlined(handlerBody);
  const reads: Read[] = [];
  for (const r of body.matchAll(/(?:(\w+)\s*=\s*)?Script(ReadByte|ReadHalfword|ReadWord|GetVarPointer|GetVar)\s*\(\s*ctx\s*\)/g)) {
    const fn = r[2]!;
    const v = r[1];
    const prefix = body.slice(Math.max(0, r.index! - 60), r.index!);
    const passedTo = (re: RegExp) => (v ? new RegExp(`(${re.source})\\s*\\([^;]*\\b${v}\\b`).test(body) : false) || new RegExp(`(${re.source})\\s*\\([^;]*$`).test(prefix);
    if (fn === 'ReadByte') reads.push({ size: 1, how: v && new RegExp(`ctx->msgdata\\s*,\\s*${v}\\b`).test(body) ? 'msg' : 'literal' });
    else if (fn === 'ReadWord') reads.push({ size: 4, how: 'literal' });
    else if (fn === 'GetVar') reads.push({ size: 2, how: 'vov' });
    else if (fn === 'GetVarPointer') reads.push({ size: 2, how: 'var' });
    else if (passedTo(/FieldSystem_VarGet/)) reads.push({ size: 2, how: 'vov' });
    else if (passedTo(/GetVarPointer|GetVarAddr/)) reads.push({ size: 2, how: 'var' });
    else if (passedTo(FLAG_FN)) reads.push({ size: 2, how: 'flag' });
    else if (v && [...body.matchAll(new RegExp(`ctx->data\\[(\\d+)\\]\\s*=\\s*${v}\\s*;`, 'g'))].some((d) => deferred.has(d[1]!))) reads.push({ size: 2, how: 'var' });
    else reads.push({ size: 2, how: 'literal' });
  }
  return reads;
}

// ---- Platinum's ops, for the aliases
interface Operand {
  name: string;
  type: 'u8' | 'u16' | 'u32' | 'rel';
  kind?: 'var' | 'vov' | 'flag' | 'msg';
}
interface PlCommand {
  opcode: number;
  name: string;
  operands: Operand[];
  variable?: string;
}
const plByName = new Map((platinum.commands as PlCommand[]).map((c) => [c.name, c]));

/** Commands whose operands after the first depend on its value (decode.ts `variable`). */
const VARIABLE: Record<string, string> = {
  ScrCmd_StrengthFlagAction: 'field_move',
  ScrCmd_FlashAction: 'field_move',
  ScrCmd_DefogAction: 'field_move',
  ScrCmd_465: 'hg_group_connection',
  ScrCmd_MysteryGift: 'mystery_gift',
};

let unverified = 0;
const kindDiffs: string[] = [];
const unverifiedOps: string[] = [];
const used = new Map<string, string>();
/** Naming and layout errors, all reported at once. */
const errors: string[] = [];
const commands = handlers.map((handler, opcode) => {
  const mac = macros.get(opcode);
  if (!mac) throw new Error(`no macro for opcode ${opcode} (${handler})`);
  const c = bodies.get(handler);
  const reads = c === undefined ? [] : cReads(c.body, c.deferred);
  const fixed = mac.dirs.filter((d) => !d.cond);
  const sizesMatch = reads.length >= fixed.length && fixed.every((d, i) => reads[i]!.size === d.size);
  if (!sizesMatch && fixed.length) {
    unverified++;
    unverifiedOps.push(`${opcode} ${handler}`);
  }
  let operands: Operand[] = fixed.map((d, i) => {
    const name = /^\\(\w+)/.exec(d.expr)?.[1] ?? d.expr;
    if (/-\s*\.\s*-\s*4$/.test(d.expr)) return { name, type: 'rel' };
    const type = d.size === 1 ? 'u8' : d.size === 2 ? 'u16' : 'u32';
    const op: Operand = { name, type };
    const how = sizesMatch ? reads[i]!.how : 'literal';
    if (type === 'u16' && how !== 'literal' && how !== 'msg') op.kind = how;
    if (type === 'u8' && (how === 'msg' || /^(msg|message)(id|num|no)?$/i.test(name))) op.kind = 'msg';
    return op;
  });
  const alias = HGSS_ALIASES[handler];
  let name = HGSS_RENAMES[handler] ?? hgName(handler);
  if (alias) {
    const pl = plByName.get(alias);
    if (!pl) throw new Error(`${handler}: alias ${alias} is not a Platinum op`);
    if (pl.operands.map((o) => o.type).join() !== operands.map((o) => o.type).join() || (pl.variable ?? '') !== (VARIABLE[handler] ?? ''))
      errors.push(`${handler} → ${alias}: operand layouts differ (${operands.map((o) => o.type).join(' ')} / ${pl.operands.map((o) => o.type).join(' ')})`);
    const cls = (k?: string) => (k === 'var' || k === 'vov' ? 'ref' : (k ?? 'lit'));
    operands.forEach((o, i) => {
      if (cls(o.kind) !== cls(pl.operands[i]!.kind)) kindDiffs.push(`${opcode} ${handler} → ${alias}: operand ${i} ${o.kind ?? 'lit'} / ${pl.operands[i]!.kind ?? 'lit'}${sizesMatch ? '' : ' (unverified reads)'}`);
    });
    // The shared handler reads the Platinum op's operands.
    operands = pl.operands;
    name = alias;
  } else if (plByName.has(name)) errors.push(`${handler}: ${name} is a Platinum op; alias it (hgss-aliases.ts) or rename it`);
  // A handler the table lists twice (ScrCmd_Dummy) is one op.
  if (used.has(name) && used.get(name) !== handler) errors.push(`${name} names ${used.get(name)} and ${handler} (opcode ${opcode})`);
  used.set(name, handler);
  return {
    opcode,
    name,
    macro: mac.name,
    ...(alias ? { shared: true } : {}),
    operands,
    ...(VARIABLE[handler] ? { variable: VARIABLE[handler] } : {}),
    // Reads a message of the script's own bank by a runtime number: the decoder appends the bank (as LOCAL_BANK_OPS).
    ...(!alias && c?.body.includes('ctx->msgdata') && !operands.some((o) => o.kind === 'msg') ? { localBank: true } : {}),
    ...(sizesMatch || !fixed.length ? {} : { unverified: true }),
  };
});
for (const h of Object.keys(HGSS_ALIASES)) if (!handlers.includes(h)) errors.push(`alias of unknown handler ${h}`);
if (errors.length) throw new Error(errors.join('\n'));

// ---- movement actions: the movement macros' values, by Platinum's name where the action is the same
const movementActions: (string | null)[] = Array.from({ length: 256 }, () => null);
{
  const consts = new Map([...read('include/constants/movements.h').matchAll(/#define\s+(MOVEMENT_\w+)\s+(\d+)/g)].map((m) => [m[1]!, Number(m[2])]));
  const src = read('asm/macros/movement.inc');
  for (const m of src.matchAll(/\.macro\s+(\w+)[^\n]*\n([\s\S]*?)\.endm/g)) {
    const v = /\.short\s+(\w+)/.exec(m[2]!)?.[1];
    if (!v) throw new Error(`movement macro ${m[1]} has no action`);
    const action = /^\d+$/.test(v) ? Number(v) : consts.get(v);
    if (action === undefined) throw new Error(`movement macro ${m[1]}: unknown ${v}`);
    if (action === 0xfe) continue; // the list's end, not an action
    const name = HGSS_MOVEMENT_ALIASES[m[1]!] ?? snake(m[1]!).replace(/([a-z])(\d+)$/, '$1_$2');
    const pl = (platinum.movementActions as (string | null)[])[action];
    // A name Platinum gives another action would run that action.
    const plIndex = (platinum.movementActions as (string | null)[]).indexOf(name);
    if (plIndex >= 0 && plIndex !== action) throw new Error(`movement ${m[1]} (${action}) would be named ${name}, Platinum's action ${plIndex}`);
    if (pl && /^\d+$/.test(pl) && name === pl) throw new Error(`movement ${action}: numbered names are Platinum's`);
    if (movementActions[action] && movementActions[action] !== name) throw new Error(`movement ${action}: ${movementActions[action]} and ${name}`);
    movementActions[action] = name;
  }
}

// ---- script files and the global script id ranges
const scriptFiles = readdirSync(join(root, 'files/fielddata/script/scr_seq'))
  .filter((f) => /^scr_seq_\d{4}(_\w+)?\.s$/.test(f))
  .sort()
  .map((f) => f.replace(/\.s$/, ''));
scriptFiles.forEach((f, i) => {
  if (Number(f.slice(8, 12)) !== i) throw new Error(`scr_seq member ${i} is ${f}`);
});
const std = new Map([...read('include/constants/std_script.h').matchAll(/#define\s+(_std_\w+)\s+(\d+)/g)].map((m) => [m[1]!, Number(m[2])]));
const memberOf = (bin: string) => {
  const n = Number(/^scr_seq_(\d{4})_bin$/.exec(bin)?.[1]);
  if (!(n >= 0 && n < scriptFiles.length)) throw new Error(`bad script bank ${bin}`);
  return n;
};
const bankOf = (msg: string) => {
  const n = Number(/^msg_(\d{4})$/.exec(msg)?.[1]);
  if (!(n >= 0)) throw new Error(`bad message bank ${msg}`);
  return n;
};
const managerSrc = read('src/script_manager.c');
const scriptRanges = [...(/sScriptBankMapping\[\d+\]\s*=\s*\{([\s\S]*?)\n\};/.exec(managerSrc)?.[1] ?? '').matchAll(/\{\s*(\w+),\s*(\w+),\s*(\w+)\s*\}/g)].map((m) => {
  const base = /^\d+$/.test(m[1]!) ? Number(m[1]) : std.get(m[1]!);
  if (base === undefined) throw new Error(`unknown script id base ${m[1]}`);
  return { base, member: memberOf(m[2]!), textBank: bankOf(m[3]!) };
});
if (scriptRanges.length !== 30) throw new Error(`sScriptBankMapping: ${scriptRanges.length} ranges, expected 30`);
// LoadScriptsAndMessagesByMapId: script id 0 loads scr_seq_0140 with msg_0184.
const dummy = /LoadScriptsAndMessagesParameterized\(fieldSystem, ctx, (scr_seq_\d{4}_bin), (msg_\d{4})\);\s*return 0;/.exec(managerSrc);
if (!dummy) throw new Error('script id 0 mapping not found');

// ---- the script ids the field starts by number (std_script.h, script_manager.c, flags.h, trainers.h)
const stdIds = new Map([...read('include/constants/std_script.h').matchAll(/#define\s+(std_\w+)\s+(\d+)\s*$/gm)].map((m) => [m[1]!, Number(m[2])]));
const define = (file: string, name: string) => {
  const v = new RegExp(`#define\\s+${name}\\s+(\\d+)`).exec(read(file))?.[1];
  if (v === undefined) throw new Error(`${file}: no ${name}`);
  return Number(v);
};
const stdId = (name: string) => {
  const v = stdIds.get(name);
  if (v === undefined) throw new Error(`std_script.h: no ${name}`);
  return v;
};
const firstTrainer = define('include/constants/trainers.h', 'FIRST_TRAINER_INDEX');
const scriptIds = {
  /** Trainer scripts: 3000 + trainer − 1 (battler 0), 5000 + … (battler 1); `trainerApproach` is std_trainer_approach. */
  singleBattles: std.get('_std_npc_trainer')!,
  doubleBattles: std.get('_std_npc_trainer_2')!,
  trainerApproach: define('include/constants/trainers.h', 'LAST_TRAINER_INDEX') - firstTrainer + std.get('_std_npc_trainer')!,
  visibleItems: std.get('_std_item_ball')!,
  /** Hidden item n: script hiddenItems + n, flag hiddenItemFlags + n (HiddenItemScriptNoToFlagId). */
  hiddenItems: std.get('_std_hidden_item')!,
  hiddenItemFlags: define('include/constants/flags.h', 'HIDDEN_ITEMS_FLAG_BASE'),
  newGame: std.get('_std_init')!,
  followingMon: std.get('_std_following_mon')!,
  hatchEgg: stdId('std_hatch_egg'),
  repelWoreOff: stdId('std_repel_wore_off'),
  /** Facing-tile field moves (std_field_*): the move's snake name → script id. */
  fieldMoves: Object.fromEntries([...stdIds].filter(([n]) => n.startsWith('std_field_')).map(([n, v]) => [n.slice('std_field_'.length), v])),
  /**
   * The facing tile's behaviour → its script and the facing it needs (field_control.c GetInteractedMetatileScript;
   * behaviour names without TILE_BEHAVIOR_).
   */
  tileBehaviors: Object.fromEntries(
    (
      [
        ['PC', 'std_pokecenter_pc', 'up'],
        ['SMALL_BOOKSHELF_1', 'std_picture_books', 'any'],
        ['SMALL_BOOKSHELF_2', 'std_books_for_pkmn', 'any'],
        ['BOOKSHELF_1', 'std_chock_full', 'any'],
        ['BOOKSHELF_2', 'std_magazines', 'any'],
        ['EMPTY_TRASH_CAN', 'std_trash_empty', 'any'],
        ['MART_SHELF_1', 'std_vibrant_pkmn_goods', 'any'],
        ['MART_SHELF_2', 'std_convenient_items', 'any'],
        ['MART_SHELF_3', 'std_pkmn_merchandise', 'any'],
        ['TOWN_MAP', 'std_town_map', 'any'],
        ['TV', 'std_tv', 'up'],
      ] as const
    ).map(([behavior, std, facing]) => [behavior, { script: stdId(std), facing }]),
  ),
};
if (firstTrainer !== 1) throw new Error(`FIRST_TRAINER_INDEX is ${firstTrainer}`);

const out = {
  note: 'Generated by packages/vm/tools/gen-hgss-commands.ts from pret/pokeheartgold: names and operand layouts only.',
  commands,
  scriptFiles,
  scriptRanges,
  dummyScript: { member: memberOf(dummy[1]!), textBank: bankOf(dummy[2]!) },
  scriptIds,
};
const json = `{\n${Object.entries(out)
  .map(([k, v]) => `"${k}": ${Array.isArray(v) ? `[\n${v.map((x) => ' ' + JSON.stringify(x)).join(',\n')}\n]` : JSON.stringify(v)}`)
  .join(',\n')}\n}\n`;
writeFileSync(join(import.meta.dirname, '../src/data/hgss-commands.json'), json);
writeFileSync(join(import.meta.dirname, '../src/data/hgss-movements.json'), `[\n${movementActions.map((x) => ' ' + JSON.stringify(x)).join(',\n')}\n]\n`);
const shared = commands.filter((c) => c.shared).length;
console.log(`${commands.length} commands: ${shared} shared with Platinum, ${commands.length - shared} HeartGold-only (${unverified} with unverified C reads); ${movementActions.filter(Boolean).length} movement actions, ${scriptRanges.length} ranges`);
for (const d of kindDiffs) console.log(`kind differs (the shared op's operands are used): ${d}`);
if (unverifiedOps.length) console.log(`unverified C reads (operand kinds from the macro only): ${unverifiedOps.join(', ')}`);
