/**
 * The start menu's objective table for Platinum (contracts `ObjectiveTables`; an OpenSinnoh addition). The texts are
 * our own words; the checks name the decomp's flags, vars and badges that mark each story beat (the story checkpoints
 * in docs/research/story-cp5-19.md and story-cp20-24.md). A step is done when any of its checks holds: each step also
 * lists a later beat the story cannot reach without it (the next badge, or the Champion's clear), so a marker that is
 * skipped or reset later never brings an old step back. Only markers the story sets once and never clears are used.
 * A step can always be done now: what bars the way (a closed Gym, a blocked road) is a step of its own before it.
 * It names only what the game has told the player by then, in its own direction: where the story speaks at the Gym's
 * door (Veilstone, Pastoria, Canalave), the step after the badge only leads outside.
 */
import { asId, ENGLISH, forLanguage, GERMAN } from '@opensinnoh/core';
import type { ObjectiveCheck, ObjectiveTables } from '@opensinnoh/contracts';

type Check = `FLAG_${string}` | `VAR_${string} ${number}` | `BADGE_${string}`;

/**
 * [text id suffix, our words, checks, the town or city the step leads to (a Town Map fly location's MAP_HEADER_ name,
 * where one is clear)]: in story order.
 */
const STEPS: [string, string, Check[], string?][] = [
  // The opening (Twinleaf, Route 201, Lake Verity, Sandgem).
  ['Downstairs', 'Go downstairs.', ['VAR_PLAYER_HOUSE_RIVAL_STATE 1', 'FLAG_RIVAL_LEFT_HOME', 'VAR_PLAYER_STARTER 1'], 'TWINLEAF_TOWN'],
  ['BarryOutside', 'Meet {var 0} outside. He lives next door.', ['VAR_TWINLEAF_TOWN_RIVAL_TRIGGER_STATE 1', 'FLAG_RIVAL_LEFT_HOME', 'VAR_PLAYER_STARTER 1'], 'TWINLEAF_TOWN'],
  ['VisitBarry', 'Visit {var 0} in the house next door.', ['FLAG_RIVAL_LEFT_HOME', 'VAR_PLAYER_STARTER 1'], 'TWINLEAF_TOWN'],
  ['Route201', 'Catch up with {var 0} on Route 201.', ['VAR_FOLLOWER_RIVAL_STATE 1', 'VAR_PLAYER_STARTER 1']],
  ['Starter', "Choose a Pokémon from Professor Rowan's briefcase.", ['VAR_PLAYER_STARTER 1']],
  ['HomeToMom', 'Head home and tell Mom what happened.', ['VAR_PLAYER_HOUSE_STATE 4', 'FLAG_HAS_POKEDEX'], 'TWINLEAF_TOWN'],
  ['ThankRowan', 'Go to Sandgem Town and thank Professor Rowan.', ['VAR_FOLLOWER_RIVAL_STATE 3', 'FLAG_HAS_POKEDEX'], 'SANDGEM_TOWN'],
  ['LakeVerity', 'Go with {var 0} to Lake Verity.', ['VAR_VISITED_LAKE_VERITY_WITH_RIVAL 1', 'FLAG_HAS_POKEDEX']],
  ['RowanLab', "Visit Professor Rowan's lab in Sandgem Town.", ['FLAG_HAS_POKEDEX'], 'SANDGEM_TOWN'],
  ['MomParcel', 'Go home to Twinleaf Town and see Mom.', ['FLAG_RECEIVED_PARCEL', 'BADGE_ID_COAL'], 'TWINLEAF_TOWN'],
  ['Parcel', 'Deliver the Parcel to {var 0} in Jubilife City.', ['VAR_JUBILIFE_CITY_STATE 1', 'BADGE_ID_COAL'], 'JUBILIFE_CITY'],
  ['School', "Deliver the Parcel to {var 0} at the Trainers' School in Jubilife City.", ['FLAG_TALKED_TO_TRAINERS_SCHOOL_RIVAL', 'BADGE_ID_COAL'], 'JUBILIFE_CITY'],
  // The Pokétch's maker stops the player outside the school: until then only the rival's word is known.
  ['OreburghNext', 'Head east to Oreburgh City.', ['VAR_POKETCH_CAMPAIGN_STATE 2', 'FLAG_RECEIVED_POKETCH', 'BADGE_ID_COAL'], 'OREBURGH_CITY'],
  ['Poketch', "Trade three clowns' Coupons for a Pokétch in Jubilife City.", ['FLAG_RECEIVED_POKETCH', 'BADGE_ID_COAL'], 'JUBILIFE_CITY'],
  // Coal Badge.
  ['Oreburgh', 'Head east to Oreburgh City.', ['FLAG_FIRST_ARRIVAL_OREBURGH_CITY', 'BADGE_ID_COAL'], 'OREBURGH_CITY'],
  ['OreburghGym', 'Visit the Gym in Oreburgh City.', ['FLAG_TALKED_TO_OREBURGH_CITY_RIVAL', 'FLAG_ROARK_RETURNED_TO_OREBURGH_GYM', 'BADGE_ID_COAL'], 'OREBURGH_CITY'],
  ['RoarkMine', 'Find the Gym Leader in the Oreburgh Mine.', ['FLAG_ROARK_RETURNED_TO_OREBURGH_GYM', 'BADGE_ID_COAL'], 'OREBURGH_CITY'],
  ['Roark', 'Beat Roark at the Oreburgh Gym.', ['BADGE_ID_COAL'], 'OREBURGH_CITY'],
  // Forest Badge.
  ['OreburghOutside', 'Head back west to Jubilife City.', ['VAR_OREBURGH_CITY_STATE 3', 'BADGE_ID_FOREST'], 'JUBILIFE_CITY'],
  ['EternaGym', 'Head for the Gym in Eterna City.', ['VAR_VALLEY_WINDWORKS_STATE 1', 'FLAG_OBTAINED_FLOAROMA_MEADOW_WORKS_KEY', 'BADGE_ID_FOREST'], 'ETERNA_CITY'],
  ['WindworksPapa', "Find the little girl's papa at the Valley Windworks.", ['FLAG_HIDE_VALLEY_WINDWORKS_OUTSIDE_GRUNT_M', 'FLAG_OBTAINED_FLOAROMA_MEADOW_WORKS_KEY', 'VAR_VALLEY_WINDWORKS_STATE 2', 'BADGE_ID_FOREST']],
  ['WorksKey', 'Get the Works Key from the Grunts in Floaroma Meadow.', ['FLAG_OBTAINED_FLOAROMA_MEADOW_WORKS_KEY', 'VAR_VALLEY_WINDWORKS_STATE 2', 'BADGE_ID_FOREST'], 'FLOAROMA_TOWN'],
  ['Windworks', 'Free the Valley Windworks from Team Galactic.', ['VAR_VALLEY_WINDWORKS_STATE 2', 'BADGE_ID_FOREST']],
  ['Eterna', 'Go through Eterna Forest to Eterna City.', ['FLAG_FIRST_ARRIVAL_ETERNA_CITY', 'BADGE_ID_FOREST'], 'ETERNA_CITY'],
  ['Gardenia', 'Beat Gardenia at the Eterna Gym.', ['BADGE_ID_FOREST'], 'ETERNA_CITY'],
  // Relic Badge.
  ['EternaBuilding', 'Stop Team Galactic at their building in Eterna City.', ['FLAG_TEAM_GALACTIC_LEFT_ETERNA_BUILDING', 'BADGE_ID_RELIC'], 'ETERNA_CITY'],
  ['Bicycle', "Get a Bicycle at Eterna City's Cycle Shop.", ['FLAG_RECEIVED_BICYCLE', 'BADGE_ID_RELIC'], 'ETERNA_CITY'],
  // Both ways out of Eterna stay blocked until the man has given the Explorer Kit.
  ['ExplorerKit', 'Visit the man next door to the Pokémon Center in Eterna City.', ['FLAG_RECEIVED_EXPLORER_KIT', 'BADGE_ID_RELIC'], 'ETERNA_CITY'],
  ['Hearthome', 'Head south to Hearthome City.', ['FLAG_FIRST_ARRIVAL_HEARTHOME_CITY', 'BADGE_ID_RELIC'], 'HEARTHOME_CITY'],
  // Her Gym's guide lets nobody in until she has been spoken to at the Contest Hall.
  ['ContestHall', 'Find Fantina at the Contest Hall in Hearthome City.', ['FLAG_HIDE_HEARTHOME_CITY_GYM_GUIDE', 'BADGE_ID_RELIC'], 'HEARTHOME_CITY'],
  ['Fantina', 'Beat Fantina at the Hearthome Gym.', ['BADGE_ID_RELIC'], 'HEARTHOME_CITY'],
  // Cobble Badge.
  ['Veilstone', 'Head east through Solaceon Town to Veilstone City.', ['FLAG_FIRST_ARRIVAL_VEILSTONE_CITY', 'BADGE_ID_COBBLE'], 'VEILSTONE_CITY'],
  ['Maylene', 'Beat Maylene at the Veilstone Gym.', ['BADGE_ID_COBBLE'], 'VEILSTONE_CITY'],
  // Fen Badge.
  ['VeilstoneOutside', 'Leave the Veilstone Gym.', ['VAR_VEILSTONE_CITY_COUNTERPART_NEEDS_HELP_STATE 2', 'VAR_PASTORIA_CITY_STATE 1', 'BADGE_ID_FEN'], 'VEILSTONE_CITY'],
  ['Warehouse', 'Take the Pokédex back from Team Galactic at the Veilstone warehouses.', ['VAR_PASTORIA_CITY_STATE 1', 'BADGE_ID_FEN'], 'VEILSTONE_CITY'],
  ['Pastoria', 'Head south to Pastoria City.', ['FLAG_FIRST_ARRIVAL_PASTORIA_CITY', 'VAR_PASTORIA_CITY_STATE 2', 'BADGE_ID_FEN'], 'PASTORIA_CITY'],
  ['Wake', 'Beat Crasher Wake at the Pastoria Gym.', ['BADGE_ID_FEN'], 'PASTORIA_CITY'],
  // Mine Badge.
  ['PastoriaOutside', 'Leave the Pastoria Gym.', ['VAR_PASTORIA_CITY_STATE 4', 'BADGE_ID_MINE'], 'PASTORIA_CITY'],
  ['GreatMarsh', 'Stop the Team Galactic Grunt at the Great Marsh.', ['VAR_PASTORIA_CITY_STATE 5', 'BADGE_ID_MINE'], 'PASTORIA_CITY'],
  // He is met twice on Route 213 before anyone can tell where he goes.
  ['GruntEscape', 'Go after the Team Galactic Grunt.', ['FLAG_ROUTE_213_GRUNT_M_LEFT', 'VAR_PASTORIA_CITY_STATE 6', 'BADGE_ID_MINE']],
  ['GruntChase', 'Follow the Team Galactic Grunt to Valor Lakefront.', ['VAR_PASTORIA_CITY_STATE 6', 'BADGE_ID_MINE']],
  ['Psyduck', 'Use the SecretPotion on the Psyduck on Route 210.', ['FLAG_USED_SECRETPOTION', 'BADGE_ID_MINE']],
  ['OldCharm', 'Take the Old Charm to Celestic Town.', ['FLAG_DELIVERED_OLD_CHARM', 'BADGE_ID_MINE'], 'CELESTIC_TOWN'],
  ['Celestic', 'Look around inside the ruins in Celestic Town.', ['VAR_CELESTIC_TOWN_STATE 1', 'BADGE_ID_MINE'], 'CELESTIC_TOWN'],
  ['Canalave', 'Surf west from Jubilife City to Canalave City.', ['FLAG_FIRST_ARRIVAL_CANALAVE_CITY', 'BADGE_ID_MINE'], 'CANALAVE_CITY'],
  ['Byron', 'Beat Byron at the Canalave Gym.', ['BADGE_ID_MINE'], 'CANALAVE_CITY'],
  // Icicle Badge.
  ['CanalaveOutside', 'Leave the Canalave Gym.', ['VAR_CANALAVE_LIBRARY_STATE 1', 'BADGE_ID_ICICLE'], 'CANALAVE_CITY'],
  // The rival lets nobody into the library without Strength, which Riley gives on Iron Island.
  ['IronIsland', 'Take the boat from Canalave City to Iron Island and get HM04.', ['FLAG_HIDE_IRON_ISLAND_RILEY', 'VAR_CANALAVE_LIBRARY_STATE 2', 'BADGE_ID_ICICLE'], 'CANALAVE_CITY'],
  ['Library', 'Go with {var 0} to the Canalave Library.', ['VAR_CANALAVE_LIBRARY_STATE 2', 'BADGE_ID_ICICLE'], 'CANALAVE_CITY'],
  ['LakeValor', 'Find out what happened at Lake Valor.', ['FLAG_DEFEATED_COMMANDER_SATURN_VALOR_CAVERN', 'BADGE_ID_ICICLE']],
  ['VerityRescue', 'Hurry to Lake Verity.', ['FLAG_TEAM_GALACTIC_LEFT_LAKE_VERITY', 'BADGE_ID_ICICLE']],
  ['Snowpoint', 'Head through Mt. Coronet for Lake Acuity, by Snowpoint City.', ['FLAG_FIRST_ARRIVAL_SNOWPOINT_CITY', 'BADGE_ID_ICICLE'], 'SNOWPOINT_CITY'],
  ['Candice', 'Beat Candice at the Snowpoint Gym.', ['BADGE_ID_ICICLE'], 'SNOWPOINT_CITY'],
  // Beacon Badge.
  ['LakeAcuity', 'Go to Lake Acuity.', ['VAR_LAKE_ACUITY_STATE 2', 'BADGE_ID_BEACON']],
  ['GalacticHq', "Break into Team Galactic's HQ in Veilstone City.", ['FLAG_FREED_GALACTIC_HQ_POKEMON', 'BADGE_ID_BEACON'], 'VEILSTONE_CITY'],
  ['SpearPillar', 'Climb to the peak of Mt. Coronet and stop Cyrus.', ['VAR_SPEAR_PILLAR_STATE 3', 'BADGE_ID_BEACON']],
  ['DistortionWorld', 'Go after Cyrus and stop him.', ['VAR_DISTORTION_WORLD_PROGRESS 10', 'VAR_EXITED_DISTORTION_WORLD_STATE 1', 'BADGE_ID_BEACON']],
  ['Giratina', 'Go on to Giratina.', ['VAR_EXITED_DISTORTION_WORLD_STATE 1', 'BADGE_ID_BEACON']],
  ['RowanReturn', "Visit Professor Rowan's lab in Sandgem Town.", ['VAR_SANDGEM_TOWN_LAB_STATE 3', 'BADGE_ID_BEACON'], 'SANDGEM_TOWN'],
  ['Sunyshore', 'Head east to Sunyshore City.', ['FLAG_FIRST_ARRIVAL_SUNYSHORE_CITY', 'BADGE_ID_BEACON'], 'SUNYSHORE_CITY'],
  ['Lighthouse', 'Find Volkner at the Vista Lighthouse.', ['FLAG_VOLKNER_RETURNED_TO_GYM', 'BADGE_ID_BEACON'], 'SUNYSHORE_CITY'],
  ['Volkner', 'Beat Volkner at the Sunyshore Gym.', ['BADGE_ID_BEACON'], 'SUNYSHORE_CITY'],
  // The Pokémon League.
  ['VictoryRoad', 'Head north from Sunyshore City to Victory Road.', ['FLAG_FIRST_ARRIVAL_VICTORY_ROAD', 'FLAG_GAME_COMPLETED']],
  ['League', 'Make it through Victory Road to the Pokémon League.', ['FLAG_FIRST_ARRIVAL_POKEMON_LEAGUE', 'FLAG_GAME_COMPLETED'], 'POKEMON_LEAGUE'],
  ['Aaron', 'Take on the Elite Four.', ['FLAG_DEFEATED_AARON', 'FLAG_GAME_COMPLETED'], 'POKEMON_LEAGUE'],
  ['Bertha', 'Beat the second of the Elite Four.', ['FLAG_DEFEATED_BERTHA', 'FLAG_GAME_COMPLETED'], 'POKEMON_LEAGUE'],
  ['Flint', 'Beat the third of the Elite Four.', ['FLAG_DEFEATED_FLINT', 'FLAG_GAME_COMPLETED'], 'POKEMON_LEAGUE'],
  ['Lucian', 'Beat the last of the Elite Four.', ['FLAG_DEFEATED_LUCIAN', 'FLAG_GAME_COMPLETED'], 'POKEMON_LEAGUE'],
  ['Cynthia', 'Beat the Champion.', ['FLAG_GAME_COMPLETED'], 'POKEMON_LEAGUE'],
  // The post-game: the Battle Zone, the National Pokédex (Route 225's blockade goes once both are done), Stark Mountain.
  ['BattleZone', 'Board the ship in Snowpoint City.', ['FLAG_SAILED_TO_BATTLE_ZONE'], 'SNOWPOINT_CITY'],
  ['FightArea', 'Meet {var 0} in the Fight Area.', ['VAR_FIGHT_AREA_STATE 2'], 'FIGHT_AREA'],
  ['NationalDex', 'See every Pokémon in the Sinnoh Pokédex, then visit Professor Rowan.', ['FLAG_HIDE_FIGHT_AREA_BLOCKADE'], 'SANDGEM_TOWN'],
  ['StarkMountain', 'Head north from the Fight Area to Stark Mountain.', ['FLAG_FIRST_ARRIVAL_STARK_MOUNTAIN_INTERIOR', 'FLAG_ARRESTED_CHARON_STARK_MOUNTAIN']],
  ['StarkInside', 'Stop Team Galactic inside Stark Mountain.', ['FLAG_ARRESTED_CHARON_STARK_MOUNTAIN']],
  ['Buck', 'Visit Buck at his place in the Survival Area.', ['FLAG_TALKED_TO_BATTLEGROUND_BUCK'], 'SURVIVAL_AREA'],
  ['StarkDepths', 'Return to the depths of Stark Mountain.', ['FLAG_BATTLED_STARK_MOUNTAIN_ROOM_3_HEATRAN', 'FLAG_CAUGHT_HEATRAN']],
];

