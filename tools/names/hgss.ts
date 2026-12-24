/**
 * The pokeheartgold mode of the names generator: writes packages/importer/data/hgss-names.json, the names-only
 * tables the HeartGold importer (packages/importer/src/hgss/base.ts) uses for readable ids.
 *
 * Reads pret/pokeheartgold (no licence: names and structure only), and pret/pokeplatinum for one table: the engine's
 * menus ask for Platinum's message names, so `uiTexts` pairs each of those names (the fixture's UI_TEXTS keys, the
 * names the UI asks a base pack for, and every name the menus check: packages/menus `menuTextNames`) with the HeartGold message whose English text is the same in both decomps
 * (compared without line breaks, spaces, case and colour codes). Only the two ids are written, never the text.
 *
 *   pnpm names:hgss [path/to/pokeheartgold] [path/to/pokeplatinum]
 *
 * The decomps are found from the arguments, $POKEHEARTGOLD_DIR / $POKEPLATINUM_DIR, or the nearest
 * `reference-projects/<name>` above this file.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { HgssNamesFile } from '../../packages/importer/src/hgss/names.ts';
import type { Runs } from '../../packages/importer/src/names.ts';
import { battleStringNames, PARTY_STRINGS } from '../../packages/battle/src/messages.ts';
import { menuTextNames } from '../../packages/menus/src/index.ts';
import { UI_TEXTS } from '../fixtures/ui-texts.ts';

const outFile = resolve(import.meta.dirname, '../../packages/importer/data/hgss-names.json');

function findDecomp(name: string, arg: string | undefined, env: string): string {
  const given = arg ?? process.env[env];
  if (given) return resolve(given);
  for (let d = import.meta.dirname; d !== dirname(d); d = dirname(d)) {
    const p = join(d, 'reference-projects', name);
    if (existsSync(p)) return p;
  }
  throw new Error(`${name} decomp not found; pass its path or set ${env}`);
}

const hg = findDecomp('pokeheartgold', process.argv[2], 'POKEHEARTGOLD_DIR');
const pl = findDecomp('pokeplatinum', process.argv[3], 'POKEPLATINUM_DIR');
const read = (root: string, p: string) => readFileSync(join(root, p), 'utf8').replace(/\r/g, '');

/** `#define NAME expr` lines of a header, evaluated in order (numbers, earlier names, + - * << | and parentheses). */
function defines(path: string, known = new Map<string, number>()): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of read(hg, path).matchAll(/^#define[ \t]+([A-Z_][A-Z0-9_]*)[ \t]+(.+?)[ \t]*(?:\/\/.*)?$/gm)) {
    const [, name, expr] = m as unknown as [string, string, string];
    const resolved = expr.replace(/0x[0-9a-fA-F]+|[A-Za-z_][A-Za-z0-9_]*/g, (id) => {
      if (id.startsWith('0x')) return id;
      const v = out.get(id) ?? known.get(id);
      return v === undefined ? `@${id}` : String(v);
    });
    if (resolved.includes('@') || !/^[0-9a-fA-Fx+\-*<>|() ]+$/.test(resolved)) continue;
    out.set(name, Number(new Function(`return (${resolved});`)()));
  }
  return out;
}

function toRuns(entries: [number, string][]): Runs {
  const sorted = [...new Map(entries).entries()].sort((a, b) => a[0] - b[0]);
  const runs: Runs = [];
  for (const [v, name] of sorted) {
    const last = runs[runs.length - 1];
    if (last && last[0] + last[1].length === v) last[1].push(name);
    else runs.push([v, [name]]);
  }
  return runs;
}

/** Dense list by value of the names with `prefix` (the first name of a value wins: later ones are aliases). */
function dense(map: Map<string, number>, prefix: string, skip: RegExp = /^$/): (string | null)[] {
  const out: (string | null)[] = [];
  for (const [name, v] of map) {
    if (!name.startsWith(prefix) || skip.test(name)) continue;
    while (out.length <= v) out.push(null);
    out[v] ??= name;
  }
  return out;
}

const firstPerValue = (map: Map<string, number>, prefix: string, skip: RegExp = /^$/): [number, string][] => {
  const seen = new Set<number>();
  return [...map].filter(([n, v]) => n.startsWith(prefix) && !skip.test(n) && !seen.has(v) && seen.add(v)).map(([n, v]) => [v, n]);
};

