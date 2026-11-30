import { SCRIPT_GAMES, type BattleSetup, type Registries } from '@opensinnoh/contracts';
import { nsOf, type Id } from '@opensinnoh/core';

/** Decomp VERSION_HEARTGOLD: a game on HeartGold's rules (contracts SCRIPT_GAMES). */
const HEARTGOLD_VERSION = 7;

/**
 * Battle music by encounter (decomp enc_effects.c EncEffects_GetEffectPair / sEncEffectsTable) and the
 * victory music by trainer class (battle_controller_player.c, the result check; battle_script.c for wild
 * battles). Sequences are the decomp's (sourceIndex): BATTLE_* and VICTORY_* are the SDAT's SEQ_BA_* and
 * SEQ_WIN* names. Classes and species are matched by their decomp names.
 *
 * HeartGold's (pokeheartgold BattleSetup_GetTransitionAndMusicParam, BattleStartGetMusic; the victory in
 * battle_controller_player.c and battle_command.c) are its sequences by id (`heartgold:SEQ_GS_*`, the `hgss` add-on's
 * `hgss:SEQ_GS_*`): a battle is HeartGold's when its enemy class or wild species is a HeartGold game's, or, a wild
 * Pokémon of the shared species, when its zone is (Johto's battles in Platinum's scene: docs/research/johto-expansion.md
 * decision 8).
 */
export type BattleMusic = number | Id;

const SEQ = {
  wild: 1116, // SEQ_BA_POKE (BATTLE_WILD_POKEMON)
  gymLeader: 1117, // SEQ_BA_GYM
  lakeGuardian: 1118, // SEQ_BA_DPOKE1
  trainer: 1119, // SEQ_BA_TRAIN
  cyrus: 1120, // SEQ_BA_AKAGI
  dialgaPalkia: 1121, // SEQ_BA_DPOKE2
  champion: 1122, // SEQ_BA_CHANP
  galacticGrunt: 1123, // SEQ_BA_GINGA
  rival: 1124, // SEQ_BA_RIVAL
  arceus: 1125, // SEQ_BA_SECRET1
  legendary: 1126, // SEQ_BA_SECRET2
  galacticCommander: 1134, // SEQ_BA_GINGA3
  eliteFour: 1136, // SEQ_BA_TENNO
  giratina: 1201, // SEQ_PL_BA_GIRA
  frontierBrain: 1202, // SEQ_PL_BA_BRAIN
  regiTrio: 1204, // SEQ_PL_BA_REGI
} as const;

const VICTORY = {
  wild: 1127, // SEQ_WINPOKE
  trainer: 1128, // SEQ_WINTRAIN
  gymLeader: 1129, // SEQ_WINTGYM
  champion: 1130, // SEQ_WINCHAMP
  galactic: 1131, // SEQ_WINGINGA
  cyrus: 1132, // SEQ_WINAKAGI
  eliteFour: 1133, // SEQ_WINTENNO
  frontierBrain: 1203, // SEQ_PL_WINBRAIN
} as const;

