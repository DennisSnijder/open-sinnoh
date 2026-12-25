/** Roar's level roll (decomp BattleSystem_CanWhirlwind), in a wild battle: one draw, and only for a lower level. */
import { expect, it } from 'vitest';
import { simData } from './dex.ts';
import { FLED } from './flee.ts';
import { registries } from '../controller/parity-fixture.ts';
import { set } from './parity-fixture.ts';

const data = simData(registries, { stub() {} });
/** Roar at `level` against level 50 with `roll` for every draw: the draws made after the accuracy's, and whether it ended the battle. */
function roar(level: number, roll: number) {
  const sim = data.createBattle('wild', 'singles', { seed: 'sodium,00000000000000000000000000000000', strictChoices: true });
  sim.setPlayer('p1', { team: [{ ...set(['roar']), level }] });
  sim.setPlayer('p2', { team: [set(['splash'])] });
  sim.randomChance = () => true;
  const draws: number[] = [];
  sim.random = ((n: number) => (draws.push(n), roll)) as typeof sim.random;
  sim.makeChoices('move 1', 'move 1');
  return { draws: draws.filter((n) => n === 0x10000).length, fled: sim.log.some((l) => l.startsWith(`|${FLED}|p2a`)) };
}

it('the higher level always drives off, a lower one above a quarter of the target’s level', () => {
  expect(roar(50, 0)).toEqual({ draws: 0, fled: true });
  // (roll × 60 >> 8) + 1 > 12, on the draw's low byte.
  expect(roar(10, 51)).toEqual({ draws: 1, fled: false });
  expect(roar(10, 52)).toEqual({ draws: 1, fled: true });
  expect(roar(10, 0x1200 + 51)).toEqual({ draws: 1, fled: false });
});
