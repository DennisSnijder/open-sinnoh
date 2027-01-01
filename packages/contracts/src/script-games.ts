/**
 * Games and their numbers (docs/research/johto-expansion.md decisions 2 and 3).
 *
 * - **Numbers belong to a namespace.** `checkNumbers` is the loader's rule: a record's number (`sourceIndex`) is unique
 *   per registry and namespace, or in one numbering all games share (`SHARED_NUMBERS`). Lookups go through core
 *   `bySource` / `bySharedSource`, naming the namespace.
 * - **One runner, one script profile per game.** `SCRIPT_GAMES` holds what the runner reads per game whose scripts the
 *   packs carry. A label of a game's namespace runs with that game's profile; any other label (a mod's) with the profile
 *   of the zone its thread started in, else the base game's (`scriptGameOf`).
 */
import { bySharedSource, bySource, nsOf, numberIndex, runningNumbers, type Id, type Numbered } from '@opensinnoh/core';
import type { GameTables, NewGame, RegistryName } from './records.ts';
import type { Registries } from './runtime.ts';
import type { GameState } from './state.ts';

/** Registries whose numbers every game shares: an HGSS label's species, move or item number is Platinum's. */
export const SHARED_NUMBERS: readonly RegistryName[] = ['species', 'moves', 'abilities', 'items', 'types', 'natures', 'growthRates'];

/**
 * Registries whose numbers are not keys, never looked up as one record: a field effect's number is its renderer, which
 * several effects share (the footprints and tracks); a battle animation's is its archive member, moves' and the common
 * animations' alike; props are numbered per model archive (HeartGold's outdoor and room props).
 */
const UNKEYED_NUMBERS: readonly RegistryName[] = ['fieldEffects', 'battleAnimations', 'props'];

/**
 * The loader's rule: builds every registry's number index, which throws on a duplicate number in one namespace. The
 * shared numberings give a mod's records without a number one for this run (`runningNumbers`).
 */
export function checkNumbers(registries: Registries): void {
  for (const [name, records] of Object.entries(registries) as [RegistryName, ReadonlyMap<Id, Numbered>][]) {
    if (UNKEYED_NUMBERS.includes(name)) continue;
    try {
      if (SHARED_NUMBERS.includes(name)) runningNumbers(records);
      else numberIndex(records);
    } catch (e) {
      throw new Error(`${name}: ${(e as Error).message}`, { cause: e });
    }
  }
}

/** The base game's namespace (its new game record's: `platinum`, `heartgold`, `fixture`). */
export function baseNs(registries: Pick<Registries, 'newGame'>): string {
  const records = [...registries.newGame.values()];
  if (records.length !== 1) throw new Error(`expected exactly one newGame record, found ${records.length}`);
  return nsOf(records[0]!.id);
}

/** The base game's sequence numbered `n` (the engine's own sounds and the menus'), or undefined. */
export function baseSequence(registries: Pick<Registries, 'sequences' | 'newGame'>, n: number): Id | undefined {
  return bySource(registries.sequences, n, baseNs(registries))?.id;
}

/** A record of a shared numbering by number, or a loud failure. */
export function sharedRecord<T extends { id: Id; sourceIndex?: number }>(records: ReadonlyMap<Id, T>, n: number, what: string): T {
  const r = bySharedSource(records, n);
  if (!r) throw new Error(`no ${what} ${n}`);
  return r;
}

/** What the one runner reads per game. */
export interface ScriptGame {
  /** The namespace of its labels, flags, vars, text banks and marts. */
  ns: string;
  /** What get_game_version answers (decomp VERSION_*), so the scripts take this game's branches. */
  version: number;
  /** The badges in badge-number order (count_badges_acquired, the badge ops). */
  badges: readonly Id[];
  /** Platinum's number of a text bank shared ops read → this game's bank of the same table; null: Platinum's numbers. */
  banks: Readonly<Record<number, number>> | null;
  /** The bag pocket names' bank (BufferPocketName); null: Platinum's pocket names. */
  pocketNames: number | null;
  /** The native vars the runner sets and reads by number: the starter, the script parameters (0x8000..) and the last talked. */
  vars: { playerStarter: number; scriptParameter0: number; lastTalked: number };
  /** TRAINER_FLAGS_START: a trainer's defeated flag is this + the trainer's number. */
  trainerFlags: number;
  /**
   * 0.64.0. The following Pokémon's map object (HeartGold's obj_partner_poke, 253), or null. Ours is drawn only, never a
   * map object (world party-follower.ts): a script's lock and release of it do nothing, as on the DS without one.
   */
  partnerObject: number | null;
  /**
   * Its imported tables the runner and the world read: a base's new game record (the trainer approach label, the starter
   * balls, the players' sprites, Platinum's system tables), an add-on's `gameTables` record (0.64.0).
   */
  tables: Id;
}