const LEADERS = ['ROARK', 'GARDENIA', 'WAKE', 'MAYLENE', 'FANTINA', 'CANDICE', 'BYRON', 'VOLKNER'].map((n) => `TRAINER_CLASS_LEADER_${n}`);
const ELITE_FOUR = ['AARON', 'BERTHA', 'FLINT', 'LUCIAN'].map((n) => `TRAINER_CLASS_ELITE_FOUR_${n}`);
const COMMANDERS = ['MARS', 'JUPITER', 'SATURN'].map((n) => `TRAINER_CLASS_COMMANDER_${n}`);
const GRUNTS = ['TRAINER_CLASS_GALACTIC_GRUNT_MALE', 'TRAINER_CLASS_GALACTIC_GRUNT_FEMALE'];
const FRONTIER_BRAINS = ['TOWER_TYCOON', 'HALL_MATRON', 'FACTORY_HEAD', 'ARCADE_STAR', 'CASTLE_VALET'].map((n) => `TRAINER_CLASS_${n}`);
/** EncEffects_WildPokemonEffect (Pal Park exceptions aside: there is no Pal Park). */
const WILD: Record<string, number> = {
  SPECIES_SHAYMIN: SEQ.wild,
  SPECIES_CRESSELIA: SEQ.wild,
  SPECIES_GIRATINA: SEQ.giratina,
  SPECIES_REGISTEEL: SEQ.regiTrio,
  SPECIES_REGICE: SEQ.regiTrio,
  SPECIES_REGIROCK: SEQ.regiTrio,
  SPECIES_REGIGIGAS: SEQ.legendary,
  SPECIES_HEATRAN: SEQ.legendary,
  SPECIES_DARKRAI: SEQ.legendary,
  SPECIES_ROTOM: SEQ.legendary,
  SPECIES_MESPRIT: SEQ.lakeGuardian,
  SPECIES_UXIE: SEQ.lakeGuardian,
  SPECIES_AZELF: SEQ.lakeGuardian,
  SPECIES_DIALGA: SEQ.dialgaPalkia,
  SPECIES_PALKIA: SEQ.dialgaPalkia,
  SPECIES_ARCEUS: SEQ.arceus,
  SPECIES_MOLTRES: SEQ.legendary,
  SPECIES_ARTICUNO: SEQ.legendary,
  SPECIES_ZAPDOS: SEQ.legendary,
};

const local = (id: Id) => id.slice(id.indexOf(':') + 1);

/** HeartGold's music by the param BattleSetup_GetTransitionAndMusicParam picks: its wild species and trainer classes. */
const HG = (ns: string, seq: string) => `${ns}:SEQ_GS_${seq}` as Id;
const HG_WILD: Record<string, string> = {
  SPECIES_RAIKOU: 'VS_RAIKOU',
  SPECIES_ENTEI: 'VS_ENTEI',
  SPECIES_SUICUNE: 'VS_SUICUNE',
  SPECIES_LUGIA: 'VS_LUGIA',
  SPECIES_HO_OH: 'VS_HOUOU',
  SPECIES_GROUDON: 'VS_KODAI',
  SPECIES_KYOGRE: 'VS_KODAI',
  SPECIES_RAYQUAZA: 'VS_KODAI',
  SPECIES_MEWTWO: 'VS_NORAPOKE_KANTO',
  SPECIES_LATIOS: 'VS_NORAPOKE_KANTO',
  SPECIES_LATIAS: 'VS_NORAPOKE_KANTO',
};
const HG_JOHTO_LEADERS = ['FALKNER', 'BUGSY', 'WHITNEY', 'MORTY', 'JASMINE', 'CHUCK', 'PRYCE', 'CLAIR'].map((n) => `TRAINERCLASS_LEADER_${n}`);
const HG_KANTO_LEADERS = ['BROCK', 'MISTY', 'LT_SURGE', 'ERIKA', 'JANINE', 'SABRINA', 'BLAINE', 'BLUE'].map((n) => `TRAINERCLASS_LEADER_${n}`);
const HG_ELITE_FOUR = ['WILL', 'KOGA', 'BRUNO', 'KAREN'].map((n) => `TRAINERCLASS_ELITE_FOUR_${n}`);
const HG_ROCKETS = ['TRAINERCLASS_EXECUTIVE_ARCHER', 'TRAINERCLASS_EXECUTIVE_ARIANA', 'TRAINERCLASS_EXECUTIVE_PROTON', 'TRAINERCLASS_EXECUTIVE_PETREL', 'TRAINERCLASS_ROCKET_BOSS', 'TRAINERCLASS_TEAM_ROCKET', 'TRAINERCLASS_TEAM_ROCKET_F'];
/** The classes whose music a double battle keeps (params 29–34, 43, 44); every other trainer's double plays VS_TRAINER. */
const HG_KEEP_IN_DOUBLES = [...HG_ROCKETS, 'TRAINERCLASS_KIMONO_GIRL', 'TRAINERCLASS_PKMN_TRAINER_RED'];
const HG_TRAINER: Record<string, string> = {
  ...Object.fromEntries([...HG_JOHTO_LEADERS, ...HG_ELITE_FOUR].map((c) => [c, 'VS_GYMREADER'])),
  ...Object.fromEntries(HG_KANTO_LEADERS.map((c) => [c, 'VS_GYMREADER_KANTO'])),
  ...Object.fromEntries(HG_ROCKETS.map((c) => [c, 'VS_ROCKET'])),
  TRAINERCLASS_CHAMPION: 'VS_CHAMP',
  TRAINERCLASS_RIVAL: 'VS_RIVAL',
  TRAINERCLASS_PASSERBY: 'VS_RIVAL',
  TRAINERCLASS_KIMONO_GIRL: 'VS_TRAINER',
  TRAINERCLASS_PKMN_TRAINER_RED: 'VS_CHAMP',
};
const HG_VICTORY_GYM = [...HG_JOHTO_LEADERS, ...HG_KANTO_LEADERS, ...HG_ELITE_FOUR, 'TRAINERCLASS_CHAMPION'];
const HG_FRONTIER_BRAINS = ['TOWER_TYCOON', 'HALL_MATRON', 'FACTORY_HEAD', 'ARCADE_STAR', 'CASTLE_VALET'].map((n) => `TRAINERCLASS_${n}`);