const maps = defines('include/constants/maps.h');
const zones = dense(maps, 'MAP_', /^MAP_ID_MAX$/);
if (zones.length !== 540 || zones.some((z) => z === null)) throw new Error(`maps.h: ${zones.length} zones, expected 540 named (unnamed: ${zones.flatMap((z, i) => (z ? [] : [i])).join(", ")})`);

const sprites = toRuns(firstPerValue(defines('include/constants/sprites.h'), 'SPRITE_'));
const varsMap = defines('include/constants/vars.h');
const flagsMap = defines('include/constants/flags.h', defines('include/constants/trainers.h'));
const flags = toRuns(firstPerValue(flagsMap, 'FLAG_', /^FLAG_ACTION_|^FLAG_NOTHING$/).filter(([v]) => v > 0 && v < 0x4000));
const vars = toRuns(firstPerValue(varsMap, 'VAR_', /^VAR_BASE$/).filter(([v]) => v >= 0x4000));
// Species 0–495 (SPECIES_EGG and SPECIES_BAD_EGG included, as Platinum's list has them); the forms with their own
// personal member follow (496+) and become `dataForms`, paired with Platinum's form names (the same members in order).
const speciesDefines = defines('include/constants/species.h');
const allSpecies = dense(speciesDefines, 'SPECIES_', /^SPECIES_MANAPHY_EGG$|_COUNT$|^SPECIES_MAX$/);
const SPECIES_BAD_EGG = speciesDefines.get('SPECIES_BAD_EGG')!;
const species = allSpecies.slice(0, SPECIES_BAD_EGG + 1);
if (species.length !== 496 || species.some((s) => s === null)) throw new Error(`species.h: ${species.length} species, expected 496 named`);
const plNames = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../packages/importer/data/names.json'), 'utf8')) as import('../../packages/importer/src/names.ts').NamesFile;
const formConstants = allSpecies.slice(SPECIES_BAD_EGG + 1);
if (formConstants.length !== plNames.dataForms.length) throw new Error(`species.h: ${formConstants.length} form members, Platinum has ${plNames.dataForms.length}`);
const dataForms = formConstants.map((c, k) => {
  const pl = plNames.dataForms[k]!;
  if (!c?.startsWith(`${pl.species}_`)) throw new Error(`form member ${k}: ${c} is not a form of ${pl.species}`);
  return pl;
});
const items = dense(defines('include/constants/items.h'), 'ITEM_', /^ITEM_(MAX|COUNT)$|_FIRST$|_LAST$|_COUNT$|_START$|_END$/);
if (items.length !== 537 || items.some((s) => s === null)) throw new Error(`items.h: ${items.length} items, expected 537 named`);
const moves = dense(defines('include/constants/moves.h'), 'MOVE_', /^MOVE_ATTRIBUTE_/);
if (moves.length !== 468 || moves.some((s) => s === null)) throw new Error(`moves.h: ${moves.length} moves, expected 468 named`);
const abilities = dense(defines('include/constants/abilities.h'), 'ABILITY_');
if (abilities.length !== 124 || abilities.some((s) => s === null)) throw new Error(`abilities.h: ${abilities.length} abilities, expected 124 named`);
const trainers = dense(defines('include/constants/trainers.h'), 'TRAINER_', /^TRAINER_(MALE|FEMALE|DOUBLE)$/);
if (trainers.length !== 738 || trainers.some((s) => s === null)) throw new Error(`trainers.h: ${trainers.length} trainers, expected 738 named`);
// Battle trainer classes (the phone contacts' classes, 200 and up, never battle).
const trainerClasses = dense(defines('include/constants/trainer_class.h'), 'TRAINERCLASS_').slice(0, 200);
while (trainerClasses.length && trainerClasses[trainerClasses.length - 1] === null) trainerClasses.pop();
if (trainerClasses.length !== 129 || trainerClasses.some((s) => s === null)) throw new Error(`trainer_class.h: ${trainerClasses.length} classes, expected 129 named`);
// g_enc_data members in order, named by the map each was written for (gs_enc_data.json `map`).
const encounters = (JSON.parse(read(hg, 'files/fielddata/encountdata/gs_enc_data.json')) as { encounters: { map: string }[] }).encounters.map((e) => `encounters_${e.map.toLowerCase()}`);
if (encounters.length !== 142 || new Set(encounters).size !== 142) throw new Error(`gs_enc_data.json: ${encounters.length} tables, expected 142 distinct`);

