/**
 * HeartGold's battle scene art (docs/research/heartgold-1.md, H3) through Platinum's 2D import (ui2d/battle.ts,
 * battle-buttons.ts, pokemon.ts, trainers.ts), parameterised by where HeartGold keeps it (measured on HeartGold US 1.0):
 * - `/a/0/0/7`, the battle BG archive (351 members): Platinum's layout (tilemap 2, background n's tiles 3 + n), its
 *   backgrounds' palettes from 176 (Platinum's from 172), the touch screen's tiles 28, palette 246 and menu screens 36–42
 *   (Platinum's 42–48; BattleInput's sBottomScreenBgTilemapId).
 * - `/a/0/0/8`, the battle OBJ archive (346): the healthboxes, the party gauge and the type icons at Platinum's members;
 *   the platforms by terrain from overlay 12's tables (player and enemy characters, three palettes each), the thrown
 *   balls from overlay 7's {characters, palette, cells, animations} rows (by ball id − 1, ov07_0223251C).
 * - The healthbox parts strip in overlay 12 (Platinum's 78 parts in its order, HeartGold's art); the digits from the font
 *   archive `/a/0/1/6` member 5 (Platinum's font_special_chars, byte for byte).
 * - The Pokémon pictures (`/a/0/0/4` pokegra, `/a/1/1/4` otherpoke, `/a/0/0/5` and `/a/1/1/7` heights, `/a/1/8/0` the
 *   frame data, `/a/0/2/0` icons, the icon palettes in the ARM9): Platinum's formats and order; otherpoke has Spiky-eared
 *   Pichu's four pictures before the palettes, which therefore start 4 later.
 * - The trainer pictures: `/a/0/5/8` one set per class, `/a/0/0/6` the backs (TrainerClassToBackpicID).
 * - The move buttons' type palettes in overlay 6 (Platinum's 19 palettes in Platinum's order).
 * The backgrounds and terrains take Platinum's names by position (HeartGold's vocabulary: BATTLE_BG_GENERAL is
 * BACKGROUND_PLAIN), but for the five League rooms, which are HeartGold's own (WILL … LANCE). The caught ball's stars
 * are not imported yet (the app draws plain stars).
 */
import type { BattleBackground, BattleTerrain, PokemonSprites, TrainerSprite, Ui2dSheet } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { sha1Hex, type NitroFs } from '@opensinnoh/nds';
import { BACKGROUNDS, importBattleArt, type BattleArtLayout, type PlatformArt } from '../ui2d/battle.ts';
import { importBattleButtons } from '../ui2d/battle-buttons.ts';
import { importPokemon, OTHER_FORMS, type OtherForms } from '../ui2d/pokemon.ts';
import { Sheets } from '../ui2d/sheets.ts';
import { importTrainerSprites } from '../ui2d/trainers.ts';

const NS = 'heartgold';

/** Fixed tables: the ARM9 (decompressed) at an offset, or an overlay (decompressed) at a RAM address; checked by SHA-1. */
const TABLES = {
  /** sPokemonPalNoBySpeciesAndForm's first 540 entries (Platinum's icon order; the battle-only Castform and Cherrim icons after are unused). */
  iconPalettes: { where: 'arm9', at: 0xffc10, size: 540, sha1: '0657e956fab3593c015e89100e25b26bd4ac48e6' },
  /** Overlay 12 ov12_0226E0D0 / ov12_0226E0A0: the player's and the enemy's platform characters by terrain (u16 × 24). */
  platformPlayer: { where: 12, at: 0x0226e0d0, size: 48, sha1: '24c09a9d7e383c9ed0fbf3f20900ad1c9a7058fc' },
  platformEnemy: { where: 12, at: 0x0226e0a0, size: 48, sha1: '2a0d3b60550320ae8500923f221d1523e34b8bb6' },
  /** Overlay 12 ov12_0226E168: each terrain's day, twilight and night palettes (u16 × 3 × 24). */
  platformPalettes: { where: 12, at: 0x0226e168, size: 144, sha1: '2fe2a4d680a3a231d5760c045b9475ced67c7c16' },
  /** Overlay 12 gBattleHpBar_RawGraphicComponents: 78 4bpp characters. */
  healthboxParts: { where: 12, at: 0x0226d6e0, size: 78 * 32, sha1: 'd4e734fd6a3ad2afdd13d5c09926eae173c506f8' },
  /** Overlay 7 ov07_022375BC: {characters, palette, cells, animations} per ball id − 1 (BALL_MASTER … BALL_SPORT). */
  balls: { where: 7, at: 0x022375bc, size: 24 * 16, sha1: '4934e0df314c81bd63f126e1702a2b8895ab0bed' },
  /** Overlay 6 ov06_0221BB4C: the move buttons' 19 type palettes. */
  movePalettes: { where: 6, at: 0x0221bb4c, size: 19 * 32, sha1: '4e58270d99a2381890473a4e09854caa79ab2d51' },
} as const;