/** Decomp VERSION_PLATINUM, VERSION_HEARTGOLD. */
const VERSION = { platinum: 12, heartgold: 7 } as const;

/** Platinum's badges (BADGE_ID_COAL … BADGE_ID_BEACON); the fixture and the demo use them too. */
export const PLATINUM_BADGES = ['COAL', 'FOREST', 'COBBLE', 'FEN', 'RELIC', 'MINE', 'ICICLE', 'BEACON'].map((b) => `platinum:BADGE_ID_${b}` as Id);
/** HeartGold's badges in a namespace (constants/badge.h BADGE_ZEPHYR … BADGE_EARTH: Johto's eight, then Kanto's). */
export const hgssBadges = (ns: string): Id[] => ['ZEPHYR', 'HIVE', 'PLAIN', 'FOG', 'STORM', 'MINERAL', 'GLACIER', 'RISING', 'BOULDER', 'CASCADE', 'THUNDER', 'RAINBOW', 'SOUL', 'MARSH', 'VOLCANO', 'EARTH'].map((b) => `${ns}:BADGE_${b}` as Id);

/**
 * The text banks shared ops read by Platinum's number (vm m1b-ops.ts M1B_BANKS) → HeartGold's bank of the same table
 * (message_format.c Buffer*). A shared op that reads a bank missing here fails on HeartGold.
 */
export const HEARTGOLD_BANKS: Readonly<Record<number, number>> = {
  12: 15, // ball seal names
  361: 191, // the field's menu entries (MenuInitStdGmm's bank)
  13: 16, // ball seal names, plural
  202: 34, // nature names
  393: 223, // item names with an article
  394: 224, // item names, plural
  413: 238, // species names with an article
  618: 729, // NPC trainer names
  619: 730, // trainer class names
  620: 731, // trainer class names with an article
  624: 735, // type names
  647: 750, // move names
};

/** VAR_PLAYER_STARTER, VAR_0x8000 and VAR_LAST_TALKED: the same numbers in both games. */
const NATIVE_VARS = { playerStarter: 0x4030, scriptParameter0: 0x8000, lastTalked: 0x800d };
/** TRAINER_FLAGS_START (0x550 in both games). */
const TRAINER_FLAGS = 0x550;

/** HeartGold's rules in a namespace: the hidden base's `heartgold`, the add-on's `hgss`. */
const hgssRules = (ns: string, tables: Id): ScriptGame => ({
  ns,
  version: VERSION.heartgold,
  badges: hgssBadges(ns),
  banks: HEARTGOLD_BANKS,
  // message_format.c BufferPocketName: msg_0226, one per pocket in POCKET_* order.
  pocketNames: 226,
  vars: NATIVE_VARS,
  trainerFlags: TRAINER_FLAGS,
  partnerObject: 253,
  tables,
});

const platinumRules = (ns: string): ScriptGame => ({ ns, version: VERSION.platinum, badges: PLATINUM_BADGES, banks: null, pocketNames: null, vars: NATIVE_VARS, trainerFlags: TRAINER_FLAGS, partnerObject: null, tables: `${ns}:NEW_GAME` });

/**
 * The games whose scripts the packs carry, by namespace. The original fixture and demo packs are games on Platinum's
 * rules (their own namespace, Platinum's numbers). The hidden `heartgold` base (`?heartgold`) is HeartGold's.
 */
export const SCRIPT_GAMES: Readonly<Record<string, ScriptGame>> = {
  platinum: platinumRules('platinum'),
  fixture: platinumRules('fixture'),
  demo: platinumRules('demo'),
  heartgold: hgssRules('heartgold', 'heartgold:NEW_GAME'),
  // The `hgss` add-on's Johto (docs/research/johto-expansion.md decision 3): HeartGold's rules, its tables in `hgss:GAME`.
  hgss: hgssRules('hgss', 'hgss:GAME'),
};

/** The profile of a game namespace, or a loud failure. */
export function scriptGame(ns: string): ScriptGame {
  const game = SCRIPT_GAMES[ns];
  if (!game) throw new Error(`no script game ${ns} (contracts SCRIPT_GAMES)`);
  return game;
}

/** The game whose numbers a record uses: its namespace's game, else (a mod's record) the base game. */
export function gameOf(registries: Pick<Registries, 'newGame'>, id: Id): ScriptGame {
  return SCRIPT_GAMES[nsOf(id)] ?? scriptGame(baseNs(registries));
}

/**
 * The profile a label runs with: its own game's when its namespace is a game's, else (a mod's label) the game of the
 * zone its thread started in (`gameOf`).
 */
export function scriptGameOf(registries: Pick<Registries, 'newGame'>, label: Id, zone: Id): ScriptGame {
  return SCRIPT_GAMES[nsOf(label)] ?? gameOf(registries, zone);
}