/**
 * The battle vocabularies (natures, types, egg groups, growth rates, evolution methods, move classes, ranges and flags,
 * battle effects, hold effects, pockets): HeartGold's engine keeps Platinum's values under other names
 * (EVO_FRIENDSHIP is EVO_LEVEL_HAPPINESS, MOVE_EFFECT_HIT is BATTLE_EFFECT_HIT), and the shared engine reads Platinum's
 * names. So the records take Platinum's name for each value; each list's length is checked against HeartGold's own.
 */
const countOf = (path: string, prefix: string, skip: RegExp = /^$/) => dense(defines(path), prefix, skip).length;
const enumCount = (path: string, name: string) => {
  const body = new RegExp(`enum ${name} \\{([^}]*)\\}`).exec(read(hg, path))?.[1];
  if (!body) throw new Error(`enum ${name} not found in ${path}`);
  return body.split(',').filter((e) => e.replace(/\/\/.*$/gm, '').trim()).length;
};
const vocabulary = (key: keyof Pick<import('../../packages/importer/src/names.ts').NamesFile, 'natures' | 'types' | 'eggGroups' | 'expRates' | 'evolutionMethods' | 'moveClasses' | 'moveRanges' | 'moveFlags' | 'battleEffects' | 'holdEffects' | 'pockets'>, hgCount: number) => {
  const list = plNames[key] as (string | null)[];
  if (list.length !== hgCount) throw new Error(`${key}: Platinum has ${list.length}, HeartGold ${hgCount}`);
  return list;
};
const rangeBits = [...defines('include/constants/moves.h')].filter(([n]) => n.startsWith('RANGE_')).map(([, v]) => v);
const battleVocabulary = {
  natures: vocabulary('natures', countOf('include/constants/pokemon.h', 'NATURE_', /^NATURE_NUM$/)),
  types: vocabulary('types', countOf('include/constants/pokemon.h', 'TYPE_', /^TYPE_(NONE|MUL_\w+|FORESIGHT|ENDTABLE)$/)),
  eggGroups: vocabulary('eggGroups', countOf('include/constants/pokemon.h', 'EGG_GROUP_', /^EGG_GROUPS_PER_MON$/)),
  expRates: vocabulary('expRates', countOf('include/constants/pokemon.h', 'GROWTH_')),
  evolutionMethods: vocabulary('evolutionMethods', enumCount('include/constants/pokemon.h', 'EvoMethod')),
  moveClasses: vocabulary('moveClasses', countOf('include/constants/moves.h', 'CATEGORY_')),
  // Range i ≥ 1 is bit i − 1: HeartGold's highest bit must have a Platinum name.
  moveRanges: (() => {
    const top = Math.log2(Math.max(...rangeBits)) + 1;
    if (!plNames.moveRanges[top]) throw new Error(`moveRanges: HeartGold's bit ${top - 1} has no Platinum name`);
    return plNames.moveRanges;
  })(),
  // The decomp names no move flags; the flags byte is the same u8 (the importer fails on a bit Platinum does not name).
  moveFlags: plNames.moveFlags,
  battleEffects: vocabulary('battleEffects', countOf('include/constants/move_effects.h', 'MOVE_EFFECT_')),
  holdEffects: vocabulary('holdEffects', countOf('include/constants/items.h', 'HOLD_EFFECT_')),
  pockets: vocabulary('pockets', countOf('include/constants/items.h', 'POCKET_', /^POCKET_BAG_VIEW_END$/)) as string[],
};
// Trainer message types: HeartGold's 0–19 are Platinum's 0–19 (TRMSG_INTRO is TRMSG_PRE_BATTLE); its TRMSG_WIN is 20.
const hgTrmsg = defines('include/constants/trainers.h');
const plTrmsg = new Map(plNames.trainerMessageTypes.flatMap(([start, ns]) => ns.map((n, i) => [start + i, n] as const)));
const trainerMessageTypes = toRuns([...hgTrmsg].filter(([n]) => n.startsWith('TRMSG_')).map(([n, v]): [number, string] => {
  const name = n === 'TRMSG_WIN' ? 'TRMSG_WIN' : plTrmsg.get(v);
  if (!name) throw new Error(`${n} (${v}) has no Platinum message type`);
  return [v, name];
}));
const weathers = toRuns(firstPerValue(defines('include/constants/weather.h'), 'WEATHER_'));
const movementActions = toRuns(firstPerValue(defines('include/constants/movements.h'), 'MOVEMENT_'));

