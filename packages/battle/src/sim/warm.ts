/**
 * Warms the battle engine ahead of the first battle: builds the packs' dex (`simData`), looks through their battle texts
 * and, unless the browser has compiled the engine already (`compiled`), plays one throwaway turn, so its code is.
 * The throwaway battle has its own PRNG and touches no game state.
 */
import type { Registries, StubLog } from '@opensinnoh/contracts';
import { BattleText } from '../messages.ts';
import { simData } from './dex.ts';

const set = (species: string, ability: string) => ({
  name: species,
  species,
  item: '',
  ability,
  moves: ['tackle', 'growl'],
  nature: 'Hardy',
  gender: '',
  evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
  ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
  level: 50,
});

export function warmBattleEngine(reg: Registries, log: StubLog, compiled: boolean): void {
  const data = simData(reg, log);
  new BattleText(reg);
  if (compiled) return;
  const battle = data.createBattle('wild', 'singles', {});
  battle.setPlayer('p1', { name: 'p1', team: [set('Bidoof', 'Simple')] });
  battle.setPlayer('p2', { name: 'p2', team: [set('Starly', 'Keen Eye')] });
  battle.choose('p1', 'move 1');
  battle.choose('p2', 'move 1');
  if (battle.turn < 2) throw new Error(`battle warm-up: the turn did not run (turn ${battle.turn})`);
  battle.destroy();
}
