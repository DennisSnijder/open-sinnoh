/**
 * The start menu's objective table for Platinum (contracts `ObjectiveTables`; an OpenSinnoh addition). The texts are
 * our own words (own-words/, `OpenSinnoh_Objective_<step>`); the checks name the decomp's flags, vars and badges that mark each story beat (the story checkpoints
 * in docs/research/story-cp5-19.md and story-cp20-24.md). A step is done when any of its checks holds: each step also
 * lists a later beat the story cannot reach without it (the next badge, or the Champion's clear), so a marker that is
 * skipped or reset later never brings an old step back. Only markers the story sets once and never clears are used.
 * A step can always be done now: what bars the way (a closed Gym, a blocked road) is a step of its own before it.
 * It names only what the game has told the player by then, in its own direction: where the story speaks at the Gym's
 * door (Veilstone, Pastoria, Canalave), the step after the badge only leads outside.
 */
import { asId } from '@opensinnoh/core';
import type { ObjectiveCheck, ObjectiveTables } from '@opensinnoh/contracts';
import type { OwnWords } from './own-words/index.ts';

type Check = `FLAG_${string}` | `VAR_${string} ${number}` | `BADGE_${string}`;

type Step = { [K in keyof OwnWords]: K extends `OpenSinnoh_Objective_${infer Name}` ? Name : never }[keyof OwnWords];

/**
 * [text id suffix, checks, the town or city the step leads to (a Town Map fly location's MAP_HEADER_ name,
 * where one is clear)]: in story order.
 */