const textId = (name: string) => `OpenSinnoh_Objective_${name}`;

/** The steps' words in German (our words; the names of places, people and items as the German game has them). */
const GERMAN_STEPS: Record<string, string> = {
  Downstairs: 'Geh nach unten.',
  BarryOutside: 'Triff {var 0} draußen. Er wohnt nebenan.',
  VisitBarry: 'Besuche {var 0} im Haus nebenan.',
  Route201: 'Folge {var 0} zur Route 201.',
  Starter: 'Wähle ein Pokémon aus Professor Eibes Koffer.',
  HomeToMom: 'Geh nach Hause und erzähl deiner Mutter, was passiert ist.',
  ThankRowan: 'Geh nach Sandgemme und bedanke dich bei Professor Eibe.',
  LakeVerity: 'Geh mit {var 0} zum See der Wahrheit.',
  RowanLab: 'Besuche Professor Eibes Labor in Sandgemme.',
  MomParcel: 'Geh zurück nach Zweiblattdorf zu deiner Mutter.',
  Parcel: 'Bring {var 0} das Paket nach Jubelstadt.',
  School: 'Bring {var 0} das Paket in die Trainerschule von Jubelstadt.',
  OreburghNext: 'Reise nach Osten bis Erzelingen.',
  Poketch: 'Tausche die Kupons der drei Clowns in Jubelstadt gegen einen Pokétch.',
  Oreburgh: 'Reise nach Osten bis Erzelingen.',
  OreburghGym: 'Besuche die Arena in Erzelingen.',
  RoarkMine: 'Such den Arenaleiter in der Erzelingen-Mine.',
  Roark: 'Besiege Veit in der Arena Erzelingen.',
  OreburghOutside: 'Geh zurück nach Westen bis Jubelstadt.',
  EternaGym: 'Mach dich auf den Weg zur Arena in Ewigenau.',
  WindworksPapa: 'Such den Papa des kleinen Mädchens im Windkraftwerk.',
  WorksKey: 'Hol den Schlüssel zum Windkraftwerk von den Rüpeln auf der Wiese bei Flori.',
  Windworks: 'Befreie das Windkraftwerk von Team Galaktik.',
  Eterna: 'Geh durch den Ewigwald nach Ewigenau.',
  Gardenia: 'Besiege Silvana in der Arena Ewigenau.',
  EternaBuilding: 'Halte Team Galaktik im Galaktik-Gebäude in Ewigenau auf.',
  Bicycle: 'Hol dir im Fahrradladen in Ewigenau ein Fahrrad.',
  ExplorerKit: 'Besuche in Ewigenau den Mann im Haus neben dem Pokémon-Center.',
  Hearthome: 'Reise nach Süden bis Herzhofen.',
  ContestHall: 'Such Lamina in der Wettbewerbshalle von Herzhofen.',
  Fantina: 'Besiege Lamina in der Arena Herzhofen.',
  Veilstone: 'Reise über Trostu nach Osten bis Schleiede.',
  Maylene: 'Besiege Hilda in der Arena Schleiede.',
  VeilstoneOutside: 'Verlass die Arena Schleiede.',
  Warehouse: 'Hol den Pokédex bei den Lagerhäusern in Schleiede von Team Galaktik zurück.',
  Pastoria: 'Reise nach Süden bis Weideburg.',
  Wake: 'Besiege Wellenbrecher Marinus in der Arena Weideburg.',
  PastoriaOutside: 'Verlass die Arena Weideburg.',
  GreatMarsh: 'Halte den Rüpel von Team Galaktik am Großmoor auf.',
  GruntEscape: 'Verfolge den Rüpel von Team Galaktik.',
  GruntChase: 'Folge dem Rüpel von Team Galaktik zum Kühnheitsufer.',
  Psyduck: 'Gib den Enton auf Route 210 den Geheimtrank.',
  OldCharm: 'Bring den Talisman nach Elyses.',
  Celestic: 'Sieh dich in den Ruinen von Elyses um.',
  Canalave: 'Surfe von Jubelstadt nach Westen bis Fleetburg.',
  Byron: 'Besiege Adam in der Arena Fleetburg.',
  CanalaveOutside: 'Verlass die Arena Fleetburg.',
  IronIsland: 'Fahr mit dem Schiff von Fleetburg zur Eiseninsel und hol dir VM04.',
  Library: 'Geh mit {var 0} in die Bibliothek von Fleetburg.',
  LakeValor: 'Finde heraus, was am See der Kühnheit geschehen ist.',
  VerityRescue: 'Eile zum See der Wahrheit.',
  Snowpoint: 'Reise über den Kraterberg zum See der Stärke bei Blizzach.',
  Candice: 'Besiege Frida in der Arena Blizzach.',
  LakeAcuity: 'Geh zum See der Stärke.',
  GalacticHq: 'Dring in die Galaktik-Zentrale in Schleiede ein.',
  SpearPillar: 'Erklimm den Gipfel des Kraterbergs und halte Zyrus auf.',
  DistortionWorld: 'Folge Zyrus und halte ihn auf.',
  Giratina: 'Geh weiter zu Giratina.',
  RowanReturn: 'Besuche Professor Eibes Labor in Sandgemme.',
  Sunyshore: 'Reise nach Osten bis Sonnewik.',
  Lighthouse: 'Such Volkner im Leuchtturm von Sonnewik.',
  Volkner: 'Besiege Volkner in der Arena Sonnewik.',
  VictoryRoad: 'Reise von Sonnewik nach Norden zur Siegesstraße.',
  League: 'Durchquere die Siegesstraße bis zur Pokémon Liga.',
  Aaron: 'Fordere die Top Vier heraus.',
  Bertha: 'Besiege den Zweiten der Top Vier.',
  Flint: 'Besiege den Dritten der Top Vier.',
  Lucian: 'Besiege den Letzten der Top Vier.',
  Cynthia: 'Besiege den Champ.',
  BattleZone: 'Geh in Blizzach an Bord des Schiffs.',
  FightArea: 'Triff {var 0} im Kampfareal.',
  NationalDex: 'Sieh alle Pokémon des Sinnoh-Pokédex und besuche dann Professor Eibe.',
  StarkMountain: 'Reise vom Kampfareal nach Norden zum Kahlberg.',
  StarkInside: 'Halte Team Galaktik im Kahlberg auf.',
  Buck: 'Besuche Avenaro bei sich im Überlebensareal.',
  StarkDepths: 'Kehre in die Tiefen des Kahlbergs zurück.',
};

