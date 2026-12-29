import { markSeen, type Battle, type BattleSetup, type GameState } from '@opensinnoh/contracts';

/**
 * What the Pokédex takes from the battlers on screen (decomp BattleSystem_DexFlagSeen), each with its form and gender: the
 * foes are seen, and beside a partner everyone is, the partner's too; none of it in the Frontier. A Burmy on the
 * player's side is caught, there too: the Pokédex so has every cloak one was sent out in.
 */
export function flagSeen(state: Pick<GameState, 'pokedex'>, { topology, frontier }: BattleSetup, onScreen: ReturnType<Battle['onScreen']>): void {
  for (const { side, species, form, gender } of onScreen) {
    const burmy = side !== 'enemy' && species.endsWith(':SPECIES_BURMY');
    if (burmy || (!frontier && (side === 'enemy' || topology === 'ai-partner'))) markSeen(state, species, { form, gender });
    if (burmy && !state.pokedex.caught.includes(species)) state.pokedex.caught.push(species);
  }
}