/** A game's imported tables: a base's new game record, an add-on's `gameTables` record. */
export function gameTables(registries: Pick<Registries, 'newGame' | 'gameTables'>, game: ScriptGame): Partial<NewGame> & GameTables {
  const record = registries.newGame.get(game.tables) ?? registries.gameTables.get(game.tables);
  if (!record) throw new Error(`script game ${game.ns}: no tables ${game.tables} (a new game or gameTables record)`);
  return record;
}

/** How many of a game's badges the player has (a mart's tiers, count_badges_acquired): each game counts its own. */
export function badgeCount(badges: readonly Id[], game: ScriptGame): number {
  return game.badges.filter((b) => badges.includes(b)).length;
}

/** The badges the save info and the title count: all but those on an expansion's own page (`badgeCases`). */
export function baseBadgeCount(badges: readonly Id[], registries: Pick<Registries, 'badgeCases'>): number {
  const paged = new Set([...registries.badgeCases.values()].flatMap((c) => c.badges.map((b) => b.badge)));
  return badges.filter((b) => !paged.has(b)).length;
}

/**
 * 0.73.0. The badge each HM asks for in Johto's zones, by move name (docs/research/johto-expansion.md decision 7;
 * pokeheartgold field_move.c): Sinnoh's do not count there. Null where Sinnoh's do: another game's zone, and a zone's
 * `sinnohHms`.
 */
const JOHTO_HM_BADGES: Readonly<Record<string, Id>> = {
  MOVE_CUT: 'hgss:BADGE_HIVE' as Id,
  MOVE_ROCK_SMASH: 'hgss:BADGE_ZEPHYR' as Id,
  MOVE_STRENGTH: 'hgss:BADGE_PLAIN' as Id,
  MOVE_SURF: 'hgss:BADGE_FOG' as Id,
  MOVE_WHIRLPOOL: 'hgss:BADGE_GLACIER' as Id,
  MOVE_WATERFALL: 'hgss:BADGE_RISING' as Id,
  MOVE_ROCK_CLIMB: 'hgss:BADGE_EARTH' as Id,
};
export function johtoHmBadge(registries: Pick<Registries, 'zones'>, at: { zone: Id; x: number; z: number }, move: Id): Id | null {
  if (nsOf(at.zone) !== 'hgss') return null;
  const free = registries.zones.get(at.zone)!.sinnohHms?.some((r) => at.x >= r.x && at.x < r.x + r.width && at.z >= r.z && at.z < r.z + r.length);
  return free ? null : (JOHTO_HM_BADGES[move.slice(move.indexOf(':') + 1)] ?? null);
}

/** The badge each HM asks for in Sinnoh (decomp FieldMoves_Check*), by move name, in the move's own namespace; Whirlpool is a move of Johto's only. */
const HM_BADGES: Readonly<Record<string, string>> = {
  MOVE_CUT: 'BADGE_ID_FOREST',
  MOVE_FLY: 'BADGE_ID_COBBLE',
  MOVE_SURF: 'BADGE_ID_FEN',
  MOVE_STRENGTH: 'BADGE_ID_MINE',
  MOVE_DEFOG: 'BADGE_ID_RELIC',
  MOVE_ROCK_SMASH: 'BADGE_ID_COAL',
  MOVE_WATERFALL: 'BADGE_ID_BEACON',
  MOVE_ROCK_CLIMB: 'BADGE_ID_ICICLE',
  MOVE_WHIRLPOOL: 'BADGE_GLACIER',
};
/** 0.152.0. The badge a field move asks for where the player is (Johto's rule, else Sinnoh's); null for one without (Flash). */
export function fieldMoveBadge(registries: Pick<Registries, 'zones'>, at: { zone: Id; x: number; z: number }, move: Id): Id | null {
  const name = HM_BADGES[move.slice(move.indexOf(':') + 1)];
  return johtoHmBadge(registries, at, move) ?? (name ? (`${nsOf(move)}:${name}` as Id) : null);
}

/** 0.121.0. HeartGold's player in Team Rocket's uniform (SPRITE_RHERO, SPRITE_RHEROINE). */
export const UNIFORM_SPRITES = { male: 'hgss:SPRITE_RHERO', female: 'hgss:SPRITE_RHEROINE' } as const;
/** FLAG_SYS_ROCKET_COSTUME. */
export const UNIFORM_FLAG = 'hgss:FLAG_SYS_ROCKET_COSTUME' as Id;
/**
 * 0.121.0. Whether the player goes about in Team Rocket's uniform (docs/research/johto-expansion.md, J9): in Johto only.
 * The Bicycle, the rods, the Escape Rope and the moves that leave the land are not for now then (HeartGold's
 * Save_VarsFlags_CheckRocketCostumeFlag).
 */
export const wearsUniform = (state: Pick<GameState, 'player' | 'flags'>): boolean => nsOf(state.player.zone) === 'hgss' && state.flags[UNIFORM_FLAG] === true;
