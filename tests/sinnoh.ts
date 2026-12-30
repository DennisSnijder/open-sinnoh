/** Sinnoh for the ROM tests that go to all of it. */
import type { Region } from './region-walk.ts';

const zones = (names: string) => names.split(' ').map((n) => `platinum:MAP_HEADER_${n}`);
const TURNBACK = [1, 2, 3].flatMap((pillar) => [1, 2, 3, 4, 5, 6].map((room) => `TURNBACK_CAVE_PILLAR_${pillar}_ROOM_${room}`));

/**
 * From the player's house in Twinleaf Town. Ships, lifts, bike ramps, dynamic doors and the story take the player to the
 * others. Left out: the Underground, the Distortion World, the League's rooms from the Champion's on (their scenes run into the
 * ending), which the random presses play in (random-frontier, random-apart); the wireless rooms, which nobody enters alone, and the
 * rooms of a contest or a challenge under way, reached from their desks; and what Platinum does not use.
 */
export const SINNOH: Region = {
  main: 'platinum:MAP_HEADER_TWINLEAF_TOWN',
  home: [116, 886],
  taken: zones([
    'HEARTHOME_CITY_SOUTHEAST_HOUSE_2F HEARTHOME_CITY_NORTHEAST_HOUSE_2F VISTA_LIGHTHOUSE GREAT_MARSH_1 GREAT_MARSH_5',
    'POKEMON_LEAGUE_AARON_ROOM POKEMON_LEAGUE_BERTHA_ROOM POKEMON_LEAGUE_FLINT_ROOM POKEMON_LEAGUE_LUCIAN_ROOM',
    'FIGHT_AREA PAL_PARK BATTLE_TOWER RESORT_AREA_RIBBON_SYNDICATE_2F ROUTE_227_HOUSE STARK_MOUNTAIN_OUTSIDE STARK_MOUNTAIN_ROOM_1 STARK_MOUNTAIN_ROOM_2 STARK_MOUNTAIN_ROOM_3',
    'IRON_ISLAND IRON_ISLAND_B2F_RIGHT_ROOM IRON_ISLAND_B2F_LEFT_ROOM RUIN_MANIAC_CAVE_SHORT RUIN_MANIAC_CAVE_LONG',
    'FULLMOON_ISLAND NEWMOON_ISLAND FLOWER_PARADISE HALL_OF_ORIGIN IRON_RUINS IRON_ISLAND_IRON_RUINS MT_CORONET_ICEBERG_RUINS ROCK_PEAK_RUINS ROUTE_228_ROCK_PEAK_RUINS',
    'SPEAR_PILLAR SPEAR_PILLAR_DISTORTED SPEAR_PILLAR_DIALGA LAKE_VERITY_LOW_WATER LAKE_VALOR_DRAINED LAKE_ACUITY_LOW_WATER',
    'TURNBACK_CAVE_PILLAR_ROOM TURNBACK_CAVE_GIRATINA_ROOM', ...TURNBACK,
  ].join(' ')),
};
