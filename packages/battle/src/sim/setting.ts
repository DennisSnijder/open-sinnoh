/** Where and how a sim battle is fought, for the moves that ask (`simData().createBattle` sets it). */
import type { Battle } from '@pkmn/sim';

export interface BattleSetting {
  /** Against wild Pokémon (decomp: no BATTLE_TYPE_TRAINER). */
  wild: boolean;
  /** The terrain by its decomp name (`GRASS`), null when the packs have none. */
  terrain: string | null;
  /** In the Battle Frontier (decomp BATTLE_TYPE_FRONTIER). */
  frontier: boolean;
}

export const settings = new WeakMap<Battle, BattleSetting>();

export function setting(battle: Battle): BattleSetting {
  const s = settings.get(battle);
  if (!s) throw new Error('battle: a sim battle without its setting');
  return s;
}