/** The HeartGold game a battle is in: its enemy class's or wild species' game, else (a wild Pokémon) its zone's; or null. */
function heartgold(setup: BattleSetup, registries: Registries, zone: Id | undefined): string | null {
  if (setup.frontier) return null;
  const first = setup.trainers[0];
  const wild = setup.kind === 'wild' || setup.kind === 'tutorial' || !first;
  const id = wild ? setup.wild[0]?.species : registries.trainers.get(first)?.class;
  const game = (ns: string) => (SCRIPT_GAMES[ns]?.version === HEARTGOLD_VERSION ? ns : null);
  return (id && game(nsOf(id))) ?? (wild && zone ? game(nsOf(zone)) : null);
}

/** HeartGold's battle music: BattleSetup_GetTransitionAndMusicParam's param, BattleStartGetMusic's sequence (Johto's). */
function heartgoldBattleBgm(ns: string, setup: BattleSetup, registries: Registries): Id {
  const cls = enemyClass(setup, registries);
  if (cls === null) {
    // The first wild Pokémon's row, else the wild music (a double wild battle's param 38 plays it too).
    const species = setup.wild[0]?.species;
    return HG(ns, (species && HG_WILD[local(species)]) ?? 'VS_NORAPOKE');
  }
  const doubles = setup.trainers.length > 1 || registries.trainers.get(setup.trainers[0]!)!.double;
  if (doubles && !HG_KEEP_IN_DOUBLES.includes(cls)) return HG(ns, 'VS_TRAINER');
  return HG(ns, HG_TRAINER[cls] ?? 'VS_TRAINER');
}

/** HeartGold's victory music: WIN2 for a wild battle, WIN3 for the leaders, the Elite Four and the Champion. */
function heartgoldVictoryBgm(ns: string, setup: BattleSetup, registries: Registries): Id {
  const cls = enemyClass(setup, registries);
  if (cls === null) return HG(ns, 'WIN2');
  if (HG_VICTORY_GYM.includes(cls)) return HG(ns, 'WIN3');
  if (HG_FRONTIER_BRAINS.includes(cls)) return HG(ns, 'WINBRAIN');
  return HG(ns, 'WIN1');
}

