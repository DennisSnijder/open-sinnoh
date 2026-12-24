/** What Pickup and Honey Gather find after a won battle (decomp BtlCmd_GenerateEndOfBattleItem, res/battle pickup tables). */

/** The common finds: a level's window starts one item further for every 10 levels. */
const COMMON = [
  'POTION', 'ANTIDOTE', 'SUPER_POTION', 'GREAT_BALL', 'REPEL', 'ESCAPE_ROPE', 'FULL_HEAL', 'HYPER_POTION', 'ULTRA_BALL',
  'REVIVE', 'RARE_CANDY', 'DUSK_STONE', 'SHINY_STONE', 'DAWN_STONE', 'FULL_RESTORE', 'MAX_REVIVE', 'PP_UP', 'MAX_ELIXIR',
];
const RARE = ['HYPER_POTION', 'NUGGET', 'KINGS_ROCK', 'FULL_RESTORE', 'ETHER', 'WHITE_HERB', 'TM44', 'ELIXIR', 'TM01', 'LEFTOVERS', 'TM26'];
/** Percent, cumulative: the window's nine common finds; its two rare ones share the last 2%. */
const COMMON_RATE = [30, 40, 50, 60, 70, 80, 90, 94, 98];

/** The item a Pokémon holding nothing finds, by its local name, or null. Draws only for the two abilities. */
export function foundItem(ability: string | null, level: number, rand16: () => number): string | null {
  const tier = Math.floor((level - 1) / 10);
  if (ability === 'ABILITY_PICKUP' && rand16() % 10 === 0) {
    const roll = rand16() % 100;
    const common = COMMON_RATE.findIndex((rate) => rate > roll);
    return `ITEM_${common >= 0 ? COMMON[tier + common] : RARE[tier + 99 - roll]}`;
  }
  if (ability === 'ABILITY_HONEY_GATHER' && rand16() % 100 < 5 * (tier + 1)) return 'ITEM_HONEY';
  return null;
}
