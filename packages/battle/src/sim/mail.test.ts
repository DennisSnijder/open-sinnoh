import { expect, it } from 'vitest';
import { set, start } from './parity-fixture.ts';

/** Decomp BattleSystem_CanStealItem, BtlCmd_TrySwapItems, BtlCmd_TryKnockOff. */
it.each([
  ['thief', '', 'mossmail', ''],
  ['covet', '', 'mossmail', ''],
  ['trick', 'Oran Berry', 'mossmail', 'oranberry'],
  ['switcheroo', '', 'mossmail', ''],
  ['knockoff', '', '', ''],
  ['fling', '', 'mossmail', ''],
])('%s against a Mail holder', (move, item, theirs, ours) => {
  const b = start([set([move], 'No Ability', item)], [set(['splash'], 'No Ability', 'mossmail')]);
  b.makeChoices('move 1', 'move 1');
  expect([b.p2.active[0]!.item, b.p1.active[0]!.item]).toEqual([theirs, ours]);
});

it.each(['trick', 'fling'])('a Mail holder cannot %s its Mail away', (move) => {
  const b = start([set([move], 'No Ability', 'mossmail')], [set(['splash'])]);
  b.makeChoices('move 1', 'move 1');
  expect([b.p1.active[0]!.item, b.p2.active[0]!.item]).toEqual(['mossmail', '']);
});
