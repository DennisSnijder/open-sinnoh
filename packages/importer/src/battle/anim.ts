/**
 * The battle animation import (docs/research/move-animations.md): the move and common animation
 * scripts, the particle system files with their textures, and the VM's position and axis tables.
 * - `wazaeffect/we.arc`: member n is move n's script (0 = `none`; members 468–500 are unused test scripts).
 * - `wazaeffect/we_sub.narc`: the 50 common animations in decomp BATTLE_ANIMATION_* order.
 * - `wazaeffect/effectdata/waza_particle.narc`: the 485 SPA files scripts load by member number.
 * - `wazaeffect/effectdata/ball_particle.narc`: the send-out effect's SPAs (docs/research/seals.md §6.1): members
 *   1–17 and 36 the balls' default bursts, 37–116 the seals; records `archive: 'ball'`, sheets `battle/ball_particles/<n>`.
 * - `particledata/pl_frontier/frontier_particle.narc`: the Battle Frontier scenes' SPAs (decomp frontier_particles.order:
 *   the Hall, the Arcade's two, the Factory, the Castle); records `archive: 'frontier'`, sheets `frontier/particles/<n>`.
 * - `demo/egg/data/particle/egg_demo_particle.narc`: the hatching Egg's shards and sparkles, and Manaphy's light (decomp
 *   egg_hatch); records `archive: 'egg'`, sheets `egg_hatch/particles/<n>`.
 * - `particledata/pl_pokelist/pokelist_particle.narc`: the party's form changes, Giratina's and Shaymin's (party_menu);
 *   records `archive: 'party'`, sheets `party/particles/<n>`.
 * - overlay 12 rodata: BattleAnimUtil_GetBattlerTypeWorldPosInternal's position table and the generic
 *   emitter callback's EmitterAxisConfigs1–8, each checked by SHA-1.
 * Scripts stay words (records); the battle package's VM runs them. Textures become one `ui2d` sheet per
 * particle file (`battle/particles/<n>`, cell n = texture n) through the shared 2D encoder.
 * The pieces (`animScripts`, `animSpriteSheets`, `particleSystem`, `animTable`, `animData`) take the base's namespace
 * and files: HeartGold's import (hgss/battle-anim.ts) runs them on its own archives and overlay 7's tables.
 */
import { placeTables, type Layout } from '../layout.ts';
import { animSpriteKey, scriptUse, type AnimSpriteResource, type BattleAnimation, type BattleAnimData, type ParticleSystem } from '@opensinnoh/contracts';
import { asId, type Id } from '@opensinnoh/core';
import { readNarc, sha1Hex, type NitroFs } from '@opensinnoh/nds';
import type { Sheets } from '../ui2d/sheets.ts';
import { PaletteRam, readNclr, readNcgr, readNscr, renderScreen } from '../ui2d/nitro2d.ts';
import { readSpa, spaTexture, spaTextureParam } from './spa.ts';