/** The opposing trainer's class (decomp: trainer[1], the first enemy), or null in a wild battle. */
function enemyClass(setup: BattleSetup, registries: Registries): string | null {
  // A frontier battle's trainers are its own (FieldBattleDTO_InitFrontierTrainer): the Tower Tycoon is a brain.
  if (setup.frontier) return local(setup.frontier.trainers[0]!.class);
  const first = setup.trainers[0];
  if (setup.kind === 'wild' || setup.kind === 'tutorial' || !first) return null;
  const trainer = registries.trainers.get(first);
  if (!trainer) throw new Error(`battle music: unknown trainer ${first}`);
  return local(trainer.class);
}

/** EncEffects_BGM: the battle's music (a decomp sequence number; HeartGold's: a sequence id). `zone`: the player's. */
export function battleBgm(setup: BattleSetup, registries: Registries, zone?: Id): BattleMusic {
  const hg = heartgold(setup, registries, zone);
  if (hg) return heartgoldBattleBgm(hg, setup, registries);
  const cls = enemyClass(setup, registries);
  if (cls === null) {
    const species = setup.wild[0]?.species;
    const special = species ? WILD[local(species)] : undefined;
    if (special !== undefined) return special;
    return SEQ.wild;
  }
  // FrontierScrCmd_3F plays BGM_BATTLE_TRAINER for the frontier's battles; a brain's is the brain's (the Tycoon).
  if (setup.frontier) return FRONTIER_BRAINS.includes(cls) ? SEQ.frontierBrain : SEQ.trainer;
  if (GRUNTS.includes(cls)) return SEQ.galacticGrunt;
  if (COMMANDERS.includes(cls)) return SEQ.galacticCommander;
  if (cls === 'TRAINER_CLASS_GALACTIC_BOSS') return SEQ.cyrus;
  const doubles = setup.trainers.length > 1 || registries.trainers.get(setup.trainers[0]!)!.double;
  if (doubles) return cls === 'TRAINER_CLASS_LEADER_VOLKNER' ? SEQ.gymLeader : SEQ.trainer;
  if (LEADERS.includes(cls)) return SEQ.gymLeader;
  if (ELITE_FOUR.includes(cls)) return SEQ.eliteFour;
  if (cls === 'TRAINER_CLASS_CHAMPION_CYNTHIA') return SEQ.champion;
  if (cls === 'TRAINER_CLASS_RIVAL') return SEQ.rival;
  if (FRONTIER_BRAINS.includes(cls)) return SEQ.frontierBrain;
  return SEQ.trainer;
}

/** The victory music (a decomp sequence number; HeartGold's: a sequence id): VICTORY_WILD_POKEMON, or by the trainer's class. */
export function victoryBgm(setup: BattleSetup, registries: Registries, zone?: Id): BattleMusic {
  const hg = heartgold(setup, registries, zone);
  if (hg) return heartgoldVictoryBgm(hg, setup, registries);
  const cls = enemyClass(setup, registries);
  if (cls === null) return VICTORY.wild;
  if (LEADERS.includes(cls)) return VICTORY.gymLeader;
  if (FRONTIER_BRAINS.includes(cls)) return VICTORY.frontierBrain;
  if (cls === 'TRAINER_CLASS_CHAMPION_CYNTHIA') return VICTORY.champion;
  if (COMMANDERS.includes(cls) || GRUNTS.includes(cls)) return VICTORY.galactic;
  if (cls === 'TRAINER_CLASS_GALACTIC_BOSS') return VICTORY.cyrus;
  if (ELITE_FOUR.includes(cls)) return VICTORY.eliteFour;
  return VICTORY.trainer;
}

/** decomp SEQ_SE_DP_HINSI: the low-HP beep. */
export const SEQ_SE_DP_HINSI = 1796;

/**
 * HealthBar_Color(cur, max, 48) == BARCOLOR_RED: 1–9 of the gauge's 48 pixels (not at full HP).
 */
export function redHp(hp: number, maxHp: number): boolean {
  if (hp === maxHp || hp <= 0) return false;
  const pixels = Math.max(1, Math.floor((hp * 48) / maxHp));
  return pixels * 256 <= Math.floor((48 * 256) / 5);
}
