/**
 * HeartGold's battle records (docs/research/heartgold-1.md H3, the data half): types, abilities, natures, growth
 * rates, moves, items with their icons, species, the 738 trainers with their parties, the 142 wild encounter
 * tables and the trainer AI (trainer-ai.ts). Through Platinum's readers (pokemon-data.ts) with HeartGold's files, tables and names: the formats are the
 * same but the trainer party's first byte pair (HeartGold's gender and ability override) and the encounter tables
 * (encounters.ts). No marts or move tutors yet (H4).
 *
 * Fixed tables are read by offset and checked by SHA-1 (measured on HeartGold US 1.0), as base.ts's.
 */
import type { AiScript, EncounterSlot, EncounterTable, Item, TextBank } from '@opensinnoh/contracts';
import { asId } from '@opensinnoh/core';
import { readNarc, sha1Hex, type NitroFs } from '@opensinnoh/nds';
import type { RawWaterEncounters } from '../formats/encounters.ts';
import { importPokemonData, type PokemonData } from '../pokemon-data.ts';
import { importItemIcons } from '../ui2d/items.ts';
import { hgssReplacements, readHgssEncounters } from './encounters.ts';
import type { HgssNames } from './names.ts';
import { readHgssTrainerAi } from './trainer-ai.ts';

/** The starters in the order of Elm's lab's three Poké Balls (choose_starter.c CreateStarter). */
const HGSS_STARTERS = ['SPECIES_CHIKORITA', 'SPECIES_CYNDAQUIL', 'SPECIES_TOTODILE'];

/** Fixed tables: the decompressed ARM9 at an offset, or an overlay at a RAM address. */
const TABLES = {
  /** item.c sTMHMMoves: the move per TM01–TM92, HM01–HM08. */
  tmMoves: { where: 'arm9', at: 0x1000cc, size: 100 * 2, sha1: '2322c4e1bd62ea87aabe3a3f018db4b8faf76edf' },
  /** item.c sItemNarcIds: {data member, icon NCGR, icon NCLR, GBA item} per item, ITEM_NONE … ITEM_ENIGMA_STONE. */
  itemNarcIds: { where: 'arm9', at: 0x100194, size: 537 * 8, sha1: '018a6f7a70bf472ddae9f956ae6fbc655cd2a03a' },
  /** pokemon.c gNatureStatMods: 25 natures × 5 s8. */
  natures: { where: 'arm9', at: 0xff639, size: 25 * 5, sha1: '48180501f54ffaff098e5c24fcc2d5be59358967' },
  /** trainer_data.c sTrainerGenders: a u8 per trainer class (128: TRAINERCLASS_PKMN_TRAINER_DAWN_PT has none). */
  trainerClassGenders: { where: 'arm9', at: 0xffb90, size: 128, sha1: '34e8a44d03b6d118a2d4f450601ed9d33edfccdf' },
  /** Overlay 12 sTypeEffectiveness: [attacking, defending, ×10] rows, the Foresight separator, 0xFF end. */
  typeChart: { where: 12, at: 0x0226cc7c, size: 334, sha1: '29d73ba911b78e5b448dd8f493dac2d0b1d460d1' },
  /** Overlay 12 sPrizeMoneyTbl: {u16 trainer class, u16 multiplier} × 129. */
  prizeMoney: { where: 12, at: 0x0226c4c4, size: 129 * 4, sha1: 'bbeac75ca6258ac2c52de7eefbfb8a3d1a9b7aac' },
} as const;

/** The NARCs (pokeheartgold include/filesystem_files_def.h ids). */
const FILES = {
  growth: '/a/0/0/3',
  moves: '/a/0/1/1',
  items: '/a/0/1/7',
  personal: '/a/0/0/2',
  learnsets: '/a/0/3/3',
  evolutions: '/a/0/3/4',
  regionalDex: '/a/1/3/8',
  babies: '/poketool/personal/pms.narc',
  trainers: '/a/0/5/5',
  parties: '/a/0/5/6',
  trainerMessages: '/a/0/5/7',
  trainerMessageOffsets: '/a/1/3/1',
};
/** NARC_fielddata_breeding_egg_move_list (get_egg.c LoadEggMoves): member 0, Platinum's sEggMoves format. */
const EGG_MOVES = '/a/2/2/9';
/** The icon archive (NARC_itemtool_itemdata_item_icon) and the encounter archive (HeartGold's g_enc_data). */
const ITEM_ICONS = { path: '/a/0/1/8', count: 797, entries: 537 };
const ENCOUNTERS = '/a/0/3/7';