/** `enum TILE_BEHAVIOR` (C enum: implicit values count up from the last explicit one). */
const tileBehaviors: (string | null)[] = [];
{
  const body = /enum TILE_BEHAVIOR \{([^}]*)\}/.exec(read(hg, 'include/constants/metatile_behavior.h'))?.[1];
  if (!body) throw new Error('enum TILE_BEHAVIOR not found');
  let next = 0;
  for (const raw of body.split(',')) {
    const entry = raw.replace(/\/\/.*$/gm, '').trim();
    if (!entry) continue;
    const m = /^(TILE_BEHAVIOR_\w+)(?:\s*=\s*(0x[0-9a-fA-F]+|\d+))?$/.exec(entry);
    if (!m) throw new Error(`TILE_BEHAVIOR: cannot parse "${entry}"`);
    const v = m[2] !== undefined ? Number(m[2]) : next;
    while (tileBehaviors.length < v) tileBehaviors.push(null);
    tileBehaviors[v] = m[1]!;
    next = v + 1;
  }
}

// --- text banks: per msg member its file stem, and the message ids that are not `<stem>_<nnnnn>` ---
const msgDir = join(hg, 'files/msgdata/msg');
const flat = (t: unknown) => (Array.isArray(t) ? t.join('') : String(t ?? ''));
const bankFiles = new Map(readdirSync(msgDir).flatMap((f) => (/^msg_(\d{4})(_\w+)?\.json$/.test(f) ? [[Number(f.slice(4, 8)), f] as const] : [])));
const count = Math.max(...bankFiles.keys()) + 1;
const hgTexts: { id: string; text: string }[] = [];
const textBanks: HgssNamesFile['textBanks'] = Array.from({ length: count }, (_, b) => {
  const file = bankFiles.get(b);
  if (!file) return { stem: `msg_${String(b).padStart(4, '0')}` };
  const stem = file.replace(/\.json$/, '');
  const messages = (JSON.parse(readFileSync(join(msgDir, file), 'utf8')) as { messages: { id: string; en_US?: unknown }[] }).messages;
  const named: [number, string][] = [];
  messages.forEach((m, i) => {
    if (m.id !== `${stem}_${String(i).padStart(5, '0')}`) named.push([i, m.id]);
    hgTexts.push({ id: m.id, text: flat(m.en_US) });
  });
  return named.length ? { stem, named } : { stem };
});

// --- script files: scr_seq member names in order ---
const scripts = readdirSync(join(hg, 'files/fielddata/script/scr_seq'))
  .filter((f) => /^scr_seq_\d{4}(_\w+)?\.s$/.test(f))
  .sort()
  .map((f) => f.replace(/\.s$/, ''));
if (scripts.length !== 965) throw new Error(`scr_seq: ${scripts.length} files, expected 965`);

// --- the engine's Platinum-named UI messages → the HeartGold message with the same English text ---
const key = (t: string) => t.replace(/\{COLOR [^}]*\}/g, '').replace(/\s+/g, '').toLowerCase();
const hgByKey = new Map<string, string>();
for (const { id, text } of hgTexts) if (text && !hgByKey.has(key(text))) hgByKey.set(key(text), id);
const plText = new Map<string, string>();
for (const f of readdirSync(join(pl, 'res/text'))) {
  if (!f.endsWith('.json')) continue;
  for (const m of (JSON.parse(readFileSync(join(pl, 'res/text', f), 'utf8')) as { messages: { id?: string; en_US?: unknown }[] }).messages) if (m.id) plText.set(m.id, flat(m.en_US));
}
const uiTexts: Record<string, string | null> = {};
// The battle's strings too (packages/battle messages.ts): the controller checks for every one when a battle starts.
const battleNames = [...battleStringNames().map((n) => `BattleStrings_Text_${n}`), ...PARTY_STRINGS.map((n) => `BattleParty_Text_${n}`)];
const uiNames = [...new Set([...Object.keys(UI_TEXTS), ...menuTextNames(), ...battleNames])].sort();
/**
 * The battle's messages HeartGold words otherwise (Bill's PC for Bebe's, "target" for "opponent", a white mist for a
 * white fog, a YES/NO box): paired by hand with HeartGold's message for the same moment, checked to exist below.
 */