const OWN_TEXTS: Record<number, { title: string; explore: string; option: string; optionDescription: string; step(name: string, english: string): string }> = {
  [ENGLISH]: {
    title: 'OBJECTIVE',
    explore: 'Explore Sinnoh.',
    option: 'OBJECTIVE',
    optionDescription: 'The START menu shows what to\ndo next in the story.',
    step: (_, english) => english,
  },
  [GERMAN]: {
    title: 'ZIEL',
    explore: 'Erkunde Sinnoh.',
    option: 'ZIEL',
    optionDescription: 'Das START-Menü zeigt, was in der\nGeschichte als Nächstes kommt.',
    step: (name) => {
      const words = GERMAN_STEPS[name];
      if (words === undefined) throw new Error(`objectives: no German words for step ${name}`);
      return words;
    },
  },
};

/** Our texts for the table and its option (text id without its namespace → words) in the game's language. */
export function objectiveTexts(language: number): Record<string, string> {
  const own = forLanguage(language, OWN_TEXTS);
  return {
    OpenSinnoh_Options_Objective: own.option,
    OpenSinnoh_Options_ObjectiveDescription: own.optionDescription,
    [textId('Title')]: own.title,
    [textId('Explore')]: own.explore,
    ...Object.fromEntries(STEPS.map(([name, words]) => [textId(name), own.step(name, words)])),
  };
}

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
  steps: STEPS.map(([name, , checks, to]) => ({ text: id(textId(name)), done: checks.map(check), ...(to ? { to: id(`MAP_HEADER_${to}`) } : {}) })),
};