const MOVE_ANIMS = '/wazaeffect/we.arc';
const COMMON_ANIMS = '/wazaeffect/we_sub.narc';
const PARTICLES = '/wazaeffect/effectdata/waza_particle.narc';
const BALL_PARTICLES = '/wazaeffect/effectdata/ball_particle.narc';
/** The Elite Four's cut-in: behind the pictures as they come in, then behind them in the light (field_encounteffect's elite_particle_1 and 2). */
const CUT_IN_PARTICLES = { path: '/graphic/field_encounteffect.narc', members: [107, 108] };
const FRONTIER_PARTICLES = '/particledata/pl_frontier/frontier_particle.narc';
const EGG_PARTICLES = '/demo/egg/data/particle/egg_demo_particle.narc';
const PARTY_PARTICLES = '/particledata/pl_pokelist/pokelist_particle.narc';
/** What each archive's records and sheets are called (`undefined`: `waza_particle.narc`). */
const SHEETS = { ball: 'battle/ball_particles', frontier: 'frontier/particles', 'cut-in': 'battle/cut_in_particles', egg: 'egg_hatch/particles', party: 'party/particles' } as const;
const RECORDS = { ball: 'ball_particles', frontier: 'frontier_particles', 'cut-in': 'cut_in_particles', egg: 'egg_particles', party: 'party_particles' } as const;
/** The ball_particle.narc members the send-out effect loads: the default bursts (ballOpenParticles) and the seals. */
export const SEND_OUT_PARTICLES = [...Array.from({ length: 17 }, (_, i) => i + 1), ...Array.from({ length: 81 }, (_, i) => i + 36)];
/** we.arc members that are move scripts: `none` and moves 1–467 (decomp NUM_VALID_MOVES). */
const MOVE_SCRIPTS = 468;
/** Decomp res/battle/scripts/common_anims, in archive order. */
export const COMMON_ANIM_NAMES = [
  'dummy00',
  'sleep',
  'poison',
  'burn',
  'freeze',
  'paralysis',
  'confusion',
  'infatuation',
  'level_up',
  'bag_item_use',
  'held_item_use',
  'shiny',
  'stat_boost',
  'stat_drop',
  'restore_hp',
  'sub_out',
  'sub_in',
  'escape_item',
  'weather_fog',
  'weather_rain',
  'weather_hail',
  'weather_sandstorm',
  'weather_sun',
  'dummy23',
  'dummy24',
  'substitute_in',
  'substitute_out',
  'happy',
  'eating',
  'angry',
  'damage_curse',
  'damage_nightmare',
  'damage_leech_seed',
  'damage_bind',
  'damage_wrap',
  'damage_fire_spin',
  'damage_magma_storm',
  'damage_clamp',
  'damage_whirlpool',
  'damage_sand_tomb',
  'damage_ingrain',
  'dummy41',
  'dummy42',
  'dummy43',
  'dummy44',
  'dummy45',
  'dummy46',
  'dummy47',
  'dummy48',
  'dummy49',
];

/** Overlay 12 rodata (battle_anim_util.c, generic_emitter_callback.c). */
const TABLES = {
  /** [8 battler types (6 + contest player, enemy)][12 position types × 2 projections] VecFx32. */
  positions: {
    overlay: 12,
    offset: 0x1a640,
    size: 8 * 24 * 12,
    sha1: '96f4facda81df99113442719b639870d8f7d541c',
  },
  /** EmitterAxisConfigs 2, 3, 6, 4, 1, 5, 7, 8 back to back, each [6][6] VecFx32. */
  axes: {
    overlay: 12,
    offset: 0x193cc,
    size: 8 * 36 * 12,
    sha1: '9b4f6412313b30a035c418bdc5152130e5457394',
  },
  /** sStatChangeNarcMemberTable (script_funcs_stat_change.c): up, down, heal, metal: pl_batt_bg NCGR, NCLR, NSCR, NSCR. */
  statChange: {
    overlay: 12,
    offset: 0x1a5b8,
    size: 4 * 4 * 4,
    sha1: 'bac09b93b56e88ebdff63a1011cc85acbf917fcd',
  },
  /** sBgNarcIndices (battle_anim_system.c): per switched background (58) its pl_batt_bg members NCGR, NCLR, NSCR (player's side), NSCR (mirrored), NSCR (contest). */
  backgrounds: {
    overlay: 12,
    offset: 0x18d08,
    size: 58 * 5 * 4,
    sha1: 'b20b7ba18c9c8bfd0e0d6b08acbaf600af9fd256',
  },
} as const;
/** The US layout of these tables (tools/relocate.ts finds them in other builds). */
export { TABLES as ANIM_TABLES };
const BATT_BG = '/battle/graphic/pl_batt_bg.narc';
const POKEMON_ANIMS = '/pokeanime/pl_poke_anm.narc';
/** pokemon_anim.c: the scripts `PokemonSpriteAnim.animation` names. */
const POKEMON_ANIM_COUNT = 143;
/** BATTLE_BG_PALETTE_EFFECT: the palette slot a switched background's NCLR is loaded into (its tilemaps name it). */
const EFFECT_PALETTE = 9;
/** BATTLE_BG_PALETTE_MON_SPRITE: the stat change pattern's palette slot. */
const STAT_CHANGE_PALETTE = 8;
/** The rodata order of the axis tables (config numbers). */
const AXIS_ORDER = [2, 3, 6, 4, 1, 5, 7, 8];