/**
 * Platinum's text bank names (what pokemon-data.ts and the battle ask for) → HeartGold's msg members, found by the
 * decomp's readers (GetSpeciesName msg_0237, GetMoveName msg_0750, GetItemNameIntoString msg_0222, …).
 */
export const HGSS_TEXT_BANKS: Record<string, number> = {
  TEXT_BANK_MOVES_USED_IN_BATTLE: 3,
  TEXT_BANK_NATURE_NAMES: 34,
  TEXT_BANK_STATUS_CONDITION_NAMES: 44,
  TEXT_BANK_ITEM_DESCRIPTIONS: 221,
  TEXT_BANK_ITEM_NAMES: 222,
  TEXT_BANK_ITEM_NAMES_PLURAL: 224,
  TEXT_BANK_SPECIES_NAME: 237,
  TEXT_BANK_POKEMON_STAT_NAMES: 443,
  TEXT_BANK_FLAVOR_NAMES: 639,
  TEXT_BANK_ABILITY_NAMES: 720,
  TEXT_BANK_ABILITY_DESCRIPTIONS: 722,
  TEXT_BANK_NPC_TRAINER_MESSAGES: 728,
  TEXT_BANK_NPC_TRAINER_NAMES: 729,
  TEXT_BANK_TRAINER_CLASS_NAMES: 730,
  TEXT_BANK_POKEMON_TYPE_NAMES: 735,
  TEXT_BANK_MOVE_DESCRIPTIONS: 749,
  TEXT_BANK_MOVE_NAMES: 750,
};

export interface HgssBattleData extends PokemonData {
  items: Item[];
  encounters: EncounterTable[];
  /** `TextBank` records under Platinum's names (`heartgold:TEXT_BANK_SPECIES_NAME`), for the engine's lookups. */
  textBanks: TextBank[];
  /** The trainer AI (trainer-ai.ts). */
  aiScripts: AiScript[];
  assets: Map<string, Uint8Array>;
}

