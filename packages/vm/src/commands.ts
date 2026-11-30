import table from './data/commands.json' with { type: 'json' };
import hgssTable from './data/hgss-commands.json' with { type: 'json' };

/** One operand of a native script command (from the generated table, see tools/gen-commands.ts). */
export interface OperandSpec {
  name: string;
  type: 'u8' | 'u16' | 'u32' | 'rel';
  /** var = var id, vov = var-or-value (≥ 0x4000 → var), flag = flag id, msg = u8 message index. */
  kind?: 'var' | 'vov' | 'flag' | 'msg';
}

export interface CommandSpec {
  opcode: number;
  name: string;
  macro: string;
  operands: OperandSpec[];
  /** Operands after the fixed ones depend on the first operand's value (six commands; HeartGold's group connection). */
  variable?: 'field_move' | 'group_connection' | 'tv_broadcast' | 'mystery_gift' | 'hg_group_connection';
  unverified?: boolean;
  /** HeartGold: the op is a Platinum op (tools/hgss-aliases.ts) and decodes with its operands. */
  shared?: boolean;
  /** HeartGold-only ops that read a message of the script's own bank by a runtime number (see LOCAL_BANK_OPS). */
  localBank?: boolean;
}

export const COMMANDS = table.commands as CommandSpec[];
export const COMMAND_BY_NAME = new Map(COMMANDS.map((c) => [c.name, c]));
/** Movement action index → name (lower-case, no MOVEMENT_ACTION_ prefix). */
export const MOVEMENT_ACTIONS = table.movementActions as (string | null)[];
/** scr_seq member index → decomp file name (`scripts_twinleaf_town`). */
export const SCRIPT_FILES = table.scriptFiles;
/** Global script id ranges (≥ 2000): first base ≤ id from the top wins; entry = id − base. */
export const SCRIPT_RANGES = table.scriptRanges;
export const DUMMY_SCRIPT = table.dummyScript;
/** Move id → decomp constant name without `MOVE_` (`SURF`); a party move is the id `<ns>:MOVE_<name>`. */
export const MOVES = table.moves;

/**
 * Commands that read a message of the script's own bank by a runtime number (decomp `ctx->loader`): the
 * decoder appends that bank (pl_msg number = `textBanks` sourceIndex) as a trailing int operand.
 */
export const LOCAL_BANK_OPS = new Set(['message_var', 'message_no_skip', 'message_auto_scroll', 'message_unown', 'message_from_trainer_type', 'message_seen_banlist_species', 'init_local_text_menu', 'init_local_text_list_menu']);

export const CONDITIONS = ['lt', 'eq', 'gt', 'le', 'ge', 'ne'] as const;
export type Condition = (typeof CONDITIONS)[number];

/**
 * One base game's script commands (docs/research/heartgold-1.md, decision 5): one IR vocabulary, one decode table per
 * base. A HeartGold opcode that does what a Platinum op does decodes to that op's name and operands, so the handlers
 * are shared by name; the rest have HeartGold-only names.
 */
export interface CommandTable {
  base: 'platinum' | 'heartgold';
  /** Namespace of the decoder's positional ids (labels, movements, and text, flags and vars without names). */
  ns: string;
  commands: CommandSpec[];
  byName: Map<string, CommandSpec>;
  /** Movement action index → name (Platinum's name where the action is the same). */
  movementActions: (string | null)[];
  /** scr_seq member index → decomp file name. */
  scriptFiles: string[];
  /** Global script id ranges (≥ 2000): first base ≤ id from the top wins; entry = id − base. */
  scriptRanges: { base: number; member: number; textBank: number }[];
  /** What script id 0 runs. */
  dummyScript: { member: number; textBank: number };
  /** File part of label ids (`TwinleafTownPlayerHouse2F`, `scr_seq_T20`). */
  fileLabel(file: string): string;
  /** Positional label of entry `index` of a file. */
  entryLabel(file: string, index: number): string;
  memberKind(member: number): 'script' | 'init';
  /** The script ids the field starts by number (HeartGold's from std_script.h; Platinum's importer keeps its own). */
  scriptIds?: ScriptIds;
}