export interface AnimImport {
  battleAnimations: BattleAnimation[];
  particleSystems: ParticleSystem[];
  battleAnimData: BattleAnimData[];
}

/** The steps `importBattleAnims` reports: the sprites, the particles (in between, how much of the moves'), the tables (in between, how much of their backgrounds). */
export const ANIM_STEPS = 3;

/** `moveIds[n]`: the id of move n (from the move records' `sourceIndex`). */
export async function importBattleAnims(fs: NitroFs, layout: Layout, moveIds: Map<number, Id>, sheets: Sheets, onProgress: (done: number) => void = () => {}): Promise<AnimImport> {
  const tables = placeTables(TABLES, layout, 'anim');
  const moves = readNarc(fs.file(MOVE_ANIMS));
  if (moves.length < MOVE_SCRIPTS) throw new Error(`${MOVE_ANIMS}: ${moves.length} members, expected at least ${MOVE_SCRIPTS}`);
  const battleAnimations = animScripts('platinum', { path: MOVE_ANIMS, members: moves.slice(0, MOVE_SCRIPTS) }, { path: COMMON_ANIMS, members: readNarc(fs.file(COMMON_ANIMS)) }, moveIds);
  animSpriteSheets(
    battleAnimations,
    ['wechar', 'wepltt', 'wecell', 'wecellanm'].map((name) => readNarc(fs.file(`/wazaeffect/effectclact/${name}.narc`))),
    sheets,
  );
  onProgress(1);
  const ballNarc = readNarc(fs.file(BALL_PARTICLES));
  const particleSystems = [
    ...readNarc(fs.file(PARTICLES)).map((bytes, n, { length }) => {
      if (n % 100 === 0) onProgress(1 + n / length);
      return particleSystem('platinum', PARTICLES, bytes, n, sheets);
    }),
    ...SEND_OUT_PARTICLES.map((n) => {
      const bytes = ballNarc[n];
      if (!bytes) throw new Error(`${BALL_PARTICLES}: no member ${n}`);
      return particleSystem('platinum', BALL_PARTICLES, bytes, n, sheets, 'ball');
    }),
    ...((narc) => CUT_IN_PARTICLES.members.map((n) => particleSystem('platinum', CUT_IN_PARTICLES.path, narc[n]!, n, sheets, 'cut-in')))(readNarc(fs.file(CUT_IN_PARTICLES.path))),
    ...readNarc(fs.file(FRONTIER_PARTICLES)).map((bytes, n) => particleSystem('platinum', FRONTIER_PARTICLES, bytes, n, sheets, 'frontier')),
    ...readNarc(fs.file(EGG_PARTICLES)).map((bytes, n) => particleSystem('platinum', EGG_PARTICLES, bytes, n, sheets, 'egg')),
    ...readNarc(fs.file(PARTY_PARTICLES)).map((bytes, n) => particleSystem('platinum', PARTY_PARTICLES, bytes, n, sheets, 'party')),
  ];
  onProgress(2);
  const table = (key: keyof typeof TABLES) => {
    const t = tables[key];
    return animTable(key, fs.overlay(t.overlay), t.overlay, t.offset, t.size, t.sha1);
  };
  const data = animData('platinum', { positions: await table('positions'), axes: await table('axes'), backgrounds: await table('backgrounds'), statChange: await table('statChange') }, BATT_BG, readNarc(fs.file(BATT_BG)), pokemonAnims(fs, POKEMON_ANIMS), sheets, (share) => onProgress(2 + share));
  return { battleAnimations, particleSystems, battleAnimData: [data] };
}

/** The scripts a Pokémon's picture moves by when it enters. */
export function pokemonAnims(fs: NitroFs, path: string): number[][] {
  const members = readNarc(fs.file(path));
  if (members.length !== POKEMON_ANIM_COUNT) throw new Error(`${path}: ${members.length} members, expected ${POKEMON_ANIM_COUNT}`);
  return members.map((m, n) => scriptWords(m, `${path} member ${n}`));
}

/** A script file's 32-bit words. */
export const scriptWords = (b: Uint8Array, what: string): number[] => {
  if (b.length % 4) throw new Error(`${what}: ${b.length} bytes is not whole words`);
  const dv = new DataView(b.buffer, b.byteOffset, b.length);
  return Array.from({ length: b.length / 4 }, (_, i) => dv.getInt32(i * 4, true));
};