/** HeartGold's ball ids 1–24 (constants/balls.h), as item names. */
const BALL_ITEMS = ['master', 'ultra', 'great', 'poke', 'safari', 'net', 'dive', 'nest', 'repeat', 'timer', 'luxury', 'premier', 'dusk', 'heal', 'quick', 'cherish', 'fast', 'level', 'lure', 'heavy', 'love', 'friend', 'moon', 'sport'].map((b) => `${b}_ball`);
/** HeartGold's Terrain order (constants/battle.h), in Platinum's names but for the League rooms. */
const TERRAINS = ['PLAIN', 'SAND', 'GRASS', 'PUDDLE', 'MOUNTAIN', 'CAVE', 'SNOW', 'WATER', 'ICE', 'BUILDING', 'GREAT_MARSH', 'UNKNOWN', 'WILL', 'KOGA', 'BRUNO', 'KAREN', 'LANCE', 'DISTORTION_WORLD', 'BATTLE_TOWER', 'BATTLE_FACTORY', 'BATTLE_ARCADE', 'BATTLE_CASTLE', 'BATTLE_HALL', 'GIRATINA'];
/** HeartGold's BattleBg order: Platinum's but for the League rooms (12–16). */
export const HEARTGOLD_BACKGROUNDS = BACKGROUNDS.map((b, i) => (i >= 12 && i <= 16 ? ['WILL', 'KOGA', 'BRUNO', 'KAREN', 'LANCE'][i - 12]! : b));
/** The back sets by TRAINER_BACKPIC_* (constants/trainer_class.h); null: a set no class shows (the Barrys, the link pictures). */
const BACK_CLASSES = [
  'TRAINERCLASS_PKMN_TRAINER_ETHAN', 'TRAINERCLASS_PKMN_TRAINER_LYRA', 'TRAINERCLASS_RIVAL', 'TRAINERCLASS_PKMN_TRAINER_LANCE',
  'TRAINERCLASS_PKMN_TRAINER_CHERYL', 'TRAINERCLASS_PKMN_TRAINER_RILEY', 'TRAINERCLASS_PKMN_TRAINER_BUCK', 'TRAINERCLASS_PKMN_TRAINER_MIRA', 'TRAINERCLASS_PKMN_TRAINER_MARLEY',
  'TRAINERCLASS_PKMN_TRAINER_LUCAS_DP', 'TRAINERCLASS_PKMN_TRAINER_DAWN_DP', null, 'TRAINERCLASS_PKMN_TRAINER_LUCAS_PT', 'TRAINERCLASS_PKMN_TRAINER_DAWN_PT', null, null, null,
];

/** Platinum's other forms, their palettes 4 later, and Spiky-eared Pichu (GetMonSpriteCharAndPlttNarcIdsEx, GetMonPicHeightBySpeciesGenderForm). */
const SPECIES_PICHU = 172;
const pair = (base: number) => (face: number, form: number) => base + face / 2 + form * 2;
const OTHER: Record<number, OtherForms> = {
  ...Object.fromEntries(Object.entries(OTHER_FORMS).map(([species, o]) => [species, { ...o, palette: (s: number, f: number) => o.palette(s, f) + 4 }])),
  [SPECIES_PICHU]: { forms: ['base', 'spiky_eared'], char: pair(154), palette: (s, f) => 252 + s + f * 2, height: pair(156) },
};

export interface HgssBattleArt {
  ui2d: Ui2dSheet[];
  pokemonSprites: PokemonSprites[];
  trainerSprites: TrainerSprite[];
  battleBackgrounds: BattleBackground[];
  battleTerrains: BattleTerrain[];
  assets: Map<string, Uint8Array>;
}

/** HeartGold's trainer pictures alone, in namespace `ns` (the `hgss` add-on's trainers draw them in Platinum's scene). */
export function importHgssTrainerSprites(fs: NitroFs, classIds: Id[], ns: string): { trainerSprites: TrainerSprite[]; ui2d: Ui2dSheet[]; assets: Map<string, Uint8Array> } {
  const sheets = new Sheets(ns);
  const trainerSprites = importTrainerSprites(fs, classIds, sheets, { ns, front: '/a/0/5/8', back: '/a/0/0/6', backClasses: BACK_CLASSES, classPrefix: 'TRAINERCLASS_' });
  return { trainerSprites, ui2d: sheets.records, assets: sheets.assets };
}