export interface ScriptIds {
  /** Trainer scripts: singleBattles + trainer − 1 (battler 0), doubleBattles + … (battler 1). */
  singleBattles: number;
  doubleBattles: number;
  /** The approaching trainer's script (std_trainer_approach). */
  trainerApproach: number;
  visibleItems: number;
  /** Hidden item n: script hiddenItems + n, flag hiddenItemFlags + n. */
  hiddenItems: number;
  hiddenItemFlags: number;
  newGame: number;
  followingMon: number;
  hatchEgg: number;
  repelWoreOff: number;
  /** Facing-tile field moves: the move's snake name (`rock_smash`) → script id. */
  fieldMoves: Record<string, number>;
  /** The facing tile's behaviour (name without TILE_BEHAVIOR_) → its script and the facing it needs. */
  tileBehaviors: Record<string, { script: number; facing: 'up' | 'any' }>;
}

/** `scripts_twinleaf_town_player_house_2f` → `TwinleafTownPlayerHouse2F`. */
export function fileLabelName(file: string): string {
  return file
    .replace(/^scripts_/, '')
    .split('_')
    .map((s) => (/^\d+[a-z]+$/.test(s) ? s.toUpperCase() : s.charAt(0).toUpperCase() + s.slice(1)))
    .join('');
}

/** Kind of a scr_seq member by its decomp name: level-script tables are `scripts_init_*` (except the new-game script). */
export function memberKind(member: number): 'script' | 'init' {
  const name = SCRIPT_FILES[member];
  if (name === undefined) throw new Error(`scr_seq member ${member} out of range`);
  return name.startsWith('scripts_init_') && name !== 'scripts_init_new_game' ? 'init' : 'script';
}

export const PLATINUM_COMMANDS: CommandTable = {
  base: 'platinum',
  ns: 'platinum',
  commands: COMMANDS,
  byName: COMMAND_BY_NAME,
  movementActions: MOVEMENT_ACTIONS,
  scriptFiles: SCRIPT_FILES,
  scriptRanges: SCRIPT_RANGES,
  dummyScript: DUMMY_SCRIPT,
  fileLabel: fileLabelName,
  entryLabel: (file, index) => `platinum:${fileLabelName(file)}/${index}`,
  memberKind,
};

/** `scr_seq_0842_T20` → `scr_seq_T20`, `scr_seq_0149` → `scr_seq_0149` (the decomp's label stem). */
export function hgssFileLabel(file: string): string {
  const m = /^scr_seq_(\d{4})(?:_(\w+))?$/.exec(file);
  if (!m) throw new Error(`not a scr_seq file name: ${file}`);
  return `scr_seq_${m[2] ?? m[1]}`;
}

const HGSS_COMMANDS_LIST = hgssTable.commands as CommandSpec[];
const HGSS_FILES = hgssTable.scriptFiles;

/**
 * HeartGold's table (data/hgss-commands.json, generated by tools/gen-hgss-commands.ts from pokeheartgold), its ids in
 * namespace `ns`: the hidden base's `heartgold`, the add-on's `hgss` (docs/research/johto-expansion.md decision 1).
 */
export function hgssCommands(ns: string): CommandTable {
  return {
    base: 'heartgold',
    ns,
    commands: HGSS_COMMANDS_LIST,
    byName: new Map(HGSS_COMMANDS_LIST.map((c) => [c.name, c])),
    movementActions: hgssTable.movementActions as (string | null)[],
    scriptFiles: HGSS_FILES,
    scriptRanges: hgssTable.scriptRanges,
    dummyScript: hgssTable.dummyScript,
    fileLabel: hgssFileLabel,
    // The decomp's entry labels: `scr_seq_T20_000`.
    entryLabel: (file, index) => `${ns}:${hgssFileLabel(file)}_${String(index).padStart(3, '0')}`,
    memberKind: (member) => {
      const name = HGSS_FILES[member];
      if (name === undefined) throw new Error(`scr_seq member ${member} out of range`);
      // Level-script tables are the `_hdr` members.
      return name.endsWith('_hdr') ? 'init' : 'script';
    },
    scriptIds: hgssTable.scriptIds as ScriptIds,
  };
}

/** The hidden `heartgold` base's table. */
export const HEARTGOLD_COMMANDS: CommandTable = hgssCommands('heartgold');

export const COMMAND_TABLES = { platinum: PLATINUM_COMMANDS, heartgold: HEARTGOLD_COMMANDS } as const;