/**
 * The move scripts (member n is move n's; 0 = `none`) and the 50 common ones (`COMMON_ANIM_NAMES` order) as `ns`
 * records. A move member that is `null` is left out (the base's importer says why).
 */
export function animScripts(ns: string, moves: { path: string; members: (Uint8Array | null)[] }, common: { path: string; members: Uint8Array[] }, moveIds: Map<number, Id>): BattleAnimation[] {
  if (common.members.length !== COMMON_ANIM_NAMES.length) throw new Error(`${common.path}: ${common.members.length} members, expected ${COMMON_ANIM_NAMES.length}`);
  return [
    ...moves.members.flatMap((m, n): BattleAnimation[] => {
      if (!m) return [];
      const move = moveIds.get(n);
      if (n && !move) throw new Error(`${moves.path}: member ${n} has no move record`);
      return [{ id: asId(`${ns}:battle_anim/move/${n}`), ...(move ? { move } : {}), sourceIndex: n, code: scriptWords(m, `${moves.path} member ${n}`) }];
    }),
    ...common.members.map((m, n): BattleAnimation => ({
      id: asId(`${ns}:battle_anim/common/${COMMON_ANIM_NAMES[n]}`),
      common: COMMON_ANIM_NAMES[n]!,
      sourceIndex: n,
      code: scriptWords(m, `${common.path} member ${n}`),
    })),
  ];
}

/**
 * The generic OBJ sheets (`battle/objects/<chars/palette/cells/animation>`) of the resource combinations the scripts
 * request on every battle branch and subroutine, NANR sequences and NCER origins kept. `archives`: the effect sprites'
 * characters, palettes, cells and cell animations.
 */
export function animSpriteSheets(battleAnimations: BattleAnimation[], archives: Uint8Array[][], sheets: Sheets): void {
  const resources = new Map<string, AnimSpriteResource>();
  for (const a of battleAnimations) if (a.code.length) {
    for (const friendly of [false, true]) for (const [key, r] of scriptUse(a.code, friendly).spriteResources) resources.set(key, r);
  }
  for (const r of resources.values()) {
    const members = [r.chars, r.palette, r.cells, r.animation].map((n, i) => {
      const bytes = archives[i]![n];
      if (!bytes) throw new Error(`battle OBJ: missing resource ${i}:${n}`);
      return bytes;
    });
    sheets.obj(`battle/objects/${animSpriteKey(r)}`, members, { ncgr: 0, nclr: 1, ncer: 2, nanr: 3, palette: 0 });
  }
}

/** One SPA file as a `ns` particle system, its textures one `ui2d` sheet (cell n = texture n). */
export function particleSystem(ns: string, path: string, bytes: Uint8Array, n: number, sheets: Sheets, archive?: NonNullable<ParticleSystem['archive']>): ParticleSystem {
  const name = archive ? RECORDS[archive] : 'particles';
  try {
    const spa = readSpa(bytes);
    const textures = sheets.add(
      `${archive ? SHEETS[archive] : 'battle/particles'}/${n}`,
      spa.textures.map((_, t) => ({
        ...spaTexture(spa, t),
        originX: 0,
        originY: 0,
      })),
    );
    return {
      id: asId(`${ns}:${name}/${n}`),
      sourceIndex: n,
      ...(archive ? { archive } : {}),
      textures,
      textureParams: spa.textures.map((_, t) => spaTextureParam(spa, t)),
      emitters: spa.emitters,
    };
  } catch (e) {
    throw new Error(`${path} member ${n}: ${(e as Error).message}`, { cause: e });
  }
}

/** A table of overlay `overlay`'s code at `offset`, checked by SHA-1. */
export async function animTable(key: string, code: Uint8Array, overlay: number, offset: number, size: number, sha1: string): Promise<Int32Array> {
  const bytes = code.subarray(offset, offset + size);
  const got = await sha1Hex(bytes);
  if (got !== sha1) throw new Error(`ROM table ${key} at ${overlay}:0x${offset.toString(16)} has SHA1 ${got}, expected ${sha1}`);
  return new Int32Array(bytes.slice().buffer);
}