const REWORDED: Record<string, string> = {
  BattleStrings_Text_BoxInBebesPCIsFullPokemonWasTransferredToOtherBoxInstead: 'msg_0197_01177',
  BattleStrings_Text_PokemonWasTransferredToBoxInBebesPC: 'msg_0197_01175',
  BattleStrings_Text_CoinsScatteredEverywhere: 'msg_0197_00818',
  BattleStrings_Text_PokemonSwappedAbilitiesWithItsTarget_Foe: 'msg_0197_00561',
  BattleStrings_Text_ShouldAMoveBeDeleted: 'msg_0197_01195',
  BattleStrings_Text_StopTryingToTeachMove: 'msg_0197_01197',
  BattleStrings_Text_What: 'msg_0197_00916',
  BattleStrings_Text_YourTeamBecameShroudedInAWhiteFog: 'msg_0197_01204',
};
/**
 * The menus' messages HeartGold words otherwise (H4): its message for the same moment of the same screen (the shop,
 * the Box, the summary, the bag, the egg hatching), read in its code's banks. A list of numbers is where each of
 * HeartGold's `{var N}` slots takes the menu's (Platinum's) argument, when the two put them in another order or
 * leave one out (`uiTextSlots`).
 */
const REWORDED_MENU: Record<string, string | [string, number[]]> = {
  // The shop (msg_0435, the mart's own bank; the greeting is the mart intro's, msg_0040). HeartGold's price question
  // names the count and the total, not the item: Platinum's slots 1 and 2.
  pl_msg_00000543_00000: 'msg_0040_00038',
  pl_msg_00000543_00002: 'msg_0435_00006',
  pl_msg_00000543_00005: ['msg_0435_00014', [1, 2]],
  pl_msg_00000543_00006: 'msg_0435_00015',
  pl_msg_00000543_00007: 'msg_0435_00016',
  pl_msg_00000543_00027: ['msg_0435_00014', [1, 2]],
  Bag_Text_SellHowMany: 'msg_0010_00077',
  // The bag's and the party's lines whose line ends or endings differ.
  Bag_Text_MoveItemWhere: 'msg_0010_00046',
  Bag_Text_PointCardMessage: 'msg_0010_00100',
  PartyMenu_Text_MonBecameMoreFriendly: 'msg_0300_00104',
  PartyMenu_Text_MonHasMaxFriendship: 'msg_0300_00105',
  PartyMenu_Text_MonEVsCannotGoLower: 'msg_0300_00106',
  // The Box (msg_0025) and the summary (msg_0302).
  BoxText_ConfirmExit: 'msg_0025_00011',
  BoxText_MonCantHoldItem: 'msg_0025_00055',
  BoxText_PickDepositBox: 'msg_0025_00019',
  BoxText_MarkMon: 'msg_0025_00035',
  BoxText_NoItem: 'msg_0006_00020',
  PokemonSummary_Text_PageTitleInfo: 'msg_0302_00007',
  PokemonSummary_Text_PageTitleSkills: 'msg_0302_00109',
  PokemonSummary_Text_LabelDexNum: 'msg_0302_00008',
  pl_msg_00000455_00049: 'msg_0302_00049',
  pl_msg_00000455_00050: 'msg_0302_00050',
  pl_msg_00000455_00052: 'msg_0302_00052',
  pl_msg_00000455_00053: 'msg_0302_00053',
  pl_msg_00000455_00101: 'msg_0302_00101',
  pl_msg_00000455_00102: 'msg_0302_00102',
  // Oak's words in place of Rowan's; the hatched Egg's nickname; the party's level-up stat gains.
  CommonStrings_Text_CantDoThatRightNow: 'msg_0040_00037',
  EggHatch_Text_WantToNickname: 'msg_0040_00064',
  PartyMenu_Text_LevelUpStatIncrease: 'msg_0197_00948',
  MoveReminder_Text_PpValue: 'msg_0010_00022',
  // The Pokédex (msg_0802): its search, results, switch and form buttons; the player's height on the size screen
  // (Ethan's, then Lyra's); MOVE_NONE's name (the move names' message 0).
  pl_msg_pokedex_search: 'msg_0802_00012',
  pl_msg_pokedex_results: 'msg_0802_00014',
  pl_msg_pokedex_switch: 'msg_0802_00132',
  pl_msg_pokedex_anotherform: 'msg_0802_00032',
  pl_msg_pokedex_lucasheight: 'msg_0802_00138',
  pl_msg_pokedex_dawnheight: 'msg_0802_00139',
  'text/647/0': 'msg_0750_00000',
  // The Safari Zone's balls left beside the start menu (the battle's count).
  StartMenu_Text_BallStock: 'msg_0197_00951',
};
const uiTextSlots: Record<string, number[]> = {};
const hgIds = new Set(hgTexts.map((t) => t.id));
for (const [name, id] of Object.entries(REWORDED)) if (!hgIds.has(id)) throw new Error(`${name}: HeartGold has no message ${id}`);
for (const [name, v] of Object.entries(REWORDED_MENU)) if (!hgIds.has(typeof v === 'string' ? v : v[0])) throw new Error(`${name}: HeartGold has no message ${String(v)}`);
for (const name of uiNames) {
  const t = plText.get(name);
  const menu = REWORDED_MENU[name];
  if (Array.isArray(menu)) uiTextSlots[name] = menu[1];
  uiTexts[name] = (t === undefined ? undefined : hgByKey.get(key(t))) ?? REWORDED[name] ?? (typeof menu === 'string' ? menu : menu?.[0]) ?? null;
}

