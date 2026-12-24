/** Torment on the DS refuses the move of the last turn, and a turn lost has none (decomp BattleSystem_CheckInvalidMoves). */
import { expect, it } from 'vitest';
import { set, start } from './parity-fixture.ts';

it('refuses the last move, but not after a turn lost to recharging', () => {
  const sim = start([set(['tackle', 'hyperbeam'])], [set(['splash'])]);
  const me = sim.p1.active[0]!;
  sim.p2.active[0]!.hp = sim.p2.active[0]!.maxhp = 999;
  sim.randomChance = () => true;
  me.addVolatile('torment');
  const refused = () => me.moveSlots.filter((m) => m.disabled).map((m) => m.id);
  sim.makeChoices('move 1', 'move 1');
  expect(refused()).toEqual(['tackle']);
  sim.makeChoices('move 2', 'move 1');
  sim.makeChoices('move 1', 'move 1'); // It must recharge.
  expect(refused()).toEqual([]);
  sim.makeChoices('move 2', 'move 1');
});