/**
 * The VM's tables as the `ns` battleAnimData record: the positions, the emitter axes, and the switched backgrounds (one
 * row of 5 members per background) and the stat change patterns (4 rows of 4) drawn from `bg`, the battle BG archive.
 * `onProgress`: how much of the backgrounds is done, 0 to 1 (they take the time).
 */
export function animData(ns: string, t: Record<'positions' | 'axes' | 'backgrounds' | 'statChange', Int32Array>, bgPath: string, bg: Uint8Array[], pokemon: number[][], sheets: Sheets, onProgress: (share: number) => void = () => {}): BattleAnimData {
  const vec = (a: Int32Array, i: number): [number, number, number] => [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!];
  const pos = t.positions;
  const positions = Array.from({ length: 8 }, (_, type) => Array.from({ length: 12 }, (_, kind) => [vec(pos, type * 24 + kind * 2), vec(pos, type * 24 + kind * 2 + 1)]));
  const ax = t.axes;
  const axes = Array.from({ length: 8 }, (_, c) => {
    const at = AXIS_ORDER.indexOf(c + 1);
    return Array.from({ length: 6 }, (_, from) => Array.from({ length: 6 }, (_, to) => vec(ax, at * 36 + from * 6 + to)));
  });
  // The switched backgrounds (BattleBgSwitch_SetBg): 4bpp tiles, one palette into slot 9, a 256 or 512 px wide
  // tilemap; one sheet per distinct member set, cell 0 as drawn for the player's side, cell 1 mirrored and cell 2 the
  // contest's screen (BG_NARC_MEMBER_NSCR3).
  const bgTable = t.backgrounds;
  if (bgTable.length % 5) throw new Error(`switched backgrounds: ${bgTable.length} words is not rows of 5`);
  const bgSheets = new Map<string, Id>();
  const backgrounds = Array.from({ length: bgTable.length / 5 }, (_, i) => {
    onProgress(i / (bgTable.length / 5));
    const [ncgr, nclr, nscr1, nscr2, nscr3] = [0, 1, 2, 3, 4].map((k) => bgTable[i * 5 + k]!);
    const key = `${ncgr}/${nclr}/${nscr1}/${nscr2}/${nscr3}`;
    const known = bgSheets.get(key);
    if (known) return known;
    const member = (m: number) => {
      const b = bg[m!];
      if (!b) throw new Error(`${bgPath}: no member ${m} (switched background ${i})`);
      return b;
    };
    const chars = readNcgr(member(ncgr!));
    const ram = new PaletteRam().load(readNclr(member(nclr!)), EFFECT_PALETTE * 32, 32);
    const cells = [nscr1!, nscr2!, nscr3!].map((m) => {
      const screen = readNscr(member(m));
      return { width: screen.width, height: screen.height, rgba: renderScreen(screen, chars, ram), originX: 0, originY: 0 };
    });
    const id = sheets.add(`battle/anim_backgrounds/${bgSheets.size}`, cells);
    bgSheets.set(key, id);
    return id;
  });
  // The stat change patterns: palette slot 8 (BATTLE_BG_PALETTE_MON_SPRITE), tiled under a battler's silhouette.
  const scTable = t.statChange;
  const statChange = Array.from({ length: 4 }, (_, i) => {
    const [ncgr, nclr, nscr] = [0, 1, 2].map((k) => scTable[i * 4 + k]!);
    const member = (m: number) => {
      const b = bg[m];
      if (!b) throw new Error(`${bgPath}: no member ${m} (stat change pattern ${i})`);
      return b;
    };
    const screen = readNscr(member(nscr!));
    const ram = new PaletteRam().load(readNclr(member(nclr!)), STAT_CHANGE_PALETTE * 32, 32);
    return sheets.add(`battle/stat_change/${i}`, [{ width: screen.width, height: screen.height, rgba: renderScreen(screen, readNcgr(member(ncgr!)), ram), originX: 0, originY: 0 }]);
  });
  return { id: asId(`${ns}:battle_anim_data`), positions, axes, backgrounds, statChange, pokemonAnims: pokemon };
}
