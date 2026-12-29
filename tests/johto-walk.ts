/** Johto's tiles as the expansion opens them, for the Johto ROM tests: where the player can walk or Surf (tests/region-walk.ts). */
import type { Registries } from '@opensinnoh/contracts';
import { regionWalk } from './region-walk.ts';

/** HeartGold's own people at the edges: the Cliff Edge Gate's workmen, the Battle Frontier's man and the port's sailor. */
export const JOHTO_EDGES = ['D48R0101_001', 'D48R0101_002', 'W40R0101_000', 'P01R0101_000'].map((l) => `hgss:scr_seq_${l}`);
const lighthouse = (tile: string) => `hgss:MAP_OLIVINE_LIGHTHOUSE_${tile}`;
const road = (tile: string) => `hgss:MAP_VICTORY_ROAD_${tile}`;
const ice = (tile: string) => `hgss:MAP_ICE_PATH_${tile}`;
/** Where a script drops the player a floor: off the Lighthouse, through the Ice Path's holes and off Victory Road's ledges. */
export const JOHTO_FALLS: Readonly<Record<string, string>> = {
  [lighthouse('4F|16|9')]: lighthouse('EXTERIOR|15|3'),
  [lighthouse('LIGHT_ROOM|8|4')]: lighthouse('1F|8|5'),
  [ice('B1F|11|10')]: ice('B2F|12|12'),
  [ice('B1F|10|18')]: ice('B2F|10|21'),
  [ice('B1F|18|7')]: ice('B2F|20|10'),
  [ice('B1F|19|19')]: ice('B2F|21|23'),
  [road('3F|55|42')]: road('2F|57|42'),
  [road('3F|26|38')]: road('2F|28|38'),
  [road('3F|29|44')]: road('2F|31|44'),
  [road('3F|20|18')]: road('2F|22|17'),
  [road('3F|56|28')]: road('2F|58|28'),
};

/**
 * An edge's tiles (`johto:Edge_*`, and `closed`: the labels of coord events that push the player back, and of people who stay
 * in the way) are walls. The search begins on New Bark's west road.
 */
export function johtoWalk(registries: Registries, closed: readonly string[] = [], falls: Readonly<Record<string, string>> = {}) {
  const shut = (label: string) => (label.startsWith('johto:Edge_') && !/Route30|MrPok/.test(label)) || closed.includes(label);
  return regionWalk(registries, { main: 'hgss:MAP_GOLDENROD', home: [468, 420], shut, falls });
}