/** `speciesIds[i]`, `classIds[i]`: the ids of species and trainer class i. */
export async function importHgssBattleArt(fs: NitroFs, speciesIds: Id[], classIds: Id[]): Promise<HgssBattleArt> {
  const arm9 = fs.arm9Code();
  const table = async (key: keyof typeof TABLES): Promise<Uint8Array> => {
    const t = TABLES[key];
    let bytes: Uint8Array;
    if (t.where === 'arm9') bytes = arm9.subarray(t.at, t.at + t.size);
    else {
      const ram = fs.overlays().find((o) => o.id === t.where)!.ramAddress;
      bytes = fs.overlayCode(t.where).subarray(t.at - ram, t.at - ram + t.size);
    }
    const got = await sha1Hex(bytes);
    if (got !== t.sha1) throw new Error(`ROM table ${key} at ${t.where}:0x${t.at.toString(16)} has SHA1 ${got}, expected ${t.sha1}`);
    return bytes;
  };
  const u16s = (b: Uint8Array) => Array.from({ length: b.length / 2 }, (_, i) => b[i * 2]! | (b[i * 2 + 1]! << 8));
  const u32s = (b: Uint8Array) => Array.from({ length: b.length / 4 }, (_, i) => (b[i * 4]! | (b[i * 4 + 1]! << 8) | (b[i * 4 + 2]! << 16) | (b[i * 4 + 3]! << 24)) >>> 0);

  const player = u16s(await table('platformPlayer'));
  const enemy = u16s(await table('platformEnemy'));
  const palettes = u16s(await table('platformPalettes'));
  // One sheet set per distinct art: a terrain drawn like an earlier one shares its sheets.
  const keys = new Map<string, string>();
  const platform = (name: string, side: 'player' | 'enemy', i: number): PlatformArt => {
    const ncgr = (side === 'player' ? player : enemy)[i]!;
    const nclr: [number, number, number] = [palettes[i * 3]!, palettes[i * 3 + 1]!, palettes[i * 3 + 2]!];
    const art = `${ncgr}/${nclr.join('/')}`;
    if (!keys.has(art)) keys.set(art, `${name.toLowerCase()}/${side}`);
    return { ncgr, nclr, key: keys.get(art)! };
  };
  const ballRows = u32s(await table('balls'));
  const layout: BattleArtLayout = {
    ns: NS,
    bg: { path: '/a/0/0/7', count: 351, paletteBase: 176 },
    obj: { path: '/a/0/0/8', count: 346 },
    backgrounds: HEARTGOLD_BACKGROUNDS,
    terrains: TERRAINS.map((name, i) => ({ name, player: platform(name, 'player', i), enemy: platform(name, 'enemy', i) })),
    specialChars: { path: '/a/0/1/6', member: 5 },
    balls: BALL_ITEMS.map((name, i) => {
      const [ncgr, nclr, ncer, nanr] = ballRows.slice(i * 4, i * 4 + 4) as [number, number, number, number];
      return [name, ncgr, ncer, nanr, nclr];
    }),
  };

  const sheets = new Sheets(NS);
  const pokemon = await importPokemon(fs, speciesIds, await table('iconPalettes'), sheets, {
    ns: NS,
    narcs: {
      pokegra: { path: '/a/0/0/4', count: 2964 },
      otherpoke: { path: '/a/1/1/4', count: 261 },
      height: { path: '/a/0/0/5', count: 1976 },
      heightO: { path: '/a/1/1/7', count: 160 },
      pokeData: { path: '/a/1/8/0', count: 1 },
      icons: { path: '/a/0/2/0', count: 551 },
    },
    otherForms: OTHER,
    shadows: { char: 259, palette: 260 },
  });
  const trainerSprites = importTrainerSprites(fs, classIds, sheets, { ns: NS, front: '/a/0/5/8', back: '/a/0/0/6', backClasses: BACK_CLASSES, classPrefix: 'TRAINERCLASS_' });
  const battle = importBattleArt(fs, sheets, pokemon.assets, await table('healthboxParts'), layout);
  importBattleButtons(fs, sheets, await table('movePalettes'), { path: '/a/0/0/7', tiles: 28, palettes: 246, screen: { command: 36, moves: 37, target: 38, yesNo: 39, targetFrames: 42 } });
  return {
    ui2d: sheets.records,
    pokemonSprites: pokemon.records,
    trainerSprites,
    battleBackgrounds: battle.backgrounds,
    battleTerrains: battle.terrains,
    assets: new Map([...pokemon.assets, ...sheets.assets]),
  };
}