export async function importHgssBattleData(ctx: {
  fs: NitroFs;
  names: HgssNames;
  textBanks: TextBank[];
  bankText: (bank: number, msg: number) => string;
  unknown: (kind: string, what: string) => void;
}): Promise<HgssBattleData> {
  const { fs, names, unknown } = ctx;
  const ns = names.ns;
  const table = async (key: keyof typeof TABLES): Promise<Uint8Array> => {
    const t = TABLES[key];
    let bytes: Uint8Array;
    if (t.where === 'arm9') bytes = fs.arm9Code().subarray(t.at, t.at + t.size);
    else {
      const ov = fs.overlays().find((o) => o.id === t.where);
      if (!ov) throw new Error(`no overlay ${t.where}`);
      bytes = fs.overlayCode(t.where).subarray(t.at - ov.ramAddress, t.at - ov.ramAddress + t.size);
    }
    const got = await sha1Hex(bytes);
    if (got !== t.sha1) throw new Error(`ROM table ${key} has SHA1 ${got}, expected ${t.sha1}`);
    return bytes;
  };
  const bankIndex = (bank: string) => {
    const i = HGSS_TEXT_BANKS[bank];
    if (i === undefined) throw new Error(`no HeartGold text bank for ${bank}`);
    return i;
  };

  // sPrizeMoneyTbl by class; a class without a row takes row 2's (CalcPrizeMoney's fallback after its assert).
  const prizeRows = new DataView((await table('prizeMoney')).slice().buffer);
  const prizeOf = new Map(Array.from({ length: TABLES.prizeMoney.size / 4 }, (_, i) => [prizeRows.getUint16(i * 4, true), prizeRows.getUint16(i * 4 + 2, true)] as const));
  const fallback = prizeRows.getUint16(2 * 4 + 2, true);
  const trainerClassPrizes = names.file.trainerClasses.map((_, c) => {
    const p = prizeOf.get(c);
    if (p === undefined) unknown('trainer-class-prize', `class ${c}: no sPrizeMoneyTbl row, row 2's multiplier`);
    return p ?? fallback;
  });
  const itemNarcIds = await table('itemNarcIds');
  const itemIds = new DataView(itemNarcIds.slice().buffer);
  const eggMoves = readNarc(fs.file(EGG_MOVES))[0];
  if (!eggMoves) throw new Error(`${EGG_MOVES}: empty NARC`);

  const mon = importPokemonData({
    fs,
    names,
    base: { files: FILES, itemDataMember: (item) => itemIds.getUint16(item * 8, true), partyOverrides: true, starters: HGSS_STARTERS },
    tables: {
      tmMoves: await table('tmMoves'),
      eggMoves: eggMovesTable(eggMoves),
      trainerClassGenders: await table('trainerClassGenders'),
      trainerClassPrizes,
      typeChart: await table('typeChart'),
      natureAffinities: await table('natures'),
    },
    bankIndex,
    bankText: ctx.bankText,
    unknown,
  });

  // --- item icons (the same table layout as Platinum's sItemArchiveIDs) ---
  const icons = importItemIcons(fs, itemNarcIds, ITEM_ICONS);
  const items: Item[] = mon.items.map((item) => {
    const icon = icons.icons.get(item.sourceIndex!);
    if (!icon) throw new Error(`item ${item.id} has no icon`);
    return { ...item, icon: asId(`${ns}:${icon}`) };
  });

  // --- wild encounters ---
  const members = readNarc(fs.file(ENCOUNTERS));
  if (members.length !== names.file.encounters.length) throw new Error(`g_enc_data has ${members.length} members, hgss-names.json lists ${names.file.encounters.length}`);
  const slotOf = (s: { species: number; minLevel: number; maxLevel: number }): EncounterSlot => ({ species: names.species(s.species), minLevel: s.minLevel, maxLevel: s.maxLevel });
  const encounters: EncounterTable[] = members.map((m, i) => {
    const raw = readHgssEncounters(m);
    const where = names.encounters(i);
    /** A rate of 0 means the table is unused: no slots (contracts EncounterTable). */
    const slots = (rate: number, list: RawWaterEncounters['slots'], kind: string) => {
      if (!rate && list.some((x) => x.species)) unknown('encounter-slots-without-rate', `${where} ${kind}`);
      return rate ? list.map(slotOf) : [];
    };
    const water = (w: RawWaterEncounters, kind: string) => ({ rate: w.rate, slots: slots(w.rate, w.slots, kind) });
    // A kind's replacements count only where its own table is used (its rate), and only real species.
    const used: Record<string, number> = { day: raw.landRate, night: raw.landRate, hoenn: raw.landRate, sinnoh: raw.landRate, swarm: raw.landRate, surfSwarm: raw.surf.rate, oldRodSwarm: raw.oldRod.rate, goodRodSwarm: raw.goodRod.rate, superRodSwarm: raw.superRod.rate, goodRodNight: raw.goodRod.rate, superRodNight: raw.superRod.rate };
    const variants: EncounterTable['variants'] = {};
    for (const [kind, list] of Object.entries(hgssReplacements(raw))) {
      const replaced = used[kind] ? list.flatMap((v) => (v.species ? [{ slot: v.slot, species: names.species(v.species) }] : [])) : [];
      if (replaced.length) variants[kind] = replaced;
    }
    return {
      id: where,
      sourceIndex: i,
      landRate: raw.landRate,
      land: slots(raw.landRate, raw.land, 'land'),
      surfRate: raw.surf.rate,
      surf: slots(raw.surf.rate, raw.surf.slots, 'surf'),
      oldRod: water(raw.oldRod, 'oldRod'),
      goodRod: water(raw.goodRod, 'goodRod'),
      superRod: water(raw.superRod, 'superRod'),
      rockSmash: water(raw.rockSmash, 'rockSmash'),
      variants,
    };
  });

  // --- Platinum's bank names for the engine (the battle's "used" messages and stat names, the menus' names) ---
  const textBanks: TextBank[] = Object.entries(HGSS_TEXT_BANKS).map(([name, bank]) => {
    const own = ctx.textBanks[bank];
    if (!own) throw new Error(`no text bank ${bank}`);
    return { id: asId(`${ns}:${name}`), messages: [...own.messages] };
  });

  return { ...mon, items, encounters, textBanks, aiScripts: [await readHgssTrainerAi(fs, names)], assets: icons.assets };
}

/**
 * The egg move list as Platinum's reader takes it: LoadEggMoves reads at most 2045 words of the member (the rest is
 * padding), and the list ends with 0xFFFF.
 */
function eggMovesTable(member: Uint8Array): Uint8Array {
  const words = new DataView(member.buffer, member.byteOffset, member.byteLength);
  for (let o = 0; o + 2 <= member.length; o += 2) if (words.getUint16(o, true) === 0xffff) return member.subarray(0, o + 2);
  throw new Error('egg moves: no terminator');
}

