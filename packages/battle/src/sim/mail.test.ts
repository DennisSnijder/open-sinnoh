import { expect, it } from 'vitest';
import { set, start } from './parity-fixture.ts';

/** Decomp BattleSystem_CanStealItem, BtlCmd_TrySwapItems, BtlCmd_TryKnockOff. */
it.each([
  ['thief', '', 'mail', ''],
  ['covet', '', 'mail', ''],
  ['trick', 'Oran Berry', 'mail', 'oranberry'],
  ['switcheroo', '', 'mail', ''],
  ['knockoff', '', '', ''],
])('%s against a Mail holder', (move, item, theirs, ours) => {
  const b = start([set([move], 'No Ability', item)], [set(['splash'], 'No Ability', 'Mail')]);
  b.makeChoices('move 1', 'move 1');
  expect([b.p2.active[0]!.item, b.p1.active[0]!.item]).toEqual([theirs, ours]);
});

it('a Mail holder cannot trick its Mail away', () => {
  const b = start([set(['trick'], 'No Ability', 'Mail')], [set(['splash'])]);
  b.makeChoices('move 1', 'move 1');
  expect([b.p1.active[0]!.item, b.p2.active[0]!.item]).toEqual(['mail', '']);
});