const STEPS: [Step, Check[], string?][] = [
  // The opening (Twinleaf, Route 201, Lake Verity, Sandgem).
  ['Downstairs', ['VAR_PLAYER_HOUSE_RIVAL_STATE 1', 'FLAG_RIVAL_LEFT_HOME', 'VAR_PLAYER_STARTER 1'], 'TWINLEAF_TOWN'],
  ['BarryOutside', ['VAR_TWINLEAF_TOWN_RIVAL_TRIGGER_STATE 1', 'FLAG_RIVAL_LEFT_HOME', 'VAR_PLAYER_STARTER 1'], 'TWINLEAF_TOWN'],
  ['VisitBarry', ['FLAG_RIVAL_LEFT_HOME', 'VAR_PLAYER_STARTER 1'], 'TWINLEAF_TOWN'],
  ['Route201', ['VAR_FOLLOWER_RIVAL_STATE 1', 'VAR_PLAYER_STARTER 1']],
  ['Starter', ['VAR_PLAYER_STARTER 1']],
  ['HomeToMom', ['VAR_PLAYER_HOUSE_STATE 4', 'FLAG_HAS_POKEDEX'], 'TWINLEAF_TOWN'],
  ['ThankRowan', ['VAR_FOLLOWER_RIVAL_STATE 3', 'FLAG_HAS_POKEDEX'], 'SANDGEM_TOWN'],
  ['LakeVerity', ['VAR_VISITED_LAKE_VERITY_WITH_RIVAL 1', 'FLAG_HAS_POKEDEX']],
  ['RowanLab', ['FLAG_HAS_POKEDEX'], 'SANDGEM_TOWN'],
  ['MomParcel', ['FLAG_RECEIVED_PARCEL', 'BADGE_ID_COAL'], 'TWINLEAF_TOWN'],
  ['Parcel', ['VAR_JUBILIFE_CITY_STATE 1', 'BADGE_ID_COAL'], 'JUBILIFE_CITY'],
  ['School', ['FLAG_TALKED_TO_TRAINERS_SCHOOL_RIVAL', 'BADGE_ID_COAL'], 'JUBILIFE_CITY'],
  // The Pokétch's maker stops the player outside the school: until then only the rival's word is known.
  ['OreburghNext', ['VAR_POKETCH_CAMPAIGN_STATE 2', 'FLAG_RECEIVED_POKETCH', 'BADGE_ID_COAL'], 'OREBURGH_CITY'],
  ['Poketch', ['FLAG_RECEIVED_POKETCH', 'BADGE_ID_COAL'], 'JUBILIFE_CITY'],
  // Coal Badge.
  ['Oreburgh', ['FLAG_FIRST_ARRIVAL_OREBURGH_CITY', 'BADGE_ID_COAL'], 'OREBURGH_CITY'],
  ['OreburghGym', ['FLAG_TALKED_TO_OREBURGH_CITY_RIVAL', 'FLAG_ROARK_RETURNED_TO_OREBURGH_GYM', 'BADGE_ID_COAL'], 'OREBURGH_CITY'],
  ['RoarkMine', ['FLAG_ROARK_RETURNED_TO_OREBURGH_GYM', 'BADGE_ID_COAL'], 'OREBURGH_CITY'],
  ['Roark', ['BADGE_ID_COAL'], 'OREBURGH_CITY'],
  // Forest Badge.
  ['OreburghOutside', ['VAR_OREBURGH_CITY_STATE 3', 'BADGE_ID_FOREST'], 'JUBILIFE_CITY'],
  ['EternaGym', ['VAR_VALLEY_WINDWORKS_STATE 1', 'FLAG_OBTAINED_FLOAROMA_MEADOW_WORKS_KEY', 'BADGE_ID_FOREST'], 'ETERNA_CITY'],
  ['WindworksPapa', ['FLAG_HIDE_VALLEY_WINDWORKS_OUTSIDE_GRUNT_M', 'FLAG_OBTAINED_FLOAROMA_MEADOW_WORKS_KEY', 'VAR_VALLEY_WINDWORKS_STATE 2', 'BADGE_ID_FOREST']],
  ['WorksKey', ['FLAG_OBTAINED_FLOAROMA_MEADOW_WORKS_KEY', 'VAR_VALLEY_WINDWORKS_STATE 2', 'BADGE_ID_FOREST'], 'FLOAROMA_TOWN'],
  ['Windworks', ['VAR_VALLEY_WINDWORKS_STATE 2', 'BADGE_ID_FOREST']],
  ['Eterna', ['FLAG_FIRST_ARRIVAL_ETERNA_CITY', 'BADGE_ID_FOREST'], 'ETERNA_CITY'],
  ['Gardenia', ['BADGE_ID_FOREST'], 'ETERNA_CITY'],
  // Relic Badge.
  ['EternaBuilding', ['FLAG_TEAM_GALACTIC_LEFT_ETERNA_BUILDING', 'BADGE_ID_RELIC'], 'ETERNA_CITY'],
  ['Bicycle', ['FLAG_RECEIVED_BICYCLE', 'BADGE_ID_RELIC'], 'ETERNA_CITY'],
  // Both ways out of Eterna stay blocked until the man has given the Explorer Kit.
  ['ExplorerKit', ['FLAG_RECEIVED_EXPLORER_KIT', 'BADGE_ID_RELIC'], 'ETERNA_CITY'],
  ['Hearthome', ['FLAG_FIRST_ARRIVAL_HEARTHOME_CITY', 'BADGE_ID_RELIC'], 'HEARTHOME_CITY'],
  // Her Gym's guide lets nobody in until she has been spoken to at the Contest Hall.
  ['ContestHall', ['FLAG_HIDE_HEARTHOME_CITY_GYM_GUIDE', 'BADGE_ID_RELIC'], 'HEARTHOME_CITY'],
  ['Fantina', ['BADGE_ID_RELIC'], 'HEARTHOME_CITY'],
  // Cobble Badge.
  ['Veilstone', ['FLAG_FIRST_ARRIVAL_VEILSTONE_CITY', 'BADGE_ID_COBBLE'], 'VEILSTONE_CITY'],
  ['Maylene', ['BADGE_ID_COBBLE'], 'VEILSTONE_CITY'],
  // Fen Badge.
  ['VeilstoneOutside', ['VAR_VEILSTONE_CITY_COUNTERPART_NEEDS_HELP_STATE 2', 'VAR_PASTORIA_CITY_STATE 1', 'BADGE_ID_FEN'], 'VEILSTONE_CITY'],
  ['Warehouse', ['VAR_PASTORIA_CITY_STATE 1', 'BADGE_ID_FEN'], 'VEILSTONE_CITY'],
  ['Pastoria', ['FLAG_FIRST_ARRIVAL_PASTORIA_CITY', 'VAR_PASTORIA_CITY_STATE 2', 'BADGE_ID_FEN'], 'PASTORIA_CITY'],
  ['Wake', ['BADGE_ID_FEN'], 'PASTORIA_CITY'],
  // Mine Badge.
  ['PastoriaOutside', ['VAR_PASTORIA_CITY_STATE 4', 'BADGE_ID_MINE'], 'PASTORIA_CITY'],
  ['GreatMarsh', ['VAR_PASTORIA_CITY_STATE 5', 'BADGE_ID_MINE'], 'PASTORIA_CITY'],
  // He is met twice on Route 213 before anyone can tell where he goes.
  ['GruntEscape', ['FLAG_ROUTE_213_GRUNT_M_LEFT', 'VAR_PASTORIA_CITY_STATE 6', 'BADGE_ID_MINE']],
  ['GruntChase', ['VAR_PASTORIA_CITY_STATE 6', 'BADGE_ID_MINE']],
  ['Psyduck', ['FLAG_USED_SECRETPOTION', 'BADGE_ID_MINE']],
  ['OldCharm', ['FLAG_DELIVERED_OLD_CHARM', 'BADGE_ID_MINE'], 'CELESTIC_TOWN'],
  ['Celestic', ['VAR_CELESTIC_TOWN_STATE 1', 'BADGE_ID_MINE'], 'CELESTIC_TOWN'],
  ['Canalave', ['FLAG_FIRST_ARRIVAL_CANALAVE_CITY', 'BADGE_ID_MINE'], 'CANALAVE_CITY'],
  ['Byron', ['BADGE_ID_MINE'], 'CANALAVE_CITY'],
  // Icicle Badge.
  ['CanalaveOutside', ['VAR_CANALAVE_LIBRARY_STATE 1', 'BADGE_ID_ICICLE'], 'CANALAVE_CITY'],
  // The rival lets nobody into the library without Strength, which Riley gives on Iron Island.
  ['IronIsland', ['FLAG_HIDE_IRON_ISLAND_RILEY', 'VAR_CANALAVE_LIBRARY_STATE 2', 'BADGE_ID_ICICLE'], 'CANALAVE_CITY'],
  ['Library', ['VAR_CANALAVE_LIBRARY_STATE 2', 'BADGE_ID_ICICLE'], 'CANALAVE_CITY'],
  ['LakeValor', ['FLAG_DEFEATED_COMMANDER_SATURN_VALOR_CAVERN', 'BADGE_ID_ICICLE']],
  ['VerityRescue', ['FLAG_TEAM_GALACTIC_LEFT_LAKE_VERITY', 'BADGE_ID_ICICLE']],
  ['Snowpoint', ['FLAG_FIRST_ARRIVAL_SNOWPOINT_CITY', 'BADGE_ID_ICICLE'], 'SNOWPOINT_CITY'],
  ['Candice', ['BADGE_ID_ICICLE'], 'SNOWPOINT_CITY'],
  // Beacon Badge.
  ['LakeAcuity', ['VAR_LAKE_ACUITY_STATE 2', 'BADGE_ID_BEACON']],
  ['GalacticHq', ['FLAG_FREED_GALACTIC_HQ_POKEMON', 'BADGE_ID_BEACON'], 'VEILSTONE_CITY'],
  ['SpearPillar', ['VAR_SPEAR_PILLAR_STATE 3', 'BADGE_ID_BEACON']],
  ['DistortionWorld', ['VAR_DISTORTION_WORLD_PROGRESS 10', 'VAR_EXITED_DISTORTION_WORLD_STATE 1', 'BADGE_ID_BEACON']],
  ['Giratina', ['VAR_EXITED_DISTORTION_WORLD_STATE 1', 'BADGE_ID_BEACON']],
  ['RowanReturn', ['VAR_SANDGEM_TOWN_LAB_STATE 3', 'BADGE_ID_BEACON'], 'SANDGEM_TOWN'],
  ['Sunyshore', ['FLAG_FIRST_ARRIVAL_SUNYSHORE_CITY', 'BADGE_ID_BEACON'], 'SUNYSHORE_CITY'],
  ['Lighthouse', ['FLAG_VOLKNER_RETURNED_TO_GYM', 'BADGE_ID_BEACON'], 'SUNYSHORE_CITY'],
  ['Volkner', ['BADGE_ID_BEACON'], 'SUNYSHORE_CITY'],
  // The Pokémon League.
  ['VictoryRoad', ['FLAG_FIRST_ARRIVAL_VICTORY_ROAD', 'FLAG_GAME_COMPLETED']],
  ['League', ['FLAG_FIRST_ARRIVAL_POKEMON_LEAGUE', 'FLAG_GAME_COMPLETED'], 'POKEMON_LEAGUE'],
  ['Aaron', ['FLAG_DEFEATED_AARON', 'FLAG_GAME_COMPLETED'], 'POKEMON_LEAGUE'],
  ['Bertha', ['FLAG_DEFEATED_BERTHA', 'FLAG_GAME_COMPLETED'], 'POKEMON_LEAGUE'],
  ['Flint', ['FLAG_DEFEATED_FLINT', 'FLAG_GAME_COMPLETED'], 'POKEMON_LEAGUE'],
  ['Lucian', ['FLAG_DEFEATED_LUCIAN', 'FLAG_GAME_COMPLETED'], 'POKEMON_LEAGUE'],
  ['Cynthia', ['FLAG_GAME_COMPLETED'], 'POKEMON_LEAGUE'],
  // The post-game: the Battle Zone, the National Pokédex (Route 225's blockade goes once both are done), Stark Mountain.
  ['BattleZone', ['FLAG_SAILED_TO_BATTLE_ZONE'], 'SNOWPOINT_CITY'],
  ['FightArea', ['VAR_FIGHT_AREA_STATE 2'], 'FIGHT_AREA'],
  ['NationalDex', ['FLAG_HIDE_FIGHT_AREA_BLOCKADE'], 'SANDGEM_TOWN'],
  ['StarkMountain', ['FLAG_FIRST_ARRIVAL_STARK_MOUNTAIN_INTERIOR', 'FLAG_ARRESTED_CHARON_STARK_MOUNTAIN']],
  ['StarkInside', ['FLAG_ARRESTED_CHARON_STARK_MOUNTAIN']],
  ['Buck', ['FLAG_TALKED_TO_BATTLEGROUND_BUCK'], 'SURVIVAL_AREA'],
  ['StarkDepths', ['FLAG_BATTLED_STARK_MOUNTAIN_ROOM_3_HEATRAN', 'FLAG_CAUGHT_HEATRAN']],
];

const textId = (name: Step) => `OpenSinnoh_Objective_${name}`;

const id = (name: string) => asId(`platinum:${name}`);

const check = (c: Check): ObjectiveCheck => {
  if (c.startsWith('BADGE_')) return { kind: 'badge', badge: id(c) };
  if (c.startsWith('FLAG_')) return { kind: 'flag', flag: id(c) };
  const [name, atLeast] = c.split(' ') as [string, string];
  return { kind: 'var', var: id(name), atLeast: Number(atLeast) };
};

/** The table (tests/integration/own-records.rom.test.ts: its flags, vars and zones are the game's, its towns the Town Map's). */
export const OBJECTIVES: ObjectiveTables = {
  title: id(textId('Title')),
  explore: id(textId('Explore')),
  steps: STEPS.map(([name, checks, to]) => ({ text: id(textId(name)), done: checks.map(check), ...(to ? { to: id(`MAP_HEADER_${to}`) } : {}) })),
};