// --- the engine's own sounds: Platinum's sequence numbers (and a few roles) → HeartGold's sequence for the same use ---
// A Platinum number whose SDAT name HeartGold's SDAT has too is that sequence (the DP-era sound effects both games
// share). The rest are paired by hand with the sequence HeartGold's own code plays at the same moment.
const plSeqs = (JSON.parse(read(pl, 'res/sound/pl_sound_data.json')) as { seqInfo: { name?: string }[] }).seqInfo.map((s) => s.name ?? '');
const hgSeqs = defines('include/constants/sndseq.h');
const ENGINE_SOUNDS_BY_HAND: Record<string, string> = {
  // The evolution scene (HeartGold unk_020755E8: its music, then the evolved fanfare) and the level-up fanfare.
  SEQ_SHINKA: 'SEQ_GS_SHINKA',
  SEQ_FANFA5: 'SEQ_ME_SHINKAOME',
  SEQ_FANFA1: 'SEQ_ME_LVUP',
  // The Pokémon Center's heal jingle (pokecenter healing machine).
  SEQ_ASA: 'SEQ_ME_ASA',
  // Surfing and the bike's music (FieldBGM_GetEffective, field_use_item.c's bike).
  SEQ_NAMINORI: 'SEQ_GS_NAMINORI',
  SEQ_BICYCLE: 'SEQ_GS_BICYCLE',
};
/** Sounds HeartGold plays at a moment where Platinum plays the same number as elsewhere (start_menu.c: B and X cancel). */
const ENGINE_SOUND_ROLES: Record<string, string> = { 'start-cancel': 'SEQ_SE_GS_GEARCANCEL' };
const engineSounds: Record<string, string> = {};
plSeqs.forEach((name, n) => {
  if (!name) return;
  const hgName = ENGINE_SOUNDS_BY_HAND[name] ?? (hgSeqs.has(name) ? name : undefined);
  if (hgName) engineSounds[String(n)] = hgName;
});
for (const [plName, hgName] of Object.entries(ENGINE_SOUNDS_BY_HAND)) if (plName !== hgName) engineSounds[plName] = hgName;
Object.assign(engineSounds, ENGINE_SOUND_ROLES);
for (const hgName of Object.values(engineSounds)) if (!hgSeqs.has(hgName)) throw new Error(`engine sounds: HeartGold has no ${hgName}`);

const names: HgssNamesFile = {
  source: 'pret/pokeheartgold (names only); uiTexts pairs pret/pokeplatinum message ids with pokeheartgold ones by equal text',
  zones: zones as string[],
  sprites,
  flags,
  vars,
  species,
  dataForms,
  items,
  moves,
  abilities,
  trainers,
  trainerClasses,
  trainerMessageTypes,
  encounters,
  ...battleVocabulary,
  weathers,
  tileBehaviors,
  movementActions,
  textBanks,
  scripts,
  uiTexts,
  uiTextSlots,
  engineSounds,
};

/** One top-level key per line group, one list entry per line: small diffs, still compact. */
const parts = Object.entries(names).map(([k, v]) => {
  if (Array.isArray(v) && v.length > 0 && typeof v[0] === 'object') return `${JSON.stringify(k)}: [\n${v.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
  return `${JSON.stringify(k)}: ${JSON.stringify(v)}`;
});
writeFileSync(outFile, `{\n${parts.join(',\n')}\n}\n`);
console.log(`hgss-names.json: ${zones.length} zones, ${textBanks.length} text banks, ${scripts.length} script files, ${Object.values(uiTexts).filter(Boolean).length} of ${uiNames.length} UI names paired`);
