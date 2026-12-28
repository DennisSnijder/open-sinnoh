import type { Id } from '@opensinnoh/core';

/**
 * Platinum's places whose music changes once a flag is set: what Team Galactic held gets its own music back, Pal Park's
 * starts with its game (decomp system_flags.c SystemFlag_GetAltMusicForHeader). The table is code on the DS too; a mod's
 * zones have `Zone.altMusic`. `night`: the piece at night, when it has its own.
 * HeartGold's own table (sys_flags.c sMusicOverrideMap) gives the Radio Tower the Rockets' piece while they hold it.
 */
interface AltMusic {
  flag: string;
  day: string;
  night?: string;
  zones: string[];
}

/** By decomp name (zones without `MAP_HEADER_`, flags without `FLAG_ALT_MUSIC_`, pieces without `SEQ_`); the first set flag wins. */
const TABLE: AltMusic[] = [
  { flag: 'LAKE_VERITY', day: 'D_LAKE', zones: ['LAKE_VERITY'] },
  { flag: 'LAKE_VALOR', day: 'D_LAKE', zones: ['LAKE_VALOR_DRAINED'] },
  { flag: 'LAKE_VALOR', day: 'D_RYAYHY', zones: ['VALOR_CAVERN'] },
  { flag: 'LAKE_ACUITY', day: 'D_LAKE', zones: ['LAKE_ACUITY'] },
  { flag: 'VALLEY_WINDWORKS_BUILDING', day: 'ROAD_C_D', night: 'ROAD_C_N', zones: ['VALLEY_WINDWORKS_BUILDING'] },
  { flag: 'GALACTIC_ETERNA_BUILDING', day: 'CITY04_D', night: 'CITY04_N', zones: ['1F', '2F', '3F', '4F'].map((f) => `TEAM_GALACTIC_ETERNA_BUILDING_${f}`) },
  { flag: 'GALACTIC_HQ', day: 'CITY07_D', night: 'CITY07_N', zones: ['1F', '2F', '3F', '4F', 'B1F', 'B2F', 'CONTROL_ROOM', 'LABORATORY'].map((f) => `GALACTIC_HQ_${f}`) },
  { flag: 'GALACTIC_HQ_1F', day: 'D_AGITO', zones: ['GALACTIC_HQ_1F'] },
  { flag: 'FLOAROMA_MEADOW', day: 'TOWN03_D', night: 'TOWN03_N', zones: ['FLOAROMA_MEADOW'] },
  { flag: 'ROUTE_224', day: 'TOWN03_D', night: 'TOWN03_N', zones: ['ROUTE_224'] },
  { flag: 'ROWANS_LAB', day: 'OPENING2', zones: ['SANDGEM_TOWN_POKEMON_RESEARCH_LAB'] },
  { flag: 'PAL_PARK', day: 'D_SAFARI', zones: ['PAL_PARK'] },
  { flag: 'CHAMPION_ROOM', day: 'SILENCE_FIELD', zones: ['POKEMON_LEAGUE_CHAMPION_ROOM'] },
];

/** The table by zone, in ids. */
export const ALT_MUSIC: ReadonlyMap<Id, { flag: Id; day: Id; night: Id }[]> = (() => {
  const byZone = new Map<Id, { flag: Id; day: Id; night: Id }[]>();
  const id = (name: string) => `platinum:${name}` as Id;
  for (const { flag, day, night, zones } of TABLE) {
    const music = { flag: id(`FLAG_ALT_MUSIC_${flag}`), day: id(`SEQ_${day}`), night: id(`SEQ_${night ?? day}`) };
    for (const zone of zones) {
      const key = id(`MAP_HEADER_${zone}`);
      byZone.set(key, [...(byZone.get(key) ?? []), music]);
    }
  }
  for (const floor of ['1F', '2F', '3F', '4F', '5F', 'OBSERVATION_DECK', 'ELEVATOR'])
    byZone.set(`hgss:MAP_GOLDENROD_RADIO_TOWER_${floor}` as Id, [{ flag: 'hgss:FLAG_ROCKET_TAKEOVER_ACTIVE' as Id, day: 'hgss:SEQ_GS_SENKYO' as Id, night: 'hgss:SEQ_GS_SENKYO' as Id }]);
  return byZone;
})();
